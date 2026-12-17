const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workerSource = fs.readFileSync(path.join(__dirname, '..', 'services', 'peegee-ai', 'src', 'index.js'), 'utf8');
let workerPromise;

async function getWorker() {
  if (!workerPromise) {
    const encoded = Buffer.from(workerSource, 'utf8').toString('base64');
    workerPromise = import('data:text/javascript;base64,' + encoded);
  }
  return (await workerPromise).default;
}

async function invoke(payload, answer, capture) {
  const worker = await getWorker();
  const request = new Request('https://peegee.test/v1/answer', {
    method: 'POST',
    headers: { authorization: 'Bearer test-key', 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const env = {
    PEEGEE_API_KEY: 'test-key',
    AI: {
      run: async (_model, options) => {
        if (capture) capture(options);
        return { response: answer };
      }
    }
  };
  const response = await worker.fetch(request, env);
  return { status: response.status, body: await response.json() };
}

test('researched answer is not marked grounded without a source citation', async () => {
  const result = await invoke({
    question: 'Explain IVT',
    requireCitations: true,
    context: [{ title: 'IVT reference', content: 'Verified IVT information.', source: 'https://example.com/ivt' }]
  }, 'IVT is a type of transmission.');
  assert.equal(result.status, 200);
  assert.equal(result.body.grounded, false);
  assert.deepEqual(result.body.sources, []);
});

test('researched answer is grounded only when it cites a supplied record', async () => {
  const result = await invoke({
    question: 'Explain IVT',
    requireCitations: true,
    context: [{ title: 'IVT reference', content: 'Verified IVT information.', source: 'https://example.com/ivt' }]
  }, 'IVT is a type of transmission [1].');
  assert.equal(result.body.grounded, true);
  assert.equal(result.body.sources.length, 1);
});

test('vehicle-scoped Worker context excludes other variants', async () => {
  let captured;
  await invoke({
    question: 'What is its engine?',
    model: 'STARGAZER',
    variant: '1.5 GLS IVT',
    context: [
      { model: 'STARGAZER', variant: '1.5 GLS IVT', title: 'Requested trim', content: '115 PS' },
      { model: 'STARGAZER', variant: '1.5 GLS Plus X IVT', title: 'Other trim', content: 'Different trim data' }
    ]
  }, 'The requested trim has 115 PS [1].', options => { captured = options; });
  const prompt = captured.messages.map(item => item.content).join('\n');
  assert.match(prompt, /Requested trim/);
  assert.doesNotMatch(prompt, /Other trim/);
});
