/* views/scheduler.js — drawing for the CPU scheduling sim. The algorithm lives in js/logic/scheduler.js
   (OS.logic.schedule), tested in tests/sims/scheduler.test.js. */
(function () {
  'use strict';
  const { h, s, clear } = OS;
  const LG = OS.logic;
  const NAMES = [['FCFS', 'FCFS'], ['SJF', 'SJF (non-preemptive)'], ['SRTF', 'SRTF (preemptive SJF)'], ['RR', 'Round Robin'],
    ['PRIO', 'Priority (preemptive, 1 = high)'], ['MLFQ', 'MLFQ (3 levels, q = 1, 2, 4)']];
  const avg = (ps, f) => (ps.reduce((x, p) => x + f(p), 0) / ps.length).toFixed(2);
  const tickStep = T => T <= 30 ? 1 : T <= 150 ? 5 : T <= 600 ? 25 : 100;

  // ---- drawing -------------------------------------------------------------------------------------------
  function ganttSvg(f, procs) {
    const T = Math.max(f.gantt.length, 1), cw = Math.min(40, 820 / Math.max(T, 20));
    const color = n => OS.palette[procs.find(p => p.n === n).c % 12];
    const sv = s('svg', { viewBox: `0 0 ${60 + T * cw + 20} ${procs.length * 30 + 80}`,
      style: { width: '100%', maxWidth: (80 + T * cw) * 1.2 + 'px', background: '#0c111c', borderRadius: '8px' } });
    procs.forEach((p, i) => {
      const y = i * 30;
      sv.append(s('text', { x: 10, y: 28 + y, fill: OS.palette[p.c % 12], 'font-size': 13, 'font-weight': 700 }, p.n));
      sv.append(s('line', { x1: 50, y1: 33 + y, x2: 50 + T * cw, y2: 33 + y, stroke: '#1e2840' }));
      if (p.a < T) sv.append(s('path', { d: `M${50 + p.a * cw},${12 + y} l4,-6 l-8,0 z`, fill: '#8fa3c9' }));
    });
    f.gantt.forEach(g => {
      if (!g.p) return;
      const i = procs.findIndex(p => p.n === g.p);
      sv.append(s('rect', { x: 50 + g.t * cw, y: 14 + i * 30, width: Math.max(cw - 1, 0.6), height: 20, rx: cw > 4 ? 3 : 0,
        fill: OS.palette[g.c % 12] }));
    });
    // bottom strip: one segment per run of the same process
    const yb = procs.length * 30 + 20;
    let prev = null, st = 0;
    f.gantt.concat([{ t: T, p: '__end' }]).forEach(g => {
      if (g.p === prev) return;
      if (prev !== null) {
        const w = (g.t - st) * cw;
        sv.append(s('rect', { x: 50 + st * cw, y: yb, width: Math.max(w - 1, 0.6), height: 26, rx: 3,
          fill: prev ? color(prev) : '#222a3c' }));
        if (w > 14) {
          sv.append(s('text', { x: 50 + (st + g.t) / 2 * cw, y: yb + 17, fill: '#08101f', 'font-size': 12,
            'text-anchor': 'middle', 'font-weight': 700 }, prev || 'idle'));
        }
      }
      prev = g.p; st = g.t;
    });
    for (let t = 0; t <= T; t += tickStep(T)) {
      sv.append(s('text', { x: 50 + t * cw, y: yb + 44, fill: '#8fa3c9', 'font-size': 10, 'text-anchor': 'middle' }, t));
    }
    return sv;
  }

  function statusRow(f, procs) {
    const curColor = f.cur ? OS.palette[procs.find(p => p.n === f.cur).c % 12] : '';
    return h('div', { class: 'row', style: { marginTop: '8px', alignItems: 'center' } },
      h('b', null, 'CPU: '),
      h('span', { class: 'pill', style: { background: curColor, color: f.cur ? '#08101f' : '' } }, f.cur || 'idle'),
      h('b', null, 'ready queue: '),
      f.rq.length ? f.rq.map(n => h('span', { class: 'pill' }, n)) : h('span', { class: 'pill' }, 'empty'),
      h('span', { class: 'pill' }, 'context switches ' + f.cs));
  }

  function tables(f, cmp) {
    const dash = v => v == null ? '-' : v;
    const rows = f.ps.map(p => [p.n, p.a, p.b, p.p, p.rem, dash(p.first), dash(p.fin),
      p.fin == null ? '-' : p.fin - p.a, p.fin == null ? '-' : p.fin - p.a - p.b]);
    const fin = f.ps.filter(p => p.fin != null);
    const avgBox = fin.length === f.ps.length && fin.length ? h('div', { class: 'box' }, h('h5', null, 'Averages'),
      h('div', { class: 'mono' }, 'waiting ' + avg(fin, p => p.fin - p.a - p.b)),
      h('div', { class: 'mono' }, 'turnaround ' + avg(fin, p => p.fin - p.a)),
      h('div', { class: 'mono' }, 'response ' + avg(fin, p => p.first - p.a))) : null;
    const cmpBox = cmp ? h('div', { class: 'box' }, h('h5', null, 'All algorithms on this workload'),
      OS.table(['algorithm', 'avg wait', 'avg turnaround', 'avg response', 'switches'], cmp)) : null;
    return h('div', { class: 'row', style: { marginTop: '10px' } },
      OS.table(['proc', 'arrival', 'burst', 'prio', 'remaining', 'first run', 'finish', 'turnaround', 'waiting'], rows),
      avgBox, cmpBox);
  }

  // ---- registration ----------------------------------------------------------------------------------------
  OS.register({
    id: 'scheduler', cat: 'proc', featured: true, icon: '📅',
    title: 'CPU scheduling: FCFS, SJF, SRTF, RR, priority, MLFQ',
    desc: 'Edit a set of processes and watch the scheduler build the Gantt chart tick by tick, with the ready queue, ' +
      'waiting and turnaround times and context switches.',
    tags: 'scheduler fcfs sjf srtf round robin quantum priority mlfq gantt waiting time turnaround response context switch starvation',
    source: 'OSTEP ch. 7 "Scheduling: Introduction" and ch. 8 "Scheduling: The Multi-Level Feedback Queue"; ' +
      'LINFO1252 TD semaine 10 "Étude des schedulers"',
    theory: '<p>The scheduler picks which <b>ready</b> process runs on the CPU. <b>FCFS</b>: in arrival order (convoy ' +
      'effect behind a long job). <b>SJF</b>: shortest job first, non-preemptive, optimal average waiting time if burst ' +
      'lengths are known. <b>SRTF</b>: preemptive SJF. <b>Round Robin</b>: each process runs at most one quantum, then ' +
      'goes to the back of the queue (good response time; a quantum too small means too many context switches). If the ' +
      'queue is empty when the quantum ends, the same process simply gets a new quantum. <b>Priority</b>: highest ' +
      'priority first; low priorities can <b>starve</b> (fixed by aging). <b>MLFQ</b>: several RR queues; a process that ' +
      'uses its whole quantum is demoted, so interactive processes stay on top.</p>' +
      '<p>Turnaround = completion − arrival. Waiting = turnaround − burst. Response = first run − arrival.</p>' +
      '<p>Linux uses CFS/EEVDF: each task gets a fair share of CPU time measured as "virtual runtime", weighted by its ' +
      'nice value.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      let alg = 'RR', q = 2, procs = [], cmp = null, errs = [];
      const ta = h('textarea', { class: 'code', style: { minHeight: '130px', width: '230px' },
        title: 'One process per line: name, arrival time, burst length, priority (1 = highest). Lines starting with # are ignored.' });
      ta.value = '# name arrival burst priority\nA 0 5 3\nB 1 3 1\nC 2 8 4\nD 3 2 2\nE 6 4 1';
      const aSel = OS.select(NAMES, alg, () => { alg = aSel.value; gen(); });
      const qIn = OS.input(q, { type: 'number', min: 1, max: 10, style: { width: '50px' } });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' },
        OS.field('algorithm', aSel, 'Which scheduling policy picks the next process'),
        OS.field('quantum', qIn, 'Time slice for Round Robin (ticks a process may run before it is preempted)'),
        OS.btn('Schedule', 'Recompute with the processes in the text box', () => { q = +qIn.value || 1; gen(); }, 'primary'),
        OS.btn('Compare all', 'Average waiting time of every algorithm on this workload', compare)));

      function parse() { const r = LG.parseProcs(ta.value); errs = r.errors; return r.procs; }
      function gen() { procs = parse(); cmp = null; P.load(LG.schedule(alg, procs, q)); }
      function compare() {
        procs = parse();
        cmp = LG.SCHED_ALGOS.map(a => {
          const fr = LG.schedule(a, procs, q);
          if (fr[0].tooLong) return [a, '-', '-', '-', '-'];
          const st = LG.schedStats(fr);
          return [a, st.wait.toFixed(2), st.turnaround.toFixed(2), st.response.toFixed(2), st.switches];
        });
        P.go(P.i);
      }
      function rf(f) {
        clear(L.stage);
        const right = h('div', { style: { flex: 1, minWidth: '520px' } }, ganttSvg(f, procs), statusRow(f, procs));
        L.stage.append(h('div', { class: 'row' }, ta, right), tables(f, cmp));
        const warn = errs.length ? '<br><br><b>Ignored lines:</b> ' + errs.join('; ') : '';
        OS.msg(L.explain, f.tooLong ? 'Workload too long' : f.end ? 'Done' : 't = ' + f.t, f.why + warn);
      }
      gen();
    }
  });
})();
