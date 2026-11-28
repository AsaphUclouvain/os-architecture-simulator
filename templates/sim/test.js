/* Known answers for the "__TITLE__" sim. Each expected value is worked out by hand (or taken from the
   textbook example named in the case), never copied from the program's own output. Run: node tests/run.js */
module.exports = {
  id: '__ID__',
  cases: {
    // TODO: replace with one or two real hand-checked cases.
    '1 + 2 + 3 + 4 + 5 = 15': (OS, assert) => {
      const fr = OS.logic.__ID__Run(5);
      assert.strictEqual(fr[fr.length - 1].total, 15);
    }
  }
};
