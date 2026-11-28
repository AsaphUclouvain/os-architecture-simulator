/* logic/syncqueue.js — wait queues of a mutex or a semaphore, together with the scheduler's ready queue.
   No drawing code: inputs in, states out; tests in tests/sims/syncqueue.test.js.

   Every thread runs the same loop `loops` times:
       acquire  (pthread_mutex_lock / sem_wait)
       critical section, `cs` steps
       release  (pthread_mutex_unlock / sem_post)
       remainder, 1 step
   Time advances in ticks. In one tick: (1) the scheduler fills every idle CPU from the ready queue,
   (2) every CPU runs one line of its thread, CPU 0 first (the atomic instruction inside lock/wait
   serialises two CPUs that touch the primitive in the same tick), (3) a thread that used up its quantum
   goes back to the tail of the ready queue if someone is waiting for a CPU.

   cfg:
     mode   'mutex' | 'sem'
     conv   'nonneg' (LINFO1252 lecture 07 slide 7: value >= 0, waiters only in the queue)
            'signed' (lecture 07 slide 9: decrement first; a negative value = minus the number of waiters)
     init   initial semaphore value
     n      threads (2..6)        cores  CPUs (1..2)       cs  critical-section steps     loops  1..2
     sched  'rr' (FIFO ready queue + quantum) | 'prio' (highest priority first, preemptive) | 'random' | 'manual'
     q      quantum in ticks      wake  'fifo' | 'prio' (which waiter a release wakes)
     prio   array of priorities (higher = more important)       seed  for 'random'

   Release hands the lock / permit straight to the woken waiter (OSTEP fig. 28.9, slide 7 "celui-ci devient Ready"):
   the waiter becomes Ready already holding it, and later goes into the critical section without trying again. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};

  LG.SQ_DEFAULT = { mode: 'mutex', conv: 'nonneg', init: 1, n: 4, cores: 1, cs: 2, loops: 1, sched: 'rr', q: 2,
    wake: 'fifo', prio: [1, 1, 1, 1, 1, 1], seed: 7 };

  LG.sqProgram = function (cfg) {
    if (cfg.mode === 'rdv') return [
      { op: 'p1', text: 'premiere_phase();' },
      { op: 'mlock', text: 'pthread_mutex_lock(&mutex);' },
      { op: 'count', text: 'count++; if (count == N) sem_post(&rendezvous);' },
      { op: 'munlock', text: 'pthread_mutex_unlock(&mutex);' },
      { op: 'swait', text: 'sem_wait(&rendezvous);    // barrier' },
      { op: 'spost', text: 'sem_post(&rendezvous);    // let the next one through' },
      { op: 'p2', text: 'seconde_phase();' }];
    const m = cfg.mode === 'mutex';
    const p = [{ op: 'acq', text: m ? 'pthread_mutex_lock(&m);' : 'sem_wait(&s);' }];
    for (let k = 1; k <= cfg.cs; k++) p.push({ op: 'cs', text: `critical_section();   // step ${k} of ${cfg.cs}` });
    p.push({ op: 'rel', text: m ? 'pthread_mutex_unlock(&m);' : 'sem_post(&s);' });
    p.push({ op: 'rem', text: 'remainder();          // outside the critical section' });
    return p;
  };

  const name = i => 'T' + (i + 1);
  LG.sqInit = function (cfg0) {
    const cfg = Object.assign({}, LG.SQ_DEFAULT, cfg0);
    cfg.prio = (cfg.prio || []).slice();
    const th = [];
    for (let i = 0; i < cfg.n; i++) th.push({ id: i, name: name(i), st: 'ready', pc: 0, loop: 0, prio: +cfg.prio[i] || 1,
      core: null, q: 0, eintr: false, finish: null, waitedSince: null });
    return { cfg, prog: LG.sqProgram(cfg), tick: 0, th, ready: th.map(t => t.id), waitq: [],
      cores: new Array(cfg.cores).fill(null), owner: null, value: cfg.mode === 'sem' ? cfg.init : cfg.mode === 'rdv' ? 0 : null,
      mq: [], count: 0, granted: null,
      rng: (cfg.seed >>> 0) || 1, events: [], stuck: false, maxQ: 0, maxIn: 0, minValue: cfg.mode === 'sem' ? cfg.init : cfg.mode === 'rdv' ? 0 : null };
  };

  const clone = s => Object.assign({}, s, { th: s.th.map(t => Object.assign({}, t)), ready: s.ready.slice(),
    waitq: s.waitq.slice(), mq: s.mq.slice(), cores: s.cores.slice(), events: [] });

  // Threads that hold the mutex or a permit: past the acquire line and not yet past the release line.
  LG.sqHolders = s => s.cfg.mode === 'rdv' ? (s.owner === null ? [] : [s.owner]) : s.th.filter(t => t.st !== 'done' && t.pc >= 1 && t.pc <= s.cfg.cs + 1).map(t => t.id);
  LG.sqDone = s => s.th.every(t => t.st === 'done');
  LG.sqRunning = s => s.cores.filter(c => c !== null);
  // Manual scheduling: the first idle CPU that needs the user to choose a thread, or -1.
  LG.sqNeedsPick = s => (s.cfg.sched === 'manual' && s.ready.length && !LG.sqDone(s)) ? s.cores.indexOf(null) : -1;

  function ev(s, kind, who, text) { s.events.push({ t: s.tick, kind, who, text }); }
  function rand(s) { s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0; return s.rng / 4294967296; }

  function put(s, tid, core, why) {
    const t = s.th[tid];
    s.ready.splice(s.ready.indexOf(tid), 1);
    t.st = 'running'; t.core = core; t.q = 0; s.cores[core] = tid;
    ev(s, 'dispatch', t.name, `${why}: ${t.name} goes from the ready queue to CPU ${core} (Ready → Running).`);
  }
  function toReady(s, tid) {
    const t = s.th[tid];
    if (t.core !== null) s.cores[t.core] = null;
    t.st = 'ready'; t.core = null; t.q = 0; s.ready.push(tid);
  }

  function choose(s) {
    const r = s.ready;
    if (s.cfg.sched === 'prio') {
      let best = r[0];
      r.forEach(id => { if (s.th[id].prio > s.th[best].prio) best = id; });
      return best;
    }
    if (s.cfg.sched === 'random') return r[Math.floor(rand(s) * r.length)];
    return r[0];
  }
  const policyName = s => ({ rr: 'Round robin takes the head of the ready queue',
    prio: 'The priority scheduler takes the highest-priority ready thread', random: 'The scheduler picks a ready thread at random',
    manual: 'You chose' })[s.cfg.sched];

  function dispatchAll(s) {
    if (s.cfg.sched === 'manual') return;
    for (let c = 0; c < s.cores.length; c++) {
      if (s.cores[c] === null && s.ready.length) put(s, choose(s), c, policyName(s));
    }
    if (s.cfg.sched !== 'prio') return;
    // Preemptive priority: a ready thread more important than a running one takes its CPU.
    for (;;) {
      if (!s.ready.length) return;
      const cand = choose(s);
      let low = -1;
      s.cores.forEach((tid, c) => { if (tid !== null && (low < 0 || s.th[tid].prio <= s.th[s.cores[low]].prio)) low = c; });
      if (low < 0 || s.th[cand].prio <= s.th[s.cores[low]].prio) return;
      const v = s.th[s.cores[low]];
      toReady(s, v.id);
      ev(s, 'preempt', v.name, `${v.name} (priority ${v.prio}) is preempted on CPU ${low}: ${s.th[cand].name} (priority ` +
        `${s.th[cand].prio}) is ready and more important. ${v.name} goes back to the ready queue` +
        (LG.sqHolders(s).includes(v.id) ? ', still holding ' + (s.cfg.mode !== 'sem' ? 'the mutex.' : 'its permit.') : '.'));
      put(s, cand, low, 'Priority preemption');
    }
  }

  function pickWaiter(s, q) {
    let i = 0;
    if (s.cfg.wake === 'prio') q.forEach((id, k) => { if (s.th[id].prio > s.th[q[i]].prio) i = k; });
    return q.splice(i, 1)[0];
  }
  // q: the wait queue (s.waitq: the semaphore's, or the mutex's in mutex mode; s.mq: the mutex's in rendezvous mode)
  function block(s, t, q) {
    q = q || s.waitq;
    s.cores[t.core] = null; t.core = null; t.st = 'blocked'; t.q = 0; t.waitedSince = s.tick;
    q.push(t.id); s.maxQ = Math.max(s.maxQ, q.length);
  }
  // The woken thread leaves the queue already past its acquire line: it was granted the lock / permit.
  function wakeOne(s, q) {
    const w = s.th[pickWaiter(s, q || s.waitq)];
    w.pc++; w.st = 'ready'; w.waitedSince = null; s.ready.push(w.id);
    return w;
  }
  // sem_wait / sem_post for the rendezvous semaphore (initial value 0), in either convention.
  function rdvWait(s, t) {
    const signed = s.cfg.conv === 'signed', old = s.value, retry = t.eintr ? ' again (its earlier call failed with EINTR)' : '';
    t.eintr = false;
    if (signed ? s.value - 1 >= 0 : s.value > 0) {
      s.value--; t.pc++;
      ev(s, 'acquire', t.name, `${t.name} calls sem_wait${retry}: value ${vstr(old)} \u2192 ${vstr(s.value)}, so it goes through the turnstile without blocking.`);
      return;
    }
    if (signed) s.value--;
    block(s, t);
    const w = s.waitq.map(id => s.th[id].name).join(', ');
    ev(s, 'block', t.name, `${t.name} calls sem_wait${retry} at the barrier: ` + (signed
      ? `value ${vstr(old)} \u2192 ${vstr(s.value)}, negative, so it blocks. Wait queue [${w}]: ${-s.value} thread(s), and \u2212${-s.value} says exactly that.`
      : `value 0, so it blocks (the value stays 0). Wait queue [${w}].`) + ` count = ${s.count} of ${s.cfg.n}.`);
  }
  function rdvPost(s, t, why) {
    const signed = s.cfg.conv === 'signed', old = s.value;
    if (signed) s.value++;
    const someone = signed ? s.value <= 0 : s.waitq.length > 0;
    if (!someone) {
      if (!signed) s.value++;
      ev(s, 'release', t.name, `${t.name} calls sem_post (${why}): value ${vstr(old)} \u2192 ${vstr(s.value)}, nobody was waiting.`);
      return;
    }
    const w = wakeOne(s);
    s.granted = w.id;
    const left = s.waitq.length;
    ev(s, 'wake', w.name, `${t.name} calls sem_post (${why}): ` + (signed ? `value ${vstr(old)} \u2192 ${vstr(s.value)}. ` : 'the value stays 0. ') +
      `${w.name} leaves the wait queue with the permit and becomes Ready. ` +
      (signed && s.value < 0
        ? `<b>The value is still ${vstr(s.value)}, yet ${w.name} may go on</b>: ${vstr(s.value)} counts the ${left} thread(s) still blocked ` +
          `[${s.waitq.map(id => s.th[id].name).join(', ')}], not ${w.name}. ${w.name}'s permission came with the post that woke it; it never reads the value again.`
        : left ? `${left} thread(s) still blocked.` : 'Nobody is left in the wait queue.') +
      ` When ${w.name} runs, its own sem_post passes the permit on to the next waiter (the relay, or turnstile).`);
  }
  const vstr = v => v < 0 ? '−' + (-v) : String(v);

  function exec(s, t) {
    const ins = s.prog[t.pc], M = s.cfg.mode === 'mutex', signed = s.cfg.conv === 'signed';
    const wq = () => s.waitq.map(id => s.th[id].name).join(', ');
    const retry = t.eintr ? ' (its earlier sem_wait failed with EINTR, so the retry loop calls it again)' : '';
    if (s.cfg.mode === 'rdv') return execRdv(s, t, ins);
    t.eintr = false;
    switch (ins.op) {
      case 'acq':
        if (M) {
          if (s.owner === null) { s.owner = t.id; t.pc = 1; ev(s, 'acquire', t.name, `${t.name} locks the mutex: it was free, so ${t.name} owns it and goes on.`); }
          else {
            block(s, t);
            ev(s, 'block', t.name, `${t.name} calls lock, but ${s.th[s.owner].name} owns the mutex: ${t.name} joins the tail of the mutex's wait queue ` +
              `[${wq()}] and leaves its CPU (Running → Blocked). It uses no CPU while it waits.`);
          }
        } else if (signed) {
          const old = s.value; s.value--;
          if (s.value < 0) {
            block(s, t);
            ev(s, 'block', t.name, `${t.name} calls sem_wait${retry}: value ${vstr(old)} → ${vstr(s.value)}. Negative, so ${t.name} joins the tail of the ` +
              `wait queue [${wq()}] and leaves its CPU (Running → Blocked). −${-s.value} = ${-s.value} thread(s) waiting.`);
          } else { t.pc = 1; ev(s, 'acquire', t.name, `${t.name} calls sem_wait${retry}: value ${vstr(old)} → ${vstr(s.value)}, not negative, so it goes on into the critical section.`); }
        } else if (s.value > 0) {
          s.value--; t.pc = 1;
          ev(s, 'acquire', t.name, `${t.name} calls sem_wait${retry}: value was ${s.value + 1} > 0, so it becomes ${s.value} and ${t.name} goes on.`);
        } else {
          block(s, t);
          ev(s, 'block', t.name, `${t.name} calls sem_wait${retry}: value is 0, so ${t.name} joins the tail of the wait queue [${wq()}] and leaves its CPU ` +
            '(Running → Blocked). The value stays 0: with this convention it never goes below zero.');
        }
        break;
      case 'cs':
        t.pc++;
        ev(s, 'cs', t.name, `${t.name} runs step ${t.pc - 1} of its critical section.`);
        break;
      case 'rel': {
        t.pc++;
        if (M) {
          if (s.waitq.length) {
            const w = wakeOne(s); s.owner = w.id;
            ev(s, 'wake', w.name, `${t.name} unlocks. ${w.name} is taken from the ${s.cfg.wake === 'prio' ? 'wait queue (highest priority first)' : 'head of the wait queue'} ` +
              `and made Ready (Blocked → Ready), and the mutex is handed straight to it. ${w.name} does not run yet: it waits in the ready queue for a CPU.`);
          } else { s.owner = null; ev(s, 'release', t.name, `${t.name} unlocks. Nobody is waiting, so the mutex is free.`); }
        } else if (signed) {
          const old = s.value; s.value++;
          if (s.value <= 0) {
            const w = wakeOne(s);
            ev(s, 'wake', w.name, `${t.name} calls sem_post: value ${vstr(old)} → ${vstr(s.value)}. Still ≤ 0, so someone was waiting: ${w.name} leaves the ` +
              `wait queue and becomes Ready, already holding the permit, so it will not decrement again. It runs when the scheduler picks it.`);
          } else ev(s, 'release', t.name, `${t.name} calls sem_post: value ${vstr(old)} → ${vstr(s.value)}. Positive, so nobody was waiting.`);
        } else if (s.waitq.length) {
          const w = wakeOne(s);
          ev(s, 'wake', w.name, `${t.name} calls sem_post: the queue holds a blocked thread, so ${w.name} becomes Ready (Blocked → Ready) and gets the permit. ` +
            `The value stays ${s.value}. ${w.name} runs when the scheduler picks it.`);
        } else { s.value++; ev(s, 'release', t.name, `${t.name} calls sem_post: the queue is empty, so the value goes up to ${s.value}.`); }
        break;
      }
      case 'rem':
        t.loop++;
        if (t.loop >= s.cfg.loops) {
          s.cores[t.core] = null; t.core = null; t.st = 'done'; t.pc = s.prog.length; t.finish = s.tick;
          ev(s, 'done', t.name, `${t.name} runs its remainder code and exits (finished at tick ${s.tick}).`);
        } else { t.pc = 0; ev(s, 'cs', t.name, `${t.name} runs its remainder code and loops back to the acquire line.`); }
        break;
    }
  }

  function execRdv(s, t, ins) {
    const N = s.cfg.n;
    switch (ins.op) {
      case 'p1': t.pc++; ev(s, 'cs', t.name, `${t.name} runs its first phase.`); break;
      case 'mlock':
        if (s.owner === null) { s.owner = t.id; t.pc++; ev(s, 'acquire', t.name, `${t.name} locks the mutex that protects count.`); }
        else {
          block(s, t, s.mq);
          ev(s, 'block', t.name, `${t.name} wants the mutex, but ${s.th[s.owner].name} owns it: ${t.name} joins the mutex's wait queue ` +
            `[${s.mq.map(id => s.th[id].name).join(', ')}] (Running \u2192 Blocked).`);
        }
        break;
      case 'count':
        s.count++; t.pc++;
        if (s.count === N) {
          ev(s, 'cs', t.name, `${t.name} does count++: count = ${N} = N. ${t.name} is the last to arrive, so it opens the barrier.`);
          rdvPost(s, t, 'the last arrival opens the barrier');
        } else ev(s, 'cs', t.name, `${t.name} does count++: count = ${s.count} of ${N}. Not everyone is here yet.`);
        break;
      case 'munlock':
        t.pc++;
        if (s.mq.length) {
          const w = wakeOne(s, s.mq); s.owner = w.id;
          ev(s, 'wake', w.name, `${t.name} unlocks the mutex; ${w.name} gets it and becomes Ready (Blocked \u2192 Ready).`);
        } else { s.owner = null; ev(s, 'release', t.name, `${t.name} unlocks the mutex.`); }
        break;
      case 'swait': rdvWait(s, t); break;
      case 'spost':
        t.pc++;
        if (s.granted === t.id) s.granted = null;
        rdvPost(s, t, 'relay: let the next thread through');
        break;
      case 'p2':
        if (s.granted === t.id) s.granted = null;
        s.cores[t.core] = null; t.core = null; t.st = 'done'; t.pc = s.prog.length; t.finish = s.tick;
        ev(s, 'done', t.name, `${t.name} runs its second phase and exits.`);
        break;
    }
  }

  function after(s) {
    if (s.value !== null) s.minValue = Math.min(s.minValue, s.value);
    s.maxIn = Math.max(s.maxIn, LG.sqHolders(s).length);
    s.stuck = !LG.sqDone(s) && !LG.sqRunning(s).length && !s.ready.length;
  }

  const result = (s, fallback) => ({ state: s, events: s.events, msg: s.events.length ? s.events.map(e => e.text).join(' ') : fallback });

  // One tick of time.
  LG.sqStep = function (s0) {
    if (LG.sqDone(s0) || s0.stuck) return result(clone(s0), 'Nothing left to run.');
    if (LG.sqNeedsPick(s0) >= 0) return result(clone(s0), 'A CPU is idle: choose which ready thread the scheduler puts on it.');
    const s = clone(s0);
    s.tick++;
    dispatchAll(s);
    s.cores.slice().forEach(tid => { if (tid !== null) exec(s, s.th[tid]); });
    // Quantum: a thread that used its time slice is preempted, but only if someone is waiting for a CPU.
    s.cores.forEach((tid, c) => {
      if (tid === null) return;
      const t = s.th[tid]; t.q++;
      if (t.q < s.cfg.q) return;
      const rival = s.cfg.sched === 'prio' ? s.ready.some(id => s.th[id].prio >= t.prio) : s.ready.length > 0;
      if (!rival) return;
      const holds = LG.sqHolders(s).includes(tid);
      toReady(s, tid);
      ev(s, 'preempt', t.name, `Timer interrupt on CPU ${c}: ${t.name} used its quantum of ${s.cfg.q} tick(s) and goes to the tail of the ready queue ` +
        `(Running → Ready)` + (holds ? `, <b>still holding ${s.cfg.mode !== 'sem' ? 'the mutex' : 'its permit'}</b>.` : '.'));
    });
    after(s);
    if (s.stuck) ev(s, 'stuck', '', 'Every thread that has not finished is blocked, and nobody is left to call ' +
      (s.cfg.mode === 'mutex' ? 'unlock' : s.cfg.mode === 'rdv' ? 'sem_post (fewer than N threads ever reach the barrier)' : 'sem_post') + ': they wait forever.');
    return result(s, 'Nothing happened.');
  };

  // Manual scheduling: put a ready thread on an idle CPU (no time passes).
  LG.sqDispatch = function (s0, core, tid) {
    const s = clone(s0);
    if (s.cores[core] !== null || !s.ready.includes(tid)) return result(s, 'Not possible now.');
    put(s, tid, core, 'You are the scheduler');
    return result(s);
  };

  // A timer interrupt on one CPU only: that CPU's thread goes back to the ready queue. The other CPU keeps running.
  LG.sqInterrupt = function (s0, core) {
    const s = clone(s0), tid = s.cores[core];
    if (tid === null || tid === undefined) return result(s, `CPU ${core} is idle.`);
    const t = s.th[tid], holds = LG.sqHolders(s).includes(tid);
    toReady(s, tid);
    ev(s, 'preempt', t.name, `Interrupt on CPU ${core}: the scheduler preempts ${t.name}, which goes to the tail of the ready queue (Running → Ready)` +
      (holds ? (s.cfg.mode !== 'sem' ? ', <b>still holding the mutex</b>: anyone who tries to lock it now has to wait.' : ', <b>still holding its permit</b>: that permit stays taken until it runs again and calls sem_post.') : '.') +
      (s.cores.length > 1 ? ' The interrupt only concerns this CPU: the other one keeps running its thread.' : ''));
    after(s);
    return result(s);
  };

  /* A POSIX signal (e.g. SIGUSR1, caught by a handler installed without SA_RESTART) delivered to a blocked thread.
     Not the same thing as sem_post: it does not give a permit.
     - sem_wait: interrupted by the handler, it fails with errno EINTR; the thread leaves the wait queue (Ready) and its
       retry loop calls sem_wait again when it runs. In the signed convention the decrement is undone.
     - pthread_mutex_lock: never fails with EINTR; after the handler the thread waits again as if nothing happened. */
  LG.sqSignal = function (s0, tid) {
    const s = clone(s0), t = s.th[tid];
    if (t.st !== 'blocked') return result(s, `${t.name} is not blocked.`);
    if (s.cfg.mode === 'mutex' || s.mq.includes(tid)) {
      ev(s, 'signal', t.name, `A signal is delivered to ${t.name}. Its handler runs, then ${t.name} goes back to waiting for the mutex: ` +
        'pthread_mutex_lock never fails with EINTR. Nothing changes in the queue. A signal is not an unlock.');
    } else {
      s.waitq.splice(s.waitq.indexOf(tid), 1);
      if (s.cfg.conv === 'signed') s.value++;
      t.st = 'ready'; t.eintr = true; t.waitedSince = null; s.ready.push(tid);
      ev(s, 'signal', t.name, `A signal is delivered to ${t.name} while it is blocked in sem_wait (handler installed without SA_RESTART). The handler runs and ` +
        `sem_wait fails with errno EINTR: ${t.name} leaves the wait queue without a permit and becomes Ready` +
        (s.cfg.conv === 'signed' ? `; the value goes back up to ${vstr(s.value)} because it no longer waits` : '') +
        `. Its loop <code>while (sem_wait(&s) != 0) {}</code> will try again when it runs. A signal is not a sem_post.`);
    }
    after(s);
    return result(s);
  };

  // Run to the end without user input (not for manual scheduling). Returns every state, the first one included.
  LG.sqRun = function (cfg, max) {
    let s = LG.sqInit(cfg);
    const out = [s];
    for (let i = 0; i < (max || 500) && !LG.sqDone(s) && !s.stuck; i++) { s = LG.sqStep(s).state; out.push(s); }
    return out;
  };
})(typeof window !== 'undefined' ? window : globalThis);
