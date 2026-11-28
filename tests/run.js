#!/usr/bin/env node
/* Test runner: node tests/run.js   (no dependencies; Node 18+)

   1. Loads every script listed in index.html, in order, with a stub DOM, so all sims register.
   2. Checks the sim contract: OS.registryErrors must be empty (every sim has a source, theory, category...).
   3. Runs tests/sims/<id>.test.js for every sim that has one. Each file exports
        module.exports = { id: '<sim id>', cases: { 'what it checks': (OS, assert) => { ... } } }
      with hand-checked known answers.
   4. Coverage rule: a sim without a test file must be listed in tests/untested.txt (the legacy list).
      A new sim cannot ship without tests: the run fails. The run also prints the sims still untested. */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadAll } = require('./load');

const ROOT = path.join(__dirname, '..');
const OS = loadAll(ROOT);
let failed = 0, passed = 0;
const fail = (what, e) => { failed++; console.log('  ✗ ' + what + '\n      ' + String(e && e.message || e).split('\n').join('\n      ')); };

console.log('Sim contract (' + OS.sims.length + ' sims registered)');
if (OS.registryErrors.length) OS.registryErrors.forEach(e => fail('contract: ' + e, 'see CONTRIBUTING.md'));
else { passed++; console.log('  ✓ every sim has id, category, title, description, theory, source and mount()'); }

// The contract itself: a sim with no source must be refused (then removed again, so it does not count).
{
  const before = OS.registryErrors.length, ce = console.error;
  console.error = () => {};
  OS.register({ id: 'contractprobe', cat: 'memory', title: 'Probe', desc: 'A sim with no reading reference.',
    theory: '<p>This text is long enough to pass the theory rule of the sim contract.</p>', mount() {} });
  const refused = OS.registryErrors.length === before + 1 && /source/.test(OS.registryErrors[before]);
  console.error = ce;
  OS.sims.pop(); OS.registryErrors.length = before;
  if (refused) { passed++; console.log('  \u2713 a sim without a source is refused by OS.register'); }
  else fail('contract: a sim without a source was accepted', 'check OS.SIM_REQUIRED in js/core.js');
}

const dir = path.join(__dirname, 'sims');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).sort();
const tested = new Set();
for (const f of files) {
  const mod = require(path.join(dir, f));
  const ids = [].concat(mod.id);
  ids.forEach(id => {
    if (!OS.sims.some(s => s.id === id)) fail(f, `names sim "${id}", which is not registered`);
    tested.add(id);
  });
  console.log(`${f} (${ids.join(', ')})`);
  for (const [name, fn] of Object.entries(mod.cases)) {
    try { fn(OS, assert); passed++; console.log('  ✓ ' + name); } catch (e) { fail(name, e); }
  }
}

const legacy = fs.readFileSync(path.join(__dirname, 'untested.txt'), 'utf8')
  .split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
const untested = OS.sims.filter(s => !tested.has(s.id)).map(s => s.id);
console.log('Coverage');
const missing = untested.filter(id => !legacy.includes(id));
if (missing.length) missing.forEach(id => fail(`sim "${id}" has no tests/sims/${id}.test.js`, 'new sims must ship with known-answer tests'));
else { passed++; console.log(`  ✓ ${tested.size} sims have known-answer tests`); }
const stale = legacy.filter(id => tested.has(id));
if (stale.length) console.log('  note: now tested, remove from tests/untested.txt: ' + stale.join(', '));
console.log(`  still untested (${untested.length}): ${untested.join(', ') || 'none'}`);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
