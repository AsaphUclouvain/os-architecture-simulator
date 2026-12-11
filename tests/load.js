/* Loads the app's scripts into Node with a stub DOM, in the order of index.html, and returns window.OS.
   Logic files need nothing; sim files only call OS.register() at load time, so the stub is enough.
   mount() is never called here: drawing is tested in the browser (tests/browser/). */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function stubElement() {
  const el = { style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, append() {}, appendChild() {}, addEventListener() {}, querySelector: () => null,
    querySelectorAll: () => [], children: [], dataset: {} };
  return el;
}

exports.loadAll = function (root) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(s => !/(app|chrome|theme)\.js$/.test(s)); // UI-only scripts
  // Same realm as the tests (runInThisContext), so arrays and objects compare with assert.deepStrictEqual.
  const g = globalThis;
  g.window = g;
  g.document = { createElement: stubElement, createElementNS: stubElement, createTextNode: () => ({}),
    getElementById: () => stubElement(), addEventListener() {}, body: stubElement(), documentElement: stubElement() };
  g.matchMedia = () => ({ matches: false, addEventListener() {} });
  g.requestAnimationFrame = () => 0; g.cancelAnimationFrame = () => {};
  g.location = { hash: '' };
  scripts.forEach(src => vm.runInThisContext(fs.readFileSync(path.join(root, src), 'utf8'), { filename: src }));
  return g.OS;
};
