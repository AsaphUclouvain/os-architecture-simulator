/* logic/scheduler.js — CPU scheduling, with no drawing code, so node tests can load it.
   OS.logic.schedule(algo, procs, quantum) returns one frame per clock tick plus a final frame. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};

  LG.SCHED_ALGOS = ['FCFS', 'SJF', 'SRTF', 'RR', 'PRIO', 'MLFQ'];
  LG.MLFQ_QUANTA = [1, 2, 4];
  // The visualiser draws one frame per tick, so very long workloads are refused instead of being cut short.
  LG.SCHED_MAX_TICKS = 2000;

  // "A 0 5 3" lines -> [{n, a, b, p, c}] ; returns {procs, errors}
  LG.parseProcs = function (text) {
    const procs = [], errors = [];
    text.split('\n').forEach((raw, ln) => {
      const l = raw.trim();
      if (!l || l.startsWith('#')) return;
      const [n, a, b, p] = l.split(/\s+/);
      const pr = { n, a: +a, b: +b, p: p === undefined ? 1 : +p, c: procs.length };
      if (!Number.isInteger(pr.a) || pr.a < 0) errors.push(`line ${ln + 1}: arrival must be a whole number ≥ 0`);
      else if (!Number.isInteger(pr.b) || pr.b < 1) errors.push(`line ${ln + 1}: burst must be a whole number ≥ 1`);
      else if (!Number.isFinite(pr.p)) errors.push(`line ${ln + 1}: priority must be a number`);
      else if (procs.some(q => q.n === n)) errors.push(`line ${ln + 1}: the name ${n} is used twice`);
      else procs.push(pr);
    });
    return { procs, errors };
  };

  // Last tick at which anything can still run: every process arrives by max(arrival) and the CPU is never
  // idle while work is waiting, so all work is done by max(arrival) + sum(bursts).
  LG.schedHorizon = ps => ps.reduce((m, p) => Math.max(m, p.a), 0) + ps.reduce((s, p) => s + p.b, 0);

  const PICK_WHY = {
    FCFS: () => ' (first in the queue)',
    RR: () => ' (head of the queue)',
    SJF: p => ` (shortest burst: ${p.rem})`,
    SRTF: p => ` (shortest remaining: ${p.rem})`,
    PRIO: p => ` (best priority: ${p.p})`,
    MLFQ: p => ` (highest non-empty level: ${p.lvl})`
  };

  function pickNext(algo, rq) {
    if (algo === 'FCFS' || algo === 'RR') return rq[0];
    if (algo === 'SJF' || algo === 'SRTF') {
      return rq.reduce((a, p) => p.rem < a.rem || (p.rem === a.rem && p.a < a.a) ? p : a);
    }
    if (algo === 'PRIO') return rq.reduce((a, p) => p.p < a.p ? p : a);
    return rq.reduce((a, p) => p.lvl < a.lvl ? p : a); // MLFQ
  }

  // Decide whether the running process must leave the CPU before this tick. Returns the reason or ''.
  function preempt(algo, cur, rq, st, q) {
    if (algo === 'RR' && st.slice >= q) {
      if (rq.length) return `${cur.n} used its quantum (${q}) and goes to the back of the queue.`;
      // Nobody else is ready: the timer interrupt fires, the scheduler finds an empty queue and gives the same
      // process a fresh quantum. The slice counter must restart, or the next arrival would preempt it too early.
      st.slice = 0;
      st.note = `${cur.n}'s quantum ended but the ready queue is empty, so it gets a new quantum of ${q}.`;
      return '';
    }
    if (algo === 'MLFQ' && st.slice >= LG.MLFQ_QUANTA[cur.lvl]) {
      cur.lvl = Math.min(2, cur.lvl + 1);
      return `${cur.n} used its whole quantum → demoted to level ${cur.lvl}.`;
    }
    if (algo === 'SRTF' && rq.some(p => p.rem < cur.rem)) {
      return `${cur.n} is preempted: a process with a shorter remaining time arrived.`;
    }
    if (algo === 'PRIO' && rq.some(p => p.p < cur.p)) return `${cur.n} is preempted by a higher-priority process.`;
    if (algo === 'MLFQ' && rq.some(p => p.lvl < cur.lvl)) return `${cur.n} is preempted by a process in a higher queue.`;
    return '';
  }

  LG.schedule = function (algo, input, q) {
    q = Math.max(1, q | 0 || 1);
    const ps = input.map(p => Object.assign({}, p, { rem: p.b, first: null, fin: null, lvl: 0 }));
    const horizon = LG.schedHorizon(ps);
    if (horizon > LG.SCHED_MAX_TICKS) {
      return [{ t: 0, cur: null, rq: [], gantt: [], ps, cs: 0, end: true, tooLong: true,
        why: `This workload needs up to ${horizon} ticks; the visualiser draws one step per tick and stops at ` +
          `${LG.SCHED_MAX_TICKS}. Use shorter bursts.` }];
    }
    const gantt = [], frames = [], rq = [], st = { slice: 0, note: '' };
    let t = 0, cur = null, cs = 0, done = 0;
    const snapPs = () => ps.map(p => Object.assign({}, p));
    const arrive = () => ps.filter(p => p.a === t).forEach(p => rq.push(p));
    arrive();
    while (done < ps.length && t <= horizon) {
      let why = '';
      st.note = '';
      if (cur) {
        const r = preempt(algo, cur, rq, st, q);
        if (r) { rq.push(cur); why = r; cur = null; }
      }
      if (!cur && rq.length) {
        const pick = pickNext(algo, rq);
        rq.splice(rq.indexOf(pick), 1);
        const last = gantt[gantt.length - 1];
        if (last && last.p && last.p !== pick.n) cs++;
        cur = pick; st.slice = 0;
        if (cur.first == null) cur.first = t;
        why += (why ? ' ' : '') + `Scheduler picks <b>${cur.n}</b>${PICK_WHY[algo](cur)}.`;
      }
      gantt.push({ t, p: cur ? cur.n : null, c: cur ? cur.c : null });
      if (!why) why = st.note || (cur ? `${cur.n} keeps running (remaining ${cur.rem}).` : 'CPU idle: no ready process.');
      const rqNames = rq.map(p => p.n + (algo === 'MLFQ' ? '·L' + p.lvl : ''));
      frames.push({ t, cur: cur && cur.n, rq: rqNames, why, gantt: gantt.slice(), ps: snapPs(), cs });
      t++;
      if (cur) {
        cur.rem--; st.slice++;
        if (cur.rem === 0) {
          cur.fin = t; done++;
          frames[frames.length - 1].why += ` ${cur.n} finishes at t = ${t}.`;
          frames[frames.length - 1].ps = snapPs();
          cur = null;
        }
      }
      arrive();
    }
    frames.push({ t, cur: null, rq: [], why: 'All processes are finished.', gantt: gantt.slice(), ps: snapPs(), cs, end: true });
    return frames;
  };

  // Gantt as a string, one letter per tick ('.' = idle). Used by the tests and the compare table.
  LG.ganttString = frames => frames[frames.length - 1].gantt.map(g => g.p || '.').join('');
  LG.schedStats = function (frames) {
    const ps = frames[frames.length - 1].ps, n = ps.length || 1;
    const sum = f => ps.reduce((x, p) => x + f(p), 0);
    return {
      wait: sum(p => p.fin - p.a - p.b) / n,
      turnaround: sum(p => p.fin - p.a) / n,
      response: sum(p => p.first - p.a) / n,
      switches: frames[frames.length - 1].cs,
      finish: Object.fromEntries(ps.map(p => [p.n, p.fin]))
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
