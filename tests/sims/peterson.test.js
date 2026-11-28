/* Known answers for Peterson's algorithm. The exhaustive search must agree with the textbook results:
   correct under sequential consistency, broken on x86 TSO without a fence, fixed by mfence, and broken under SC
   when turn is written before flag. */
const explore = (OS, model, fence, order) => OS.logic.petersonExplore({ model, fence, order });
module.exports = {
  id: 'peterson',
  cases: {
    'sequential consistency, flag then turn: no interleaving breaks mutual exclusion': (OS, assert) => {
      assert.strictEqual(explore(OS, 'sc', false, 'flag-first').violation, false);
    },
    'x86 store buffers, no fence: both threads can enter': (OS, assert) => {
      assert.ok(explore(OS, 'tso', false, 'flag-first').violation);
    },
    'x86 store buffers + mfence: safe again': (OS, assert) => {
      assert.strictEqual(explore(OS, 'tso', true, 'flag-first').violation, false);
    },
    'turn written before flag: broken even under SC': (OS, assert) => {
      assert.ok(explore(OS, 'sc', false, 'turn-first').violation);
    },
    'hand trace on TSO: A stores, B stores, both load 0 from memory -> both in the critical section': (OS, assert) => {
      let s = OS.logic.petersonInit({ model: 'tso', fence: false, order: 'flag-first' });
      ['A', 'A', 'B', 'B', 'A', 'A', 'B', 'B'].forEach(a => { s = OS.logic.petersonStep(s, a).state; });
      assert.ok(OS.logic.petersonBoth(s));
      assert.deepStrictEqual([s.mem.flagA, s.mem.flagB], [0, 0]); // both flags still in the store buffers
    }
  }
};
