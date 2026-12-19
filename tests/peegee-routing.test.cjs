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
  extractFunction('peeGeeNormalizeKnowledgeText_'),
  extractFunction('peeGeeHasOfficialSpecIntent_'),
  extractFunction('peeGeeClassifyIntent_'),
  extractFunction('peeGeeOfficialSpecRowGroup_'),
  extractFunction('peeGeeOfficialSpecMatchesExactQuestion_'),
  extractFunction('peeGeeFindVehicleInText_'),
  extractFunction('peeGeeNormalizeHyundaiModelYear_'),
  'module.exports = { classify:peeGeeClassifyIntent_, rowGroup:peeGeeOfficialSpecRowGroup_, matchExact:peeGeeOfficialSpecMatchesExactQuestion_, findVehicle:peeGeeFindVehicleInText_, normalizeYear:peeGeeNormalizeHyundaiModelYear_ };'
].join('\n\n'), context);

const { classify, rowGroup, matchExact, findVehicle, normalizeYear } = context.module.exports;

const cases = [
  ['What is my sales performance?', 'activity'],
  ['who signed in today?', 'activity'],
  ['How many users logged in yesterday?', 'activity'],
  ['Which modules did an admin access today?', 'activity'],
  ['What modules did an admin open today?', 'activity'],
  ['Who were online in the past 7 days?', 'activity'],
  ['what are the partner banks', 'module'],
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

test('module navigation is captured by the authenticated audit action', () => {
  assert.match(source, /params\.action === 'moduleAccess'/);
  assert.match(source, /moduleAccess: \['Module Accessed'/);
  assert.match(source, /teamRerSubmitRequest\("moduleAccess"/);
});

test('HMP exterior color records are grouped as colors, not generic features', () => {
  assert.equal(rowGroup({ category: 'Exterior', specification: 'Exterior Colors' }), 'colors');
});

test('color question matches an exterior color record only', () => {
  const question = 'What are the colors of STARGAZER 1.5 GLS IVT?';
  assert.equal(matchExact(question, { category: 'Exterior', specification: 'Exterior Colors' }), true);
  assert.equal(matchExact(question, { category: 'Engine', specification: 'Engine Type' }), false);
});

test('vehicle matcher keeps STARGAZER variants distinct', () => {
  const catalog = [
    { model: 'STARGAZER', variant: '1.5 GLS IVT' },
    { model: 'STARGAZER', variant: '1.5 GLS Plus X IVT' }
  ];
  assert.equal(findVehicle('STARGAZER 1.5 GLS IVT', catalog).variant, '1.5 GLS IVT');
  assert.equal(findVehicle('STARGAZER 1.5 GLS Plus X IVT', catalog).variant, '1.5 GLS Plus X IVT');
});

test('two-digit model-year notation is normalized without guessing', () => {
  assert.equal(normalizeYear('27 MY'), '2027');
  assert.equal(normalizeYear('2026'), '2026');
});
