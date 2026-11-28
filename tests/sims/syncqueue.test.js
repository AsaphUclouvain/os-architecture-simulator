/* Known answers for "Wait queues: mutex vs semaphore". Every expected value is worked out by hand from the rules in
   js/logic/syncqueue.js (one tick: dispatch idle CPUs, run one line per CPU with CPU 0 first, then preempt a thread
   whose quantum is used up if someone is in the ready queue). Program with cs = 1: acquire, cs, release, remainder.
   The two semaphore conventions are lecture 07 slide 7 (value >= 0) and slide 9 (signed value). */
const base = { n: 3, cores: 1, cs: 1, loops: 1, sched: 'rr', wake: 'fifo', prio: [1, 1, 1] };
const last = a => a[a.length - 1];
const fin = s => s.th.map(t => t.finish);
const at = (OS, cfg, tick) => OS.logic.sqRun(cfg)[tick];

module.exports = {
  id: 'syncqueue',
  cases: {
    'mutex, 1 CPU, quantum 10: no contention, threads finish at ticks 4, 8, 12': (OS, assert) => {
      // T1 runs its 4 lines in ticks 1-4 without being preempted, then T2 in 5-8, then T3 in 9-12. Nobody ever blocks.
      const run = OS.logic.sqRun(Object.assign({}, base, { mode: 'mutex', q: 10 }));
      assert.deepStrictEqual(fin(last(run)), [4, 8, 12]);
      assert.strictEqual(last(run).maxQ, 0);
    },
    'mutex, 1 CPU, quantum 1: T2 and T3 queue behind T1 and get the mutex in FIFO order (finish 7, 10, 12)': (OS, assert) => {
      /* By hand. ready [T1 T2 T3]
         t1 T1 locks (owner T1), quantum used, ready [T2 T3 T1]     t2 T2 lock fails -> wait queue [T2]
         t3 T3 lock fails -> wait queue [T2 T3]                       t4 T1 cs (ready empty, keeps the CPU)
         t5 T1 unlocks: T2 gets the mutex, Ready; T1 preempted, ready [T2 T1]
         t6 T2 cs, preempted, ready [T1 T2]   t7 T1 remainder, exits
         t8 T2 unlocks: T3 gets the mutex; T2 preempted, ready [T3 T2]   t9 T3 cs, preempted, ready [T2 T3]
         t10 T2 exits   t11 T3 unlocks, nobody waits   t12 T3 exits */
      const cfg = Object.assign({}, base, { mode: 'mutex', q: 1 });
      const run = OS.logic.sqRun(cfg);
      assert.deepStrictEqual(run[3].waitq, [1, 2]);
      assert.strictEqual(run[3].th[1].st, 'blocked');
      assert.strictEqual(run[5].owner, 1);
      assert.strictEqual(run[5].th[1].st, 'ready'); // woken, but not running yet
      assert.deepStrictEqual(run[5].ready, [1, 0]);
      assert.strictEqual(run[8].owner, 2);
      assert.strictEqual(run[11].owner, null);
      assert.deepStrictEqual(fin(last(run)), [7, 10, 12]);
      assert.strictEqual(last(run).maxQ, 2);
      assert.strictEqual(last(run).maxIn, 1);
    },
    'same run with wake order = priority: the unlock at tick 5 wakes T3 (priority 3) before T2': (OS, assert) => {
      // Ticks 1-4 are the same as above (round robin ignores priorities), wait queue [T2 T3]; T1 unlocks at tick 5.
      const s = at(OS, Object.assign({}, base, { mode: 'mutex', q: 1, wake: 'prio', prio: [1, 1, 3] }), 5);
      assert.strictEqual(s.owner, 2);
      assert.deepStrictEqual(s.waitq, [1]);
    },
    'semaphore = 1, 2 CPUs, slide 9 (signed): value 1, 0, -1, 0, 1; T2 is woken by T1\'s post': (OS, assert) => {
      /* t1: T1 sem_wait 1 -> 0 goes on; T2 sem_wait 0 -> -1 blocks, CPU 1 idle.   t2: T1 cs.
         t3: T1 sem_post -1 -> 0 (<= 0): T2 Ready with the permit.   t4: T2 to CPU 1; T1 exits, T2 cs.
         t5: T2 post 0 -> 1.   t6: T2 exits. */
      const cfg = { mode: 'sem', conv: 'signed', init: 1, n: 2, cores: 2, cs: 1, loops: 1, sched: 'rr', q: 10, prio: [1, 1] };
      const run = OS.logic.sqRun(cfg);
      assert.deepStrictEqual(run.slice(1).map(s => s.value), [-1, -1, 0, 0, 1, 1]);
      assert.strictEqual(run[3].th[1].st, 'ready');
      assert.strictEqual(run[3].th[1].pc, 1);
      assert.deepStrictEqual(fin(last(run)), [4, 6]);
      assert.strictEqual(last(run).minValue, -1);
    },
    'same run, slide 7 (value >= 0): identical schedule, but the value never goes below 0': (OS, assert) => {
      // t1: T1 1 -> 0; T2 sees 0 and blocks (value stays 0). t3: post with a waiter hands it over, value stays 0.
      // t5: T2 posts with an empty queue, value 1.
      const cfg = { mode: 'sem', conv: 'nonneg', init: 1, n: 2, cores: 2, cs: 1, loops: 1, sched: 'rr', q: 10, prio: [1, 1] };
      const run = OS.logic.sqRun(cfg);
      assert.deepStrictEqual(run.slice(1).map(s => s.value), [0, 0, 0, 0, 1, 1]);
      assert.deepStrictEqual(fin(last(run)), [4, 6]);
      assert.strictEqual(last(run).minValue, 0);
    },
    'semaphore = 2, 2 CPUs: two threads are inside the critical section at the same time': (OS, assert) => {
      // t1: T1 2 -> 1 and T2 1 -> 0 both go on: two holders after tick 1.
      const s = at(OS, { mode: 'sem', conv: 'nonneg', init: 2, n: 3, cores: 2, cs: 2, loops: 1, sched: 'rr', q: 10, prio: [1, 1, 1] }, 1);
      assert.deepStrictEqual(OS.logic.sqHolders(s), [0, 1]);
    },
    'semaphore = 0, nobody posts: every thread blocks (signed value = -3, slide 7 value = 0)': (OS, assert) => {
      // 1 CPU, 3 threads: each sem_wait blocks in turn at ticks 1, 2, 3; then nothing can run.
      const c = Object.assign({}, base, { mode: 'sem', init: 0, q: 2 });
      const a = last(OS.logic.sqRun(Object.assign({ conv: 'signed' }, c)));
      const b = last(OS.logic.sqRun(Object.assign({ conv: 'nonneg' }, c)));
      assert.ok(a.stuck && b.stuck);
      assert.strictEqual(a.tick, 3);
      assert.strictEqual(a.value, -3);
      assert.strictEqual(b.value, 0);
      assert.deepStrictEqual(a.waitq, [0, 1, 2]);
    },
    'a signal is not a post: sem_wait fails with EINTR (thread leaves the queue), pthread_mutex_lock keeps waiting': (OS, assert) => {
      const L = OS.logic;
      // signed semaphore = 0: after tick 2, T1 and T2 are blocked and value = -2. Signal T1: value -1, T1 Ready, queue [T2].
      let s = at(OS, Object.assign({}, base, { mode: 'sem', conv: 'signed', init: 0, q: 2 }), 2);
      s = L.sqSignal(s, 0).state;
      assert.strictEqual(s.value, -1);
      assert.deepStrictEqual(s.waitq, [1]);
      assert.strictEqual(s.th[0].st, 'ready');
      assert.strictEqual(s.th[0].pc, 0); // no permit: it must call sem_wait again
      // mutex, quantum 1: at tick 3 T2 and T3 wait. A signal to T2 changes nothing.
      const m = at(OS, Object.assign({}, base, { mode: 'mutex', q: 1 }), 3);
      const m2 = L.sqSignal(m, 1).state;
      assert.deepStrictEqual(m2.waitq, [1, 2]);
      assert.strictEqual(m2.th[1].st, 'blocked');
    },
    'an interrupt on CPU 0 leaves CPU 1 running; a preempted holder keeps the mutex': (OS, assert) => {
      // mutex, 2 CPUs, q 10, after tick 1: T1 owns the mutex on CPU 0; T2 (CPU 1) found it locked and blocked, so CPU 1 is idle.
      const L = OS.logic;
      let s = at(OS, Object.assign({}, base, { mode: 'mutex', cores: 2, q: 10 }), 1);
      assert.deepStrictEqual(s.cores, [0, null]);
      s = L.sqInterrupt(s, 0).state;
      assert.strictEqual(s.owner, 0);
      assert.strictEqual(s.th[0].st, 'ready');
      // semaphore = 2 on 2 CPUs, after tick 1 both run; interrupt CPU 0 only.
      let t = at(OS, { mode: 'sem', conv: 'nonneg', init: 2, n: 3, cores: 2, cs: 2, loops: 1, sched: 'rr', q: 10, prio: [1, 1, 1] }, 1);
      t = L.sqInterrupt(t, 0).state;
      assert.deepStrictEqual(t.cores, [null, 1]);
    },
    'priority scheduler: the highest-priority thread runs first (T2 = 3 finishes at 4, T1 = 1 at 8)': (OS, assert) => {
      /* mutex, 1 CPU, priorities T1=1, T2=3, q 10. t1: the scheduler picks T2: locks. t2: cs. t3: unlocks. t4: exits.
         t5: T1 locks, t6 cs, t7 unlocks, t8 exits. */
      const run = OS.logic.sqRun({ mode: 'mutex', n: 2, cores: 1, cs: 1, loops: 1, sched: 'prio', q: 10, prio: [1, 3] });
      assert.deepStrictEqual(fin(last(run)), [8, 4]);
    },
    'preemptive priority: a ready thread more important than the running one takes its CPU at the next tick': (OS, assert) => {
      // Put T1 (priority 1) on the CPU by hand while T2 (priority 3) is ready. Next tick: T2 preempts T1, then locks.
      const L = OS.logic;
      let s = L.sqInit({ mode: 'mutex', n: 2, cores: 1, cs: 1, loops: 1, sched: 'prio', q: 10, prio: [1, 3] });
      s = L.sqDispatch(s, 0, 0).state;
      s = L.sqStep(s).state;
      assert.deepStrictEqual(s.cores, [1]);
      assert.deepStrictEqual(s.ready, [0]);
      assert.strictEqual(s.owner, 1);
    },
    'rendezvous (slide 15), N = 3, signed: T1 is woken and runs on while the value is still -1': (OS, assert) => {
      /* 1 CPU, round robin, quantum 10, program: phase 1, lock, count++ (post if count == N), unlock, sem_wait, sem_post, phase 2.
         By hand: T1 ticks 1-5, sem_wait 0 -> -1 blocks.  T2 ticks 6-10, -1 -> -2 blocks.
         T3: t11 phase 1, t12 lock, t13 count = 3 = N -> post: -2 -> -1, T1 Ready with the permit, t14 unlock,
         t15 sem_wait -1 -> -2 blocks.  T1: t16 sem_post (relay) -2 -> -1 wakes T2, t17 exits.
         T2: t18 post -1 -> 0 wakes T3, t19 exits.  T3: t20 post 0 -> 1, nobody waits, t21 exits. */
      const run = OS.logic.sqRun({ mode: 'rdv', conv: 'signed', n: 3, cores: 1, loops: 1, sched: 'rr', q: 10, wake: 'fifo', prio: [1, 1, 1] });
      const t13 = run[13];
      assert.strictEqual(t13.count, 3);
      assert.strictEqual(t13.value, -1);
      assert.strictEqual(t13.th[0].st, 'ready');
      assert.strictEqual(t13.th[0].pc, 5);          // past sem_wait: it holds the permit
      assert.deepStrictEqual(t13.waitq, [1]);         // -1 = the one thread still blocked (T2), not T1
      assert.strictEqual(t13.granted, 0);
      assert.strictEqual(run[15].value, -2);
      assert.deepStrictEqual(run[15].waitq, [1, 2]);
      assert.strictEqual(run[16].value, -1);
      assert.strictEqual(run[16].th[1].st, 'ready');
      assert.deepStrictEqual(run.slice(16).map(s => s.value), [-1, -1, 0, 0, 1, 1]);
      assert.deepStrictEqual(fin(last(run)), [17, 19, 21]);
    },
    'rendezvous, slide 7 counting: same schedule, the value stays 0 until the last post makes it 1': (OS, assert) => {
      const run = OS.logic.sqRun({ mode: 'rdv', conv: 'nonneg', n: 3, cores: 1, loops: 1, sched: 'rr', q: 10, wake: 'fifo', prio: [1, 1, 1] });
      assert.deepStrictEqual(fin(last(run)), [17, 19, 21]);
      assert.ok(run.slice(0, 20).every(s => s.value === 0));
      assert.strictEqual(last(run).value, 1);
    },
    'rendezvous: nobody starts phase 2 before all N have done count++ (300 random runs)': (OS, assert) => {
      const L = OS.logic;
      let seed = 99;
      const r = k => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k; };
      for (let i = 0; i < 300; i++) {
        const n = 2 + r(5), conv = r(2) ? 'signed' : 'nonneg';
        const cfg = { mode: 'rdv', conv, n, cores: 1 + r(2), loops: 1, sched: ['rr', 'prio', 'random'][r(3)], q: 1 + r(4),
          wake: r(2) ? 'fifo' : 'prio', prio: [...Array(n)].map(() => 1 + r(3)), seed: 1 + r(1000) };
        const run = L.sqRun(cfg, 2000);
        run.forEach(s => {
          if (s.th.some(t => t.pc >= 5)) assert.strictEqual(s.count, n, 'someone passed the barrier early: ' + JSON.stringify(cfg));
          if (conv === 'signed' && s.value < 0) assert.strictEqual(-s.value, s.waitq.length);
          if (conv === 'nonneg') assert.ok(s.value >= 0);
          assert.ok(s.mq.every(id => s.th[id].pc === 1) && s.waitq.every(id => s.th[id].pc === 4));
        });
        assert.ok(L.sqDone(last(run)), JSON.stringify(cfg));
        assert.strictEqual(last(run).value, 1);
      }
    },
    'invariants over 400 random configurations (mutual exclusion, semaphore bookkeeping)': (OS, assert) => {
      const L = OS.logic;
      let seed = 12345;
      const r = k => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k; };
      for (let i = 0; i < 400; i++) {
        const n = 2 + r(5), mode = r(2) ? 'mutex' : 'sem', conv = r(2) ? 'signed' : 'nonneg', init = 1 + r(3);
        const cfg = { mode, conv, init, n, cores: 1 + r(2), cs: 1 + r(3), loops: 1 + r(2), sched: ['rr', 'prio', 'random'][r(3)],
          q: 1 + r(4), wake: r(2) ? 'fifo' : 'prio', prio: [...Array(n)].map(() => 1 + r(3)), seed: 1 + r(1000) };
        const run = L.sqRun(cfg, 1000);
        run.forEach(s => {
          const h = L.sqHolders(s).length, w = s.waitq.length;
          if (mode === 'mutex') { assert.ok(h <= 1); assert.strictEqual(s.owner === null, h === 0); }
          else if (conv === 'signed') { assert.ok(h <= init); assert.strictEqual(s.value, init - h - w); }
          else { assert.ok(s.value >= 0); assert.strictEqual(s.value, init - h); if (w) assert.strictEqual(s.value, 0); }
          s.waitq.forEach(id => assert.strictEqual(s.th[id].st, 'blocked'));
          s.cores.forEach(id => { if (id !== null) assert.strictEqual(s.th[id].st, 'running'); });
        });
        assert.ok(L.sqDone(last(run)), 'every thread finishes when init >= 1: ' + JSON.stringify(cfg));
      }
    }
  }
};
