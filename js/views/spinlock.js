/* views/spinlock.js — drawing for spinlocks on a bus-based multicore. The cache and bus model lives in
   js/logic/spinlock.js, tested in tests/sims/spinlock.test.js. */
(function () {
  'use strict';
  const { h, clear } = OS;
  const LG = OS.logic;
  const ALG = { tas: 'test-and-set (xchg loop)', ttas: 'test-and-test-and-set', backoff: 'TTAS + exponential backoff' };
  const CODE = {
    tas: ['lock:   while (xchg(&lock, 1) == 1)', '            ;            // every try is a write', '        /* critical section */', 'unlock: lock = 0;'],
    ttas: ['lock:   while (xchg(&lock, 1) == 1)', '            while (lock == 1)', '                ;        // read the cached copy', '        /* critical section */', 'unlock: lock = 0;'],
    backoff: ['lock:   v = V_INIT;', '        while (xchg(&lock, 1) == 1) {', '            wait(random(0, v)); v = min(2*v, V_MAX);', '            while (lock == 1) ;', '        }', '        /* critical section */', 'unlock: lock = 0;']
  };
  const STATE_COL = { M: '#ff8a5c', S: '#38c793', I: '#3a4a6e' };
  const ST_TXT = { try: 'xchg', spin: 'spin (read)', backoff: 'backing off', cs: 'critical section', unlock: 'unlock', done: 'done' };

  function diagram(f, o) {
    const n = o.n, by = o.bystander, cores = n + (by ? 1 : 0);
    const W = 900, H = 300, D = OS.Diagram(W, H, { minWidth: 640 });
    const cw = Math.min(150, (W - 40) / cores - 14), gap = (W - 20 - cores * cw) / (cores + 1);
    const busY = 210;
    D.label(20, busY - 8, 'shared bus (one transaction per cycle)', { 'font-size': 11 });
    D.wire({ id: 'bus', a: 'c0', b: 'mem', pts: [[20, busY], [W - 20, busY]], color: f.grant >= 0 ? '#ffd166' : '#4a5a80', width: 5 });
    D.node({ id: 'mem', x: W / 2 - 110, y: 240, w: 220, h: 48, label: 'Memory', sub: `lock = ${f.lock}` + (f.holder >= 0 ? ` (held by core ${f.holder})` : ' (free)'), subMono: true, fill: '#2a2140',
      help: 'Main memory. The lock word and the shared data live here; caches keep copies of the line that holds the lock.' });
    D.wire({ id: 'wm', a: 'bus', b: 'mem', pts: [[W / 2, busY], [W / 2, 240]], color: f.grant >= 0 && f.kind !== 'other' ? '#ffd166' : '#4a5a80', width: 3 });
    for (let i = 0; i < cores; i++) {
      const x = 10 + gap + i * (cw + gap), isBy = i === n, granted = f.grant === i;
      const st = isBy ? 'other work' : ST_TXT[f.st[i]];
      const fill = isBy ? '#252b3d' : f.st[i] === 'cs' ? '#3a2f14' : f.st[i] === 'done' ? '#1b2438' : '#1d2a4a';
      D.node({ id: 'c' + i, x, y: 30, w: cw, h: 62, label: isBy ? 'Bystander' : 'Core ' + i, sub: st, fill, cls: granted ? 'lit' : '',
        help: isBy ? 'A core running an unrelated program. It needs the bus for its own memory accesses.' : `Thread ${i} runs on this core and wants the lock ${o.rounds} time(s).` });
      if (!isBy) {
        const s = f.line[i];
        D.node({ id: 'k' + i, x, y: 112, w: cw, h: 54, label: 'cache line', sub: s === 'M' ? 'M (modified, mine only)' : s === 'S' ? 'S (shared copy)' : 'I (invalid)', fill: s === 'M' ? '#3a2318' : s === 'S' ? '#173a2d' : '#151b29',
          help: 'State of the cache line holding the lock word in this core\'s cache (MSI protocol, lecture 8 slide 47).' });
        D.wire({ id: 'w' + i, a: 'c' + i, b: 'k' + i, pts: [[x + cw / 2, 92], [x + cw / 2, 112]], color: '#4a5a80' });
        D.wire({ id: 'b' + i, a: 'k' + i, b: 'bus', pts: [[x + cw / 2, 166], [x + cw / 2, busY]], color: granted ? '#ffd166' : '#4a5a80', width: granted ? 4 : 2 });
        D.label(x + cw - 12, 132, s, { 'font-size': 16, 'font-weight': 700, fill: STATE_COL[s], 'text-anchor': 'middle' });
      } else {
        D.wire({ id: 'bby', a: 'c' + i, b: 'bus', pts: [[x + cw / 2, 92], [x + cw / 2, busY]], color: granted ? '#ffd166' : '#4a5a80', width: granted ? 4 : 2 });
      }
    }
    const kindTxt = { xchg: 'xchg (read-exclusive, bus locked)', read: 'BusRd (read the lock)', data: 'critical-section data access', unlock: 'unlock write', other: 'bystander\'s own access' };
    D.text(20, 16, f.cycle === 0 ? 'Cycle 0' : `Cycle ${f.cycle}: bus ${f.grant >= 0 ? 'used by ' + (f.grant === n ? 'the bystander' : 'core ' + f.grant) + ' — ' + kindTxt[f.kind] : 'idle'}`, { fill: '#c9d4ee', 'font-weight': 600 });
    return D.svg;
  }

  function busChart(f, total) {
    const b = f.bus, parts = [['xchg_fail', 'failed xchg', '#ff6b7a'], ['xchg_ok', 'successful xchg', '#ffd166'], ['read', 'lock reads', '#6d93ec'], ['unlock', 'unlock', '#c77dff'], ['data', 'critical-section data', '#38c793'], ['other', 'bystander', '#93a0bd']];
    const sum = parts.reduce((a, p) => a + b[p[0]], 0) || 1, scale = Math.max(sum, total || 1);
    const bar = h('div', { class: 'stackbar' }, parts.filter(p => b[p[0]]).map(p => h('span', { style: { width: (b[p[0]] / scale * 100) + '%', background: p[2] }, title: `${p[1]}: ${b[p[0]]}` })));
    const legend = h('div', { class: 'legendrow' }, parts.map(p => h('span', null, h('i', { style: { background: p[2] } }), `${p[1]} ${b[p[0]]}`)));
    return h('div', { class: 'devcard' }, h('h5', null, `Bus transactions so far: ${sum}`), bar, legend);
  }

  OS.register({
    id: 'spinlock', cat: 'sync', after: 'peterson', icon: '🌀', title: 'Spinlocks on a multicore: test-and-set, TTAS & backoff',
    desc: 'Why a spinlock built on xchg slows the whole machine down, and how test-and-test-and-set and backoff fix it. ' +
      'Watch the cache line holding the lock bounce between cores (MSI states) and count the bus transactions.',
    tags: 'spinlock test-and-set tas ttas test-and-test-and-set xchg atomic backoff cache coherence msi mesi bus contention multicore lock',
    source: 'LINFO1252 Leçon 8 "mise en œuvre de la synchronisation", slides 38–55 (xchg, cache coherence, MSI, test-and-test-and-set, backoff); ' +
      'OSTEP ch. 28 "Locks" (sec. 28.7 test-and-set, 28.12 spinning) ; Anderson, "The Performance of Spin Lock Alternatives for Shared-Memory Multiprocessors", IEEE TPDS 1(1), 1990; ' +
      'Hennessy & Patterson, Computer Architecture: A Quantitative Approach, 6th ed., sec. 5.2 (snooping coherence) and 5.5 (synchronization)',
    theory: '<p><b>xchg</b> swaps a register with a memory word atomically. A spinlock is <code>while (xchg(&lock,1)) ;</code>: the thread that reads 0 gets the lock. ' +
      'xchg is a <i>write</i>, so the core must own the cache line exclusively (state <b>M</b> in the MSI protocol); every other copy is invalidated and the bus is locked during the transaction.</p>' +
      '<p><b>The problem.</b> With N threads waiting, every failed xchg moves the line to another core over the bus. The bus is saturated by attempts that cannot succeed, ' +
      'and the lock holder, which needs the bus for its own data, waits behind them: the critical section gets slower as more threads wait, and unrelated programs slow down too.</p>' +
      '<p><b>Test-and-test-and-set.</b> After a failed xchg, spin on a plain <i>read</i>. A read only needs the line in <b>S</b>, and many caches can hold S copies at once, so waiting threads spin in their own caches with no bus traffic. ' +
      'Only when the holder writes 0 (invalidating the copies) do they re-read, see 0 and try xchg again.</p>' +
      '<p><b>Backoff.</b> When the lock is released, all spinners still try xchg at the same moment. Waiting a random time in [0, v] after each failure, with v doubling up to a maximum, spreads those attempts out.</p>' +
      '<p><b>Model simplifications.</b> One cycle per bus transaction, round-robin arbitration, MSI (no E state), each critical-section access needs the bus. Real numbers differ; the ratios between the algorithms are what to look at.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const o = { alg: 'tas', n: 4, cs: 3, rounds: 2, bystander: false };
      const aSel = OS.select(Object.entries(ALG), o.alg, () => { o.alg = aSel.value; run(); });
      const nSel = OS.select([['2', '2 threads'], ['4', '4 threads'], ['6', '6 threads']], '4', () => { o.n = +nSel.value; run(); });
      const cSel = OS.select([['1', '1 access'], ['3', '3 accesses'], ['6', '6 accesses']], '3', () => { o.cs = +cSel.value; run(); });
      const bSel = OS.select([['no', 'no'], ['yes', 'yes']], 'no', () => { o.bystander = bSel.value === 'yes'; run(); });
      L.controls.append(h('div', { class: 'group' },
        OS.field('algorithm', aSel, 'How waiting threads try to get the lock'),
        OS.field('threads', nSel, 'One thread per core; each takes the lock twice'),
        OS.field('work in critical section', cSel, 'Memory accesses the lock holder makes, each needing the bus'),
        OS.field('bystander core', bSel, 'Add a core running another program that also needs the bus')));
      const cmp = h('div', { class: 'devcard', style: { marginTop: '8px' } });
      let res, P;
      P = OS.Player(L.controls, { render: fr => render(fr) });
      function compare() {
        const rows = Object.keys(ALG).map(a => { const r = LG.spinlockRun(Object.assign({}, o, { alg: a })).stats; return [ALG[a], String(r.cycles), String(r.bus.xchg_fail), String(r.lockBus), String(r.avgCs), o.bystander ? Math.round(r.bystander / r.cycles * 100) + '%' : '—']; });
        clear(cmp); cmp.append(h('h5', null, 'Same settings, all three algorithms'), h('div', { class: 'scroll-x' }, OS.table(['algorithm', 'total cycles', 'failed xchg on bus', 'bus use for the lock', 'avg critical section (cycles)', 'bus share for bystander'], rows)));
      }
      function run() { res = LG.spinlockRun(o); compare(); P.load(res.frames, 0); }
      function render(f) {
        clear(L.stage);
        L.stage.append(h('div', { class: 'scroll-x' }, diagram(f, o)),
          h('div', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '8px' } },
            h('div', { style: { flex: '1 1 280px', minWidth: '0' } }, h('h5', { style: { margin: '0 0 4px' } }, ALG[o.alg]), h('pre', { class: 'codepane' }, CODE[o.alg].join('\n'))),
            h('div', { style: { flex: '1 1 320px', minWidth: '0' } }, busChart(f, res.stats.busTotal))),
          cmp);
        const last = f === res.frames[res.frames.length - 1];
        const s = res.stats;
        const end = last ? `<br><br><b>Finished in ${s.cycles} cycles.</b> ${s.bus.xchg_fail} failed xchg used the bus; the average critical section took ${s.avgCs} cycles for ${o.cs} access${o.cs > 1 ? 'es' : ''}. ` +
          (o.alg === 'tas' ? 'Switch to test-and-test-and-set and compare the table.' : o.alg === 'ttas' ? 'Spinners wait in their own caches (S), so the holder gets the bus quickly. Now try backoff with 6 threads.' : '') : '';
        OS.msg(L.explain, f.cycle === 0 ? 'Start' : 'Cycle ' + f.cycle + ' of ' + s.cycles, f.msg + end);
      }
      run();
      return { destroy: () => P.pause && P.pause() };
    }
  });
})();
