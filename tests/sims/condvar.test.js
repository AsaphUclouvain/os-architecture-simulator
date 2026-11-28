/* Known answers for condition variables (one producer, two consumers, one-slot buffer), as in OSTEP ch. 30:
   'if' lets a consumer get from an empty buffer, one condition variable + signal can put everyone to sleep,
   'while' + two variables (or broadcast) is correct. */
const ex = (OS, loop, wake, cvs, bad, sp) => OS.logic.cvExplore({ loop, wake, cvs }, bad, sp);
module.exports = {
  id: 'condvar',
  cases: {
    'while + two condition variables + signal: no bad state, even with spurious wakeups': (OS, assert) => {
      assert.strictEqual(ex(OS, 'while', 'signal', 'two', 'error').found, false);
      assert.strictEqual(ex(OS, 'while', 'signal', 'two', 'asleep').found, false);
      assert.strictEqual(ex(OS, 'while', 'signal', 'two', 'error', true).found, false);
    },
    'if instead of while: a consumer can get from an empty buffer (Mesa semantics)': (OS, assert) => {
      assert.ok(ex(OS, 'if', 'signal', 'two', 'error').found);
    },
    'one condition variable + signal: all three threads can end up asleep': (OS, assert) => {
      assert.ok(ex(OS, 'while', 'signal', 'one', 'asleep').found);
    },
    'one condition variable + broadcast: correct': (OS, assert) => {
      assert.strictEqual(ex(OS, 'while', 'broadcast', 'one', 'error').found, false);
      assert.strictEqual(ex(OS, 'while', 'broadcast', 'one', 'asleep').found, false);
    },
    'a signal with nobody waiting is lost (condition variables have no memory)': (OS, assert) => {
      let s = OS.logic.cvInit({ loop: 'while', wake: 'signal', cvs: 'two' });
      // producer runs alone: lock, check, put, signal fill (nobody waits), unlock
      for (let i = 0; i < 5; i++) s = OS.logic.cvStep(s, 'P').state;
      assert.strictEqual(s.count, 1);
      assert.deepStrictEqual(Object.values(s.cvq).map(q => q.length), [0, 0]);
    }
  }
};
