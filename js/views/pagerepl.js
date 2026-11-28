/* views/pagerepl.js — drawing for the page replacement sim. The algorithms live in js/logic/pagerepl.js
   (OS.logic.pageReplace), tested in tests/sims/pagerepl.test.js. */
(function () {
  'use strict';
  const { h, clear } = OS;
  const LG = OS.logic;
  const WHY = { FIFO: ' (loaded first)', LRU: ' (least recently used)', OPT: ' (used farthest in the future)',
    Clock: ' (first page with reference bit 0 under the hand)' };

  // ---- drawing -------------------------------------------------------------------------------------------
  function algTable(a, R, t) {
    const { refs, n } = R;
    const tbl = h('table', { class: 'tbl', style: { marginBottom: '6px' } });
    tbl.append(h('tr', null, h('th', { style: { width: '60px' } }, a),
      refs.map((p, i) => h('th', { class: i === t ? 'hi' : '' }, p))));
    for (let r = 0; r < n; r++) {
      tbl.append(h('tr', null, h('td', null, 'frame ' + r), refs.map((_, i) => {
        if (i > t) return h('td', null, '');
        const st = R[a][i], v = st.fr[r];
        const isNew = !st.hit && v === refs[i];
        const bit = st.bits ? (st.bits[r] ? '¹' : '⁰') : '';
        return h('td', { class: isNew ? 'miss' : '', style: { opacity: i === t ? 1 : .75 } }, v == null ? '' : String(v) + bit);
      })));
    }
    tbl.append(h('tr', null, h('td', null, ''), refs.map((_, i) => i > t ? h('td', null, '')
      : h('td', { class: R[a][i].hit ? 'hit' : 'miss' }, R[a][i].hit ? 'hit' : 'F'))));
    const faults = LG.countFaults(R[a].slice(0, t + 1));
    return h('div', { class: 'row', style: { alignItems: 'flex-start' } }, tbl, h('span', { class: 'pill' }, `${a}: ${faults} faults`));
  }

  function explainText(R, t) {
    return LG.REPL_ALGOS.map(a => {
      const st = R[a][t];
      const what = st.hit ? 'hit' : st.victim != null ? `fault, evicts page ${st.victim}${WHY[a]}` : 'fault, free frame used';
      return `<b>${a}</b>: ${what}`;
    }).join('<br>') + '<br><br>In Clock, the small ¹/⁰ is the reference bit.';
  }

  // ---- registration ----------------------------------------------------------------------------------------
  OS.register({
    id: 'pagerepl', cat: 'memory', after: 'paging', icon: '🔄', title: 'Page replacement: FIFO, LRU, OPT, Clock',
    desc: 'Run a reference string against a few frames and compare algorithms side by side: hits, faults, the victim ' +
      'chosen each time, and Belady\'s anomaly.',
    tags: 'page replacement fifo lru optimal clock second chance belady anomaly working set thrashing',
    source: 'OSTEP ch. 22 "Beyond Physical Memory: Policies"',
    theory: '<p>When memory is full and a page fault occurs, the kernel must evict a page. <b>OPT</b> (Belady) evicts ' +
      'the page used farthest in the future: optimal but impossible in practice (it is the benchmark). <b>FIFO</b> ' +
      'evicts the oldest loaded page; it can suffer <b>Belady\'s anomaly</b> (more frames → more faults: try 1 2 3 4 1 2 ' +
      '5 1 2 3 4 5 with 3 then 4 frames). <b>LRU</b> evicts the least recently used page. <b>Clock</b> (second chance) ' +
      'approximates LRU with one reference bit per page, which the hardware sets on access; Linux uses a variant with ' +
      'active/inactive lists.</p><p>If the working set of the processes does not fit in memory, the system spends its ' +
      'time paging: <b>thrashing</b>.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const refIn = OS.input('7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1', { style: { width: '340px' } });
      const nIn = OS.input('3', { type: 'number', min: 1, max: 7, style: { width: '50px' } });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' },
        OS.field('references', refIn, 'Sequence of page numbers accessed, separated by spaces'),
        OS.field('frames', nIn, 'Number of physical frames (1 to 7)'),
        OS.btn('Simulate', 'Run all four algorithms', gen, 'primary'),
        OS.btn('Belady example', 'Load the classic reference string where FIFO gets worse with more frames', () => {
          refIn.value = '1 2 3 4 1 2 5 1 2 3 4 5'; gen();
        })));
      let R = {};
      function gen() {
        let refs = refIn.value.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
        if (!refs.length) refs = [0];
        const n = Math.max(1, Math.min(7, +nIn.value || 1));
        R = { refs, n };
        LG.REPL_ALGOS.forEach(a => { R[a] = LG.pageReplace(a, refs, n); });
        P.load(refs.map((_, t) => ({ t })));
      }
      function rf(f) {
        clear(L.stage);
        LG.REPL_ALGOS.forEach(a => L.stage.append(algTable(a, R, f.t)));
        OS.msg(L.explain, `Reference ${f.t + 1}: page ${R.refs[f.t]}`, explainText(R, f.t));
      }
      gen();
    }
  });
})();
