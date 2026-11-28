#!/usr/bin/env node
/* Creates a new sim from the template:   node tools/new-sim.js <id> <category> "<Title>"
   Writes js/logic/<id>.js, js/views/<id>.js and tests/sims/<id>.test.js from templates/sim/, and adds the two
   script tags to index.html. Then fill in every TODO. */
'use strict';
const fs = require('fs');
const path = require('path');

const [id, cat, title] = process.argv.slice(2);
const ROOT = path.join(__dirname, '..');
const CATS = ['circuits', 'machine', 'memory', 'proc', 'sync', 'linux'];
if (!id || !/^[a-z][a-z0-9]*$/.test(id) || !CATS.includes(cat) || !title) {
  console.error('usage: node tools/new-sim.js <id> <category> "<Title>"\n' +
    '  id: lowercase letters and digits, e.g. tlbsim\n  category: one of ' + CATS.join(', '));
  process.exit(1);
}
const out = {
  [`js/logic/${id}.js`]: 'logic.js',
  [`js/views/${id}.js`]: 'view.js',
  [`tests/sims/${id}.test.js`]: 'test.js'
};
for (const dst of Object.keys(out)) {
  if (fs.existsSync(path.join(ROOT, dst))) { console.error(dst + ' already exists'); process.exit(1); }
}
for (const [dst, tpl] of Object.entries(out)) {
  const t = fs.readFileSync(path.join(ROOT, 'templates/sim', tpl), 'utf8')
    .replace(/__ID__/g, id).replace(/__CAT__/g, cat).replace(/__TITLE__/g, title.replace(/'/g, "\\'"));
  fs.writeFileSync(path.join(ROOT, dst), t);
  console.log('created ' + dst);
}
const ip = path.join(ROOT, 'index.html');
let html = fs.readFileSync(ip, 'utf8');
const lastLogic = [...html.matchAll(/<script src="js\/logic\/[^"]+"><\/script>\n/g)].pop();
html = html.slice(0, lastLogic.index + lastLogic[0].length) + `<script src="js/logic/${id}.js"></script>\n` +
  html.slice(lastLogic.index + lastLogic[0].length);
const lastView = [...html.matchAll(/<script src="js\/views\/[^"]+"><\/script>\n/g)].pop();
html = html.slice(0, lastView.index + lastView[0].length) + `<script src="js/views/${id}.js"></script>\n` +
  html.slice(lastView.index + lastView[0].length);
fs.writeFileSync(ip, html);
console.log('added the script tags to index.html\nNext: fill in the TODOs, then run node tests/run.js');
