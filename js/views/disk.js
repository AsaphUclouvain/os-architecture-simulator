/* views/disk.js — drawing for the disk scheduling sim. The algorithms live in js/logic/disk.js
   (OS.logic.diskSchedule), tested in tests/sims/disk.test.js. */
(function () {
  'use strict';
  const { h, s, clear } = OS;
  const LG = OS.logic;
  const NAMES = { FCFS: 'FCFS (in arrival order)', SSTF: 'SSTF (shortest seek first)', SCAN: 'SCAN (elevator)', CSCAN: 'C-SCAN (circular)' };
  const COL = { FCFS: '#7fb0ff', SSTF: '#ffc145', SCAN: '#38c793', CSCAN: '#c77dff' };

  // ---- drawing -------------------------------------------------------------------------------------------
  // The classic chart: cylinder on the x axis, time going down, one point per head position.
  function chart(res, reqs, maxCyl, upto, alg) {
    const W = 900, X0 = 40, X1 = W - 20, rowH = 26, H = 60 + (res.path.length - 1) * rowH + 30;
    const x = c => X0 + (X1 - X0) * c / maxCyl;
    const sv = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'diagram', style: { minWidth: '600px' } });
    for (let c = 0; c <= maxCyl; c += maxCyl >= 100 ? 20 : 10) {
      sv.append(s('line', { x1: x(c), y1: 34, x2: x(c), y2: H - 10, stroke: '#1a2338' }),
        s('text', { x: x(c), y: 26, 'text-anchor': 'middle', 'font-size': 10, fill: '#8fa3c9' }, c));
    }
    const served = new Set(res.order.slice(0, res.path.slice(1, upto + 1).filter(p => p.kind === 'req').length));
    reqs.forEach(r => sv.append(s('path', { d: `M${x(r)},44 l-5,-8 l10,0 z`, fill: served.has(r) ? '#38c793' : '#ff6b6b' })));
    const y = i => 54 + i * rowH;
    for (let i = 1; i <= upto; i++) {
      const a = res.path[i - 1], b = res.path[i];
      sv.append(s('line', { x1: x(a.cyl), y1: y(i - 1), x2: x(b.cyl), y2: y(i), stroke: b.kind === 'jump' ? '#8fa3c9' : COL[alg],
        'stroke-width': 2.5, 'stroke-dasharray': b.kind === 'jump' ? '6 5' : null }));
    }
    res.path.slice(0, upto + 1).forEach((p, i) => {
      sv.append(s('circle', { cx: x(p.cyl), cy: y(i), r: i === upto ? 7 : 4.5, fill: p.kind === 'req' ? COL[alg] : '#8fa3c9',
        stroke: i === upto ? '#fff' : 'none', 'stroke-width': 2 }));
      const right = x(p.cyl) < X1 - 60;
      sv.append(s('text', { x: x(p.cyl) + (right ? 10 : -10), y: y(i) + 4, 'font-size': 11, fill: '#e6ebf5',
        'text-anchor': right ? 'start' : 'end', class: 'mono' }, p.cyl + (p.kind === 'edge' ? ' (end)' : p.kind === 'jump' ? ' (return)' : '')));
    });
    sv.append(s('text', { x: 4, y: 14, 'font-size': 11, fill: '#c9d4ee' }, 'cylinder →        time ↓ (one row per head move)'));
    return sv;
  }

  function compareTable(reqs, head, dir, maxCyl) {
    const rows = LG.DISK_ALGOS.map(a => {
      const r = LG.diskSchedule(a, reqs, head, dir, maxCyl);
      return [NAMES[a], r.total, a === 'CSCAN' ? r.seekNoReturn + ' (+ return ' + (r.total - r.seekNoReturn) + ')' : r.total, r.order.join(' ')];
    });
    return OS.table(['algorithm', 'total head movement', 'seek while serving', 'service order'], rows);
  }

  // ---- registration ----------------------------------------------------------------------------------------
  OS.register({
    id: 'disk', cat: 'linux', icon: '💿', title: 'Disk scheduling: FCFS, SSTF, SCAN, C-SCAN',
    desc: 'A queue of requests for cylinders and one disk arm. Watch the head move under each policy, count the total ' +
      'seek distance and compare the algorithms on the same queue.',
    tags: 'disk scheduling hard drive head seek cylinder fcfs sstf scan elevator c-scan starvation i/o scheduler',
    source: 'OSTEP ch. 37 "Hard Disk Drives" (disk scheduling: SSTF, SCAN, C-SCAN); CS:APP §6.1.2 "Disk Storage"',
    theory: '<p>On a hard disk, moving the arm to another cylinder (<b>seek</b>) costs milliseconds, so the OS orders ' +
      'pending requests to reduce head movement. <b>FCFS</b> serves them in arrival order: fair, but the arm zigzags. ' +
      '<b>SSTF</b> always goes to the nearest request: short seeks, but requests far away can <b>starve</b> while new ' +
      'nearby ones keep arriving. <b>SCAN</b> (the elevator) sweeps in one direction to the end of the disk, serving ' +
      'everything on the way, then reverses. <b>C-SCAN</b> sweeps in one direction only, then returns to the other end ' +
      'without serving, which gives more uniform waiting times.</p><p>LOOK and C-LOOK are the same but turn at the last ' +
      'request instead of the disk edge. SSDs have no arm, so Linux usually uses the simple <code>none</code> or ' +
      '<code>mq-deadline</code> schedulers for them.</p><p>Here distance is counted in cylinders; the C-SCAN return trip is ' +
      'shown separately because textbooks count it differently.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      let alg = 'SSTF', res, reqs = [], head = 53, dir = 'up', maxCyl = 199, bad = [];
      const aSel = OS.select(Object.entries(NAMES), alg, () => { alg = aSel.value; gen(); });
      const qIn = OS.input('98 183 37 122 14 124 65 67', { style: { width: '230px' } });
      const hIn = OS.input('53', { type: 'number', min: 0, max: 199, style: { width: '60px' } });
      const dSel = OS.select([['up', 'towards higher cylinders'], ['down', 'towards cylinder 0']], dir, () => { dir = dSel.value; gen(); });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' },
        OS.field('algorithm', aSel, 'The policy that picks which request the arm serves next'),
        OS.field('request queue', qIn, 'Cylinders requested, in arrival order (0 to 199), separated by spaces'),
        OS.field('head at', hIn, 'Cylinder where the head starts'),
        OS.field('direction', dSel, 'Direction the arm is already moving (used by SCAN and C-SCAN)'),
        OS.btn('Schedule', 'Recompute with this queue and start position', gen, 'primary'),
        OS.btn('Random queue', 'Eight random requests', () => {
          qIn.value = Array.from({ length: 8 }, () => Math.floor(Math.random() * 200)).join(' '); gen();
        })));
      function gen() {
        const p = LG.parseCyls(qIn.value, maxCyl);
        reqs = p.vals.length ? p.vals : [0]; bad = p.bad;
        head = Math.max(0, Math.min(maxCyl, Math.round(+hIn.value) || 0));
        res = LG.diskSchedule(alg, reqs, head, dir, maxCyl);
        P.load(res.path.map((_, i) => ({ i })));
      }
      function rf(f) {
        clear(L.stage);
        const done = res.moves.slice(0, f.i).reduce((a, b) => a + b, 0);
        L.stage.append(h('div', { class: 'dscroll' }, chart(res, reqs, maxCyl, f.i, alg)),
          h('div', { class: 'row', style: { marginTop: '8px' } },
            h('span', { class: 'pill' }, `head at ${res.path[f.i].cyl}`),
            h('span', { class: 'pill' }, `moved so far ${done} cylinders`),
            h('span', { class: 'pill' }, `total for ${alg}: ${res.total}`)),
          h('div', { class: 'box', style: { marginTop: '8px' } }, h('h5', null, 'Same queue, every algorithm'), compareTable(reqs, head, dir, maxCyl)));
        const p = res.path[f.i], prev = res.path[f.i - 1];
        let t;
        if (f.i === 0) t = `The head is at cylinder ${head}. Pending requests: ${reqs.join(', ')}. Red marks = not served yet.`;
        else if (p.kind === 'edge') t = `No request left in this direction, but ${alg === 'SCAN' ? 'SCAN' : 'C-SCAN'} goes on to the end of the disk (cylinder ${p.cyl}): +${f.i && res.moves[f.i - 1]}.`;
        else if (p.kind === 'jump') t = `C-SCAN returns to cylinder ${p.cyl} without serving anything on the way (+${res.moves[f.i - 1]}), then sweeps up again.`;
        else {
          const why = { FCFS: 'it is the next one in arrival order', SSTF: 'it is the closest pending request',
            SCAN: 'it is the next request in the direction of the sweep', CSCAN: 'it is the next request in the direction of the sweep' }[alg];
          t = `The head moves from ${prev.cyl} to <b>${p.cyl}</b> (+${res.moves[f.i - 1]}) because ${why}.`;
        }
        if (f.i === res.path.length - 1) t += `<br><br>All requests served. Total head movement: <b>${res.total}</b> cylinders.`;
        if (bad.length) t += `<br><br>Ignored (not a cylinder 0–199): ${bad.join(', ')}.`;
        OS.msg(L.explain, f.i ? 'Move ' + f.i : 'Start', t);
      }
      gen();
    }
  });
})();
