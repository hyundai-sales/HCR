const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'Code.gs.txt'), 'utf8');

function extractFunction(name) {
  const start = source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' must exist in Code.gs.txt');
  const next = source.indexOf('\nfunction ', start + 10);
  return source.slice(start, next < 0 ? source.length : next);
}

const context = { module: { exports: {} } };
vm.runInNewContext([
  extractFunction('peeGeeHasOfficialSpecIntent_'),
  extractFunction('peeGeeClassifyIntent_'),
  'module.exports = peeGeeClassifyIntent_;'
].join('\n\n'), context);

const classify = context.module.exports;

const cases = [
  ['What is my sales performance?', 'activity'],
  ['How does the STARGAZER perform on the highway?', 'general_automotive'],
  ['What is the engine performance of the STARGAZER?', 'vehicle_specs'],
  ['What is the closest competitor of the STARGAZER 1.5 GLS IVT?', 'competitor'],
  ['What are the colors of STARGAZER 1.5 GLS Plus X IVT?', 'vehicle_specs'],
  ['What is the cash discount for STARGAZER?', 'commercial'],
  ['What is the difference between IVT and CVT?', 'general_automotive'],
  ['How does engine braking work?', 'general_automotive'],
  ['Compare Mitsubishi Xpander with Toyota Veloz.', 'general_automotive'],
  ['What are the colors of the Toyota Veloz?', 'general_automotive'],
  ['What is the engine displacement of the Mitsubishi Xpander?', 'general_automotive'],
  ['How do I use Credit Application?', 'module'],
  ['Hello PeeGee!', 'conversation']
];

for (const [question, expected] of cases) {
  test(question + ' routes to ' + expected, () => {
    assert.equal(classify(question), expected);
  });
}
