/* views/__ID__.js — drawing for the "__TITLE__" sim. The model lives in js/logic/__ID__.js,
   tested in tests/sims/__ID__.test.js. This file only draws frames and wires the controls. */
(function () {
  'use strict';
  const { h, clear } = OS;
  const LG = OS.logic;

  // ---- drawing -------------------------------------------------------------------------------------------
  // OS.Diagram(width, height) gives an SVG with D.node / D.wire / D.text / D.label (see js/diagram.js).
  function diagram(f) {
    const D = OS.Diagram(600, 120, { minWidth: 360 });
    D.node({ id: 'total', x: 20, y: 30, w: 200, h: 60, label: 'total', sub: String(f.total), cls: 'lit',
      help: 'What this box is, shown on hover.' });
    return D.svg;
  }

  // ---- registration ----------------------------------------------------------------------------------------
  // Every field below is required (OS.SIM_REQUIRED in js/core.js). A missing one makes `node tests/run.js` fail.
  OS.register({
    id: '__ID__', cat: '__CAT__', icon: '🧩', title: '__TITLE__',
    desc: 'TODO: one or two sentences for the dashboard card: what the user can do and see.',
    tags: 'TODO search words',
    // The reading reference: chapter and section of OSTEP, CS:APP, the LINFO1252 slides, or a Linux manual page.
    source: 'TODO: OSTEP ch. N "Chapter title"',
    // The theory panel ("How it works"): HTML, a few short paragraphs.
    theory: '<p>TODO: the idea, the vocabulary, and what to look at in the simulation.</p>',
    mount(el) {
      const L = OS.layout(el, this);           // L.controls, L.stage, L.explain
      const nIn = OS.input('5', { type: 'number', min: 1, max: 20, style: { width: '60px' } });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' },
        OS.field('n', nIn, 'Tooltip for this input'),
        OS.btn('Run', 'Tooltip for this button', gen, 'primary')));
      function gen() { P.load(LG.__ID__Run(Math.max(1, +nIn.value || 1))); }
      function rf(f) {
        clear(L.stage);
        L.stage.append(h('div', { class: 'dscroll' }, diagram(f)));
        OS.msg(L.explain, 'Step ' + f.i, f.msg);
      }
      gen();
    }
  });
})();
