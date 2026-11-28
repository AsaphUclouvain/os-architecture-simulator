/* Known answers for disk scheduling: the classic queue 98 183 37 122 14 124 65 67, head at 53, cylinders 0-199
   (Silberschatz ch. 11: FCFS 640, SSTF 236). SCAN and C-SCAN totals worked out by hand. */
const Q = [98, 183, 37, 122, 14, 124, 65, 67];
module.exports = {
  id: 'disk',
  cases: {
    'FCFS: 640 cylinders': (OS, assert) => {
      assert.strictEqual(OS.logic.diskSchedule('FCFS', Q, 53, 'up', 199).total, 640);
    },
    'SSTF: order 65 67 37 14 98 122 124 183, 236 cylinders': (OS, assert) => {
      const r = OS.logic.diskSchedule('SSTF', Q, 53, 'up', 199);
      assert.deepStrictEqual(r.order, [65, 67, 37, 14, 98, 122, 124, 183]);
      assert.strictEqual(r.total, 236);
    },
    'SCAN towards 0: 53 + 183 = 236; towards 199: 146 + 185 = 331': (OS, assert) => {
      assert.strictEqual(OS.logic.diskSchedule('SCAN', Q, 53, 'down', 199).total, 236);
      assert.strictEqual(OS.logic.diskSchedule('SCAN', Q, 53, 'up', 199).total, 331);
    },
    'C-SCAN up: 146 to the end, 199 back, 37 more = 382 (183 while serving)': (OS, assert) => {
      const r = OS.logic.diskSchedule('CSCAN', Q, 53, 'up', 199);
      assert.strictEqual(r.total, 382);
      assert.strictEqual(r.seekNoReturn, 183);
      assert.deepStrictEqual(r.order, [65, 67, 98, 122, 124, 183, 14, 37]);
    },
    'parser keeps cylinders 0-199 and reports the rest': (OS, assert) => {
      const p = OS.logic.parseCyls('10 250 x 0 199', 199);
      assert.deepStrictEqual(p.vals, [10, 0, 199]);
      assert.strictEqual(p.bad.length, 2);
    }
  }
};
