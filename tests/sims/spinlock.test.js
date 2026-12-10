/* Known answers for the spinlock model. The two-core trace was worked out by hand from the rules in
   js/logic/spinlock.js; the comparisons are the claims of lecture 8 slides 44–55. */
const run = (OS, o) => OS.logic.spinlockRun(o);
module.exports = {
  id: 'spinlock',
  cases: {
    'hand trace, 2 cores, TAS, 1 access: bus order xchg ok, xchg fail, data, unlock, xchg ok, data; 7 cycles': (OS, assert) => {
      const r = run(OS, { alg: 'tas', n: 2, cs: 1, rounds: 1 });
      assert.deepStrictEqual(r.frames.slice(1).map(f => f.kind), ['xchg', 'xchg', 'data', 'unlock', 'xchg', 'data', '']);
      assert.deepStrictEqual(r.frames.slice(1).map(f => f.grant), [0, 1, 0, 0, 1, 1, -1]);
      assert.strictEqual(r.stats.cycles, 7);
      // after cycle 2 core 1 owns the line (M) although core 0 holds the lock
      assert.deepStrictEqual(r.frames[2].line, ['I', 'M']);
      assert.strictEqual(r.frames[2].holder, 0);
      // core 1 unlocks from its own cache in the last cycle (line still M)
      assert.strictEqual(r.stats.bus.unlock, 1);
    },
    'mutual exclusion and coherence invariants hold in every frame of every algorithm': (OS, assert) => {
      for (const alg of OS.logic.SPIN_ALGOS) for (const n of [2, 4, 6]) for (const by of [false, true]) {
        const r = run(OS, { alg, n, cs: 3, rounds: 2, bystander: by });
        r.frames.forEach(f => {
          const inCs = f.st.filter(s => s === 'cs' || s === 'unlock').length;
          assert.ok(inCs <= 1, `${alg} n=${n}: two threads in the critical section at cycle ${f.cycle}`);
          if (inCs) assert.strictEqual(f.lock, 1);
          const m = f.line.filter(s => s === 'M').length, sh = f.line.filter(s => s === 'S').length;
          assert.ok(m <= 1 && !(m && sh), `${alg}: M must be the only valid copy (cycle ${f.cycle})`);
        });
        assert.ok(r.frames[r.frames.length - 1].st.every(s => s === 'done'), `${alg} n=${n} did not finish`);
        assert.strictEqual(r.stats.csCycles.length, n * 2);
      }
    },
    'TTAS sends far fewer failed xchg over the bus than TAS and shortens the critical section (slide 52)': (OS, assert) => {
      const tas = run(OS, { alg: 'tas', n: 4, cs: 3, rounds: 2 }).stats, ttas = run(OS, { alg: 'ttas', n: 4, cs: 3, rounds: 2 }).stats;
      assert.ok(ttas.bus.xchg_fail * 3 < tas.bus.xchg_fail);
      assert.ok(ttas.avgCs < tas.avgCs);
      assert.ok(ttas.cycles < tas.cycles);
      assert.strictEqual(tas.localRead, 0); // TAS never spins on a read
    },
    'TAS gets worse as threads are added (slide 44)': (OS, assert) => {
      const a = run(OS, { alg: 'tas', n: 2, cs: 3, rounds: 2 }).stats, b = run(OS, { alg: 'tas', n: 6, cs: 3, rounds: 2 }).stats;
      assert.ok(b.avgCs > a.avgCs);
    },
    'a bystander gets a larger share of the bus with TTAS than with TAS': (OS, assert) => {
      const t = run(OS, { alg: 'tas', n: 4, cs: 3, rounds: 2, bystander: true }).stats, u = run(OS, { alg: 'ttas', n: 4, cs: 3, rounds: 2, bystander: true }).stats;
      assert.ok(u.bystander / u.cycles > t.bystander / t.cycles);
    },
    'the same seed gives the same backoff run (deterministic, so the tests mean something)': (OS, assert) => {
      const a = run(OS, { alg: 'backoff', n: 6, seed: 3 }), b = run(OS, { alg: 'backoff', n: 6, seed: 3 });
      assert.deepStrictEqual(a.stats, b.stats);
    }
  }
};
