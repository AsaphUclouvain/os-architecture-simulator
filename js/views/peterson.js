/* views/peterson.js — drawing for Peterson's algorithm. The two threads, the memory models and the exhaustive
   search of interleavings live in js/logic/peterson.js, tested in tests/sims/peterson.test.js. */
(function () {
  'use strict';
  const { h, clear } = OS;
  const LG = OS.logic;
  const NAME = ['A', 'B'];

  // Hand-written interleavings. Each is a list of actions: 'A'/'B' run one instruction, 'drainA'/'drainB' flush
  // one store from that core's store buffer to memory.
  const PRESETS = [
    { name: 'A alone, then B', opts: { model: 'sc', fence: false, order: 'flag-first' },
      acts: ['A', 'A', 'A', 'A', 'B', 'B', 'B', 'B', 'B', 'B', 'A', 'A', 'B', 'B', 'B', 'B', 'B', 'B'] },
    { name: 'Both at once (SC): one waits', opts: { model: 'sc', fence: false, order: 'flag-first' },
      acts: ['A', 'B', 'A', 'B', 'A', 'A', 'B', 'B', 'A', 'B', 'B', 'B', 'A', 'A', 'B', 'B', 'B', 'B', 'B', 'B'] },
    { name: 'Store buffers (x86, no fence): both enter', opts: { model: 'tso', fence: false, order: 'flag-first' },
      acts: ['A', 'A', 'B', 'B', 'A', 'A', 'B', 'B'] },
    { name: 'Store buffers + mfence: safe again', opts: { model: 'tso', fence: true, order: 'flag-first' },
      acts: ['A', 'A', 'B', 'B', 'A', 'B', 'A', 'A', 'B', 'B', 'B', 'B', 'A', 'A', 'A', 'B', 'B'] },
    { name: 'turn before flag (SC): both enter', opts: { model: 'sc', fence: false, order: 'turn-first' },
      acts: ['B', 'A', 'A', 'A', 'A', 'B', 'B', 'B'] }
  ];

  // ---- drawing -------------------------------------------------------------------------------------------
  function codePane(s, me) {
    const prog = s.progs[me];
    return h('div', { style: { flex: '1 1 260px', minWidth: '240px' } },
      h('h5', { style: { margin: '0 0 4px' } }, `Thread ${NAME[me]} (core ${NAME[me]})`,
        s.inCS[me] ? h('span', { class: 'tag warn' }, 'in critical section') : null,
        prog[s.pc[me]].op === 'done' ? h('span', { class: 'tag ok' }, 'done') : null),
      h('pre', { class: 'codepane' }, prog.map((ins, i) => h('div', { class: i === s.pc[me] ? (me ? 'cur2' : 'cur') : '' },
        String(i).padStart(2) + '  ' + ins.text))),
      h('div', { class: 'mono', style: { fontSize: '12px', marginTop: '4px' } },
        `registers: flag(other) = ${s.reg[me].f ?? '-'}, turn = ${s.reg[me].t == null ? '-' : NAME[s.reg[me].t]}`));
  }

  function diagram(s, last) {
    const tso = s.opts.model === 'tso';
    const D = OS.Diagram(900, 190, { minWidth: 640 });
    const lit = id => last && last.lit && last.lit.includes(id) ? 'lit' : '';
    D.node({ id: 'cA', x: 10, y: 60, w: 120, h: 70, label: 'Core A', sub: s.inCS[0] ? 'in critical section' : '', fill: '#1d2a4a', cls: lit('cA'),
      help: 'The core running thread A.' });
    D.node({ id: 'cB', x: 770, y: 60, w: 120, h: 70, label: 'Core B', sub: s.inCS[1] ? 'in critical section' : '', fill: '#1d3a35', cls: lit('cB'),
      help: 'The core running thread B.' });
    const bufTxt = b => b.length ? b.map(e => `${e.v}=${e.val}`).join(', ') : 'empty';
    D.node({ id: 'bA', x: 190, y: 60, w: 160, h: 70, label: 'store buffer A', sub: tso ? bufTxt(s.buf[0]) : 'not used (SC)', subMono: true,
      cls: (tso ? '' : 'dim ') + lit('bA'), help: 'Stores of core A wait here (in order) before reaching memory. Core A reads its own buffer first; core B cannot see it.' });
    D.node({ id: 'bB', x: 550, y: 60, w: 160, h: 70, label: 'store buffer B', sub: tso ? bufTxt(s.buf[1]) : 'not used (SC)', subMono: true,
      cls: (tso ? '' : 'dim ') + lit('bB'), help: 'Stores of core B wait here before reaching memory.' });
    D.node({ id: 'mem', x: 395, y: 30, w: 110, h: 130, label: '', fill: '#2a2140', cls: lit('mem'),
      help: 'Shared memory: what both cores agree on.' });
    const m = s.mem;
    D.label(450, 56, 'memory', { 'text-anchor': 'middle', 'font-weight': 600, 'font-size': 13 });
    ['flagA = ' + m.flagA, 'flagB = ' + m.flagB, 'turn = ' + NAME[m.turn]].forEach((t, i) =>
      D.label(450, 92 + i * 20, t, { 'text-anchor': 'middle', class: 'mono', fill: '#e6ebf5', 'font-size': 12 }));
    const col = id => lit(id) ? '#ffd166' : '#4a5a80';
    D.wire({ id: 'wAb', a: 'cA', b: 'bA', pts: [[130, 85], [190, 85]], color: col('bA'), label: 'store' });
    D.wire({ id: 'wbm', a: 'bA', b: 'mem', pts: [[350, 85], [395, 85]], color: col('mem'), label: 'drain' });
    D.wire({ id: 'wBb', a: 'cB', b: 'bB', pts: [[770, 85], [710, 85]], color: col('bB'), label: 'store' });
    D.wire({ id: 'wbm2', a: 'bB', b: 'mem', pts: [[550, 85], [505, 85]], color: col('mem'), label: 'drain' });
    // load paths go around the buffers, below them
    D.wire({ id: 'lA', a: 'cA', b: 'mem', pts: [[70, 130], [70, 165], [420, 165], [420, 160]], color: '#38c79388', dash: '5 4' });
    D.wire({ id: 'lB', a: 'cB', b: 'mem', pts: [[830, 130], [830, 165], [480, 165], [480, 160]], color: '#38c79388', dash: '5 4' });
    D.text(230, 180, 'load path (dashed): a core reads its own buffer first, then memory', { 'font-size': 10 });
    D.text(10, 20, tso ? 'Memory model: TSO (x86): stores are buffered' : 'Memory model: sequential consistency: stores go straight to memory',
      { fill: '#c9d4ee', 'font-weight': 600 });
    return D.svg;
  }

  // ---- registration ----------------------------------------------------------------------------------------
  OS.register({
    id: 'peterson', cat: 'sync', after: 'race', icon: '🤝', title: 'Peterson\'s algorithm & memory ordering',
    desc: 'Mutual exclusion for two threads with only loads and stores. Choose the interleaving yourself, then switch on ' +
      'store buffers (as on x86) and watch both threads enter the critical section, until an mfence fixes it.',
    tags: 'peterson mutual exclusion critical section flag turn interleaving memory model store buffer tso sequential consistency mfence barrier fence reordering',
    source: 'LINFO1252 Leçon 8 "mise en œuvre de la synchronisation" (Algorithme de Peterson) and TD semaine 9; OSTEP ch. 28 "Locks"',
    theory: '<p>Each thread raises its <b>flag</b> ("I want to enter"), then gives way by setting <b>turn</b> to the other ' +
      'thread, then waits while the other wants to enter <i>and</i> it is the other\'s turn. If both arrive together, ' +
      'the last one to write <code>turn</code> waits: <code>turn</code> can hold only one value, so exactly one passes. ' +
      'This gives mutual exclusion, progress and bounded waiting with plain loads and stores.</p>' +
      '<p>The proof assumes <b>sequential consistency</b>: every write is seen by everyone at once, in program order. ' +
      'Modern CPUs break this. On x86 each core puts its stores in a <b>store buffer</b> and may read before its own ' +
      'stores reach memory (store→load reordering). Then A can read flagB = 0 while B\'s flag is still in B\'s buffer, ' +
      'and vice versa: <b>both enter</b>. A full barrier (<code>mfence</code>, or <code>__sync_synchronize()</code> in C) ' +
      'between the stores and the loads forces the buffer to drain first. Compilers also reorder: real code uses atomics.</p>' +
      '<p>Writing <code>turn</code> before <code>flag</code> is wrong even with sequential consistency: the search ' +
      'button finds the interleaving.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      let opts = Object.assign({}, PRESETS[0].opts), hist = [], cur = 0, found = '';
      const mSel = OS.select([['sc', 'sequential consistency (textbook)'], ['tso', 'store buffers (x86 TSO)']], opts.model, () => { opts.model = mSel.value; reset(); });
      const fSel = OS.select([['no', 'no fence'], ['yes', 'mfence after the stores']], 'no', () => { opts.fence = fSel.value === 'yes'; reset(); });
      const oSel = OS.select([['flag-first', 'flag, then turn (correct)'], ['turn-first', 'turn, then flag (broken)']], opts.order, () => { opts.order = oSel.value; reset(); });
      const pSel = OS.select(PRESETS.map((p, i) => [String(i), p.name]), '0', () => loadPreset(+pSel.value));
      const bA = OS.btn('Run A ▶', 'Thread A executes its next instruction (the highlighted line)', () => act('A'), 'primary');
      const bB = OS.btn('Run B ▶', 'Thread B executes its next instruction (the highlighted line)', () => act('B'), 'primary');
      const dA = OS.btn('Drain A', 'Core A\'s store buffer writes its oldest store to memory (only with store buffers)', () => act('drainA'));
      const dB = OS.btn('Drain B', 'Core B\'s store buffer writes its oldest store to memory (only with store buffers)', () => act('drainB'));
      const back = OS.btn('◀ Undo', 'Undo the last action', () => go(cur - 1));
      const fwd = OS.btn('Redo ▶', 'Redo the next action of the loaded interleaving', () => go(cur + 1));
      L.controls.append(
        h('div', { class: 'group' }, OS.field('memory model', mSel, 'Sequential consistency = the textbook machine. Store buffers = what an x86 core really does'),
          OS.field('barrier', fSel, 'Add an mfence instruction between the two stores and the loop'),
          OS.field('order of the stores', oSel, 'The correct algorithm writes flag first; swapping them breaks it')),
        h('div', { class: 'group' }, bA, bB, dA, dB, back, fwd,
          OS.btn('Reset', 'Start again from the beginning with these settings', reset)),
        h('div', { class: 'group' }, OS.field('example interleaving', pSel, 'Load a prepared interleaving; then use Redo to replay it step by step'),
          OS.btn('Search all interleavings', 'Try every possible order of the two threads (and every drain timing) and report whether both can be in the critical section', search)));
      function state() { return hist[cur].s; }
      function reset(keepFound) {
        hist = [{ s: LG.petersonInit(Object.assign({}, opts)), msg: 'Both threads are about to request the critical section. Choose who runs next.' }];
        cur = 0; if (!keepFound) found = ''; render();
      }
      function act(a, noTrunc) {
        const s = state();
        if (!LG.petersonActions(s).includes(a)) return;
        const r = LG.petersonStep(s, a);
        const lit = a.startsWith('drain') ? ['b' + a.slice(5), 'mem'] : ['c' + a];
        if (!noTrunc) hist = hist.slice(0, cur + 1);
        hist.splice(cur + 1, noTrunc ? 0 : hist.length, { s: r.state, msg: r.msg, lit, act: a });
        cur++; render();
      }
      function loadSeq(acts) {
        reset(true);
        let s = state();
        acts.forEach(a => {
          if (!LG.petersonActions(s).includes(a)) return;
          const r = LG.petersonStep(s, a);
          hist.push({ s: r.state, msg: r.msg, act: a, lit: a.startsWith('drain') ? ['b' + a.slice(5), 'mem'] : ['c' + a] });
          s = r.state;
        });
        cur = 0; render();
      }
      function loadPreset(i) {
        const p = PRESETS[i];
        opts = Object.assign({}, p.opts);
        mSel.value = opts.model; fSel.value = opts.fence ? 'yes' : 'no'; oSel.value = opts.order;
        found = `Loaded "${p.name}": press Redo to replay it one action at a time.`;
        loadSeq(p.acts);
      }
      function search() {
        const r = LG.petersonExplore(Object.assign({}, opts));
        if (r.violation) {
          found = `<b>Mutual exclusion is broken.</b> Out of ${r.states} reachable states, this interleaving puts both threads ` +
            `in the critical section: ${r.trace.join(' → ')}. It is loaded: press Redo to replay it.`;
          loadSeq(r.trace);
        } else {
          found = `<b>Safe.</b> All ${r.states} reachable states were checked: in none of them are both threads in the critical section.`;
          render();
        }
      }
      function go(i) { cur = Math.max(0, Math.min(hist.length - 1, i)); render(); }
      function render() {
        const s = state(), acts = LG.petersonActions(s), tso = s.opts.model === 'tso';
        bA.disabled = !acts.includes('A'); bB.disabled = !acts.includes('B');
        dA.disabled = !tso || !acts.includes('drainA'); dB.disabled = !tso || !acts.includes('drainB');
        back.disabled = cur === 0; fwd.disabled = cur >= hist.length - 1;
        clear(L.stage);
        const both = LG.petersonBoth(s);
        L.stage.append(
          h('div', { class: 'row', style: { alignItems: 'flex-start' } }, codePane(s, 0), codePane(s, 1)),
          h('div', { class: 'dscroll', style: { marginTop: '8px' } }, diagram(s, hist[cur])),
          h('div', { class: 'row', style: { marginTop: '6px' } },
            h('span', { class: 'pill' }, `step ${cur} of ${hist.length - 1}`),
            both ? h('span', { class: 'tag bad' }, 'BOTH threads are in the critical section') : null,
            h('span', { class: 'mut', style: { fontSize: '12px' } }, 'History: ' + (hist.slice(1, cur + 1).map(x => x.act).join(' → ') || 'none'))));
        const msg = hist[cur].msg + (both ? '<br><br><b>Mutual exclusion violated.</b>' : '') + (found ? '<br><br>' + found : '');
        OS.msg(L.explain, cur ? 'Step ' + cur : 'Start', msg);
      }
      reset();
    }
  });
})();
