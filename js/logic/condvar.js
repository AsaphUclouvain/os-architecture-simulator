/* logic/condvar.js — condition variables on a one-slot buffer (one producer P, two consumers C1 and C2), the
   example of OSTEP chapter 30. No drawing code. Options:
     loop: 'while' | 'if'          how the wait condition is checked
     wake: 'signal' | 'broadcast'  how many sleepers one call wakes
     cvs:  'two' | 'one'           separate 'empty'/'fill' variables, or one shared variable
   Wait follows Mesa semantics (as in pthreads): a woken thread only becomes ready; it must take the lock again,
   and by then the condition may be false again. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};
  LG.CV_THREADS = ['P', 'C1', 'C2'];
  const isProd = t => t === 'P';

  LG.cvProgram = function (opts, t) {
    const prod = isProd(t);
    const cvWait = opts.cvs === 'one' ? 'cond' : (prod ? 'empty' : 'fill');
    const cvSig = opts.cvs === 'one' ? 'cond' : (prod ? 'fill' : 'empty');
    const cond = prod ? 'count == 1' : 'count == 0';
    const call = opts.wake === 'broadcast' ? 'pthread_cond_broadcast' : 'pthread_cond_signal';
    return [
      { op: 'lock', text: 'pthread_mutex_lock(&m);' },
      { op: 'check', text: `${opts.loop === 'if' ? 'if' : 'while'} (${cond})` },
      { op: 'wait', cv: cvWait, text: `    pthread_cond_wait(&${cvWait}, &m);` },
      { op: prod ? 'put' : 'get', text: prod ? 'put(item);  count = 1;' : 'item = get();  count = 0;' },
      { op: 'signal', cv: cvSig, text: `${call}(&${cvSig});` },
      { op: 'unlock', text: 'pthread_mutex_unlock(&m);   // and loop' }
    ];
  };

  LG.cvInit = function (opts) {
    const progs = {}, pc = {}, st = {};
    LG.CV_THREADS.forEach(t => { progs[t] = LG.cvProgram(opts, t); pc[t] = 0; st[t] = 'run'; });
    const cvq = opts.cvs === 'one' ? { cond: [] } : { empty: [], fill: [] };
    return { opts, progs, pc, st, lock: null, count: 0, cvq, err: null, items: 0 };
  };
  const clone = s => ({ opts: s.opts, progs: s.progs, pc: Object.assign({}, s.pc), st: Object.assign({}, s.st),
    lock: s.lock, count: s.count, cvq: Object.fromEntries(Object.entries(s.cvq).map(([k, v]) => [k, v.slice()])),
    err: s.err, items: s.items });

  // Can thread t take a step now? Sleeping threads cannot; a thread that needs the lock waits until it is free.
  LG.cvCanStep = function (s, t) {
    if (s.err || s.st[t] === 'sleep') return false;
    const op = s.progs[t][s.pc[t]].op;
    if (s.st[t] === 'wake' || op === 'lock') return s.lock === null;
    return true;
  };
  LG.cvAllAsleep = s => LG.CV_THREADS.every(t => s.st[t] === 'sleep');

  function wake(s, cv, all) {
    const q = s.cvq[cv];
    const woken = all ? q.splice(0) : q.splice(0, q.length ? 1 : 0);
    woken.forEach(t => { s.st[t] = 'wake'; });
    return woken;
  }

  LG.cvStep = function (s0, t) {
    const s = clone(s0);
    if (!LG.cvCanStep(s, t)) return { state: s, msg: `${t} cannot run now.` };
    if (s.st[t] === 'wake') {
      s.lock = t; s.st[t] = 'run';
      const where = s.opts.loop === 'if' ? 'goes straight on to the next line: it does <b>not</b> check the condition again'
        : 'goes back to the top of the while loop and checks the condition again';
      return { state: s, msg: `${t} returns from pthread_cond_wait holding the lock again, and ${where}.` };
    }
    const ins = s.progs[t][s.pc[t]];
    let msg = '';
    switch (ins.op) {
      case 'lock':
        s.lock = t; s.pc[t] = 1; msg = `${t} takes the mutex.`; break;
      case 'check': {
        const c = isProd(t) ? s.count === 1 : s.count === 0;
        s.pc[t] = c ? 2 : 3;
        msg = `${t} checks <code>${isProd(t) ? 'count == 1' : 'count == 0'}</code>: count is ${s.count}, so ` +
          (c ? 'it must wait.' : 'it can go on.');
        break;
      }
      case 'wait':
        s.lock = null; s.st[t] = 'sleep'; s.cvq[ins.cv].push(t);
        s.pc[t] = s.opts.loop === 'if' ? 3 : 1; // where it resumes after waking
        msg = `${t} calls wait on <b>${ins.cv}</b>: in one atomic step it releases the mutex and goes to sleep.`;
        break;
      case 'put':
        if (s.count === 1) { s.err = `${t} put an item into a full buffer: an item is overwritten and lost.`; msg = s.err; break; }
        s.count = 1; s.items++; s.pc[t] = 4; msg = `${t} puts item ${s.items} in the buffer (count = 1).`; break;
      case 'get':
        if (s.count === 0) {
          s.err = `${t} calls get() on an <b>empty</b> buffer! It was woken while the buffer was full, but another ` +
            'thread emptied it before it got the lock back. With <code>if</code> nothing checks again.';
          msg = s.err; break;
        }
        s.count = 0; s.pc[t] = 4; msg = `${t} takes the item (count = 0).`; break;
      case 'signal': {
        const all = s.opts.wake === 'broadcast';
        const w = wake(s, ins.cv, all);
        s.pc[t] = 5;
        msg = `${t} ${all ? 'broadcasts' : 'signals'} <b>${ins.cv}</b>: ` +
          (w.length ? `${w.join(' and ')} ${w.length > 1 ? 'are' : 'is'} woken (ready, but must take the lock first).`
            : 'nobody is sleeping on it, so the signal is lost (condition variables have no memory).');
        break;
      }
      case 'unlock':
        s.lock = null; s.pc[t] = 0; msg = `${t} releases the mutex and loops back.`; break;
    }
    return { state: s, msg };
  };

  // A spurious wakeup: the thread leaves the wait queue although nobody signalled.
  LG.cvSpurious = function (s0, t) {
    const s = clone(s0);
    if (s.st[t] !== 'sleep') return { state: s, msg: `${t} is not sleeping.` };
    Object.values(s.cvq).forEach(q => { const i = q.indexOf(t); if (i >= 0) q.splice(i, 1); });
    s.st[t] = 'wake';
    return { state: s, msg: `<b>Spurious wakeup</b>: ${t} leaves the wait queue although nobody signalled. POSIX allows this.` };
  };

  // Explore every interleaving. bad = 'error' | 'asleep'. Returns {found, trace, states}.
  LG.cvExplore = function (opts, bad, withSpurious) {
    const key = s => JSON.stringify([s.pc, s.st, s.lock, s.count, s.cvq, !!s.err]);
    const start = LG.cvInit(opts);
    const seen = new Map([[key(start), null]]);
    const queue = [start];
    while (queue.length) {
      const s = queue.shift();
      const hit = bad === 'error' ? !!s.err : LG.cvAllAsleep(s);
      if (hit) {
        const trace = [];
        let k = key(s);
        while (seen.get(k)) { const [pk, a] = seen.get(k); trace.unshift(a); k = pk; }
        return { found: true, trace, states: seen.size };
      }
      if (s.err) continue;
      const moves = [];
      LG.CV_THREADS.forEach(t => {
        if (LG.cvCanStep(s, t)) moves.push([t, LG.cvStep(s, t).state]);
        if (withSpurious && s.st[t] === 'sleep') moves.push(['spurious ' + t, LG.cvSpurious(s, t).state]);
      });
      for (const [a, n] of moves) {
        const k = key(n);
        if (!seen.has(k)) { seen.set(k, [key(s), a]); queue.push(n); }
      }
    }
    return { found: false, trace: null, states: seen.size };
  };
})(typeof window !== 'undefined' ? window : globalThis);
