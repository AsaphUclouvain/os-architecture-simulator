/* Known answers for page replacement. The reference string 7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1 with 3 frames is
   the standard textbook example (FIFO 15, LRU 12, OPT 9 faults); 1 2 3 4 1 2 5 1 2 3 4 5 is Belady's anomaly. */
const REFS = [7, 0, 1, 2, 0, 3, 0, 4, 2, 3, 0, 3, 2, 1, 2, 0, 1, 7, 0, 1];
const BELADY = [1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5];
module.exports = {
  id: 'pagerepl',
  cases: {
    'textbook string, 3 frames: FIFO 15, LRU 12, OPT 9 faults': (OS, assert) => {
      const n = a => OS.logic.countFaults(OS.logic.pageReplace(a, REFS, 3));
      assert.deepStrictEqual([n('FIFO'), n('LRU'), n('OPT')], [15, 12, 9]);
    },
    'Belady: FIFO has 9 faults with 3 frames and 10 with 4': (OS, assert) => {
      const n = k => OS.logic.countFaults(OS.logic.pageReplace('FIFO', BELADY, k));
      assert.deepStrictEqual([n(3), n(4)], [9, 10]);
    },
    'LRU has no anomaly on the same string (10 then 8)': (OS, assert) => {
      const n = k => OS.logic.countFaults(OS.logic.pageReplace('LRU', BELADY, k));
      assert.deepStrictEqual([n(3), n(4)], [10, 8]);
    },
    'Clock: second chance spares a referenced page (1 2 3 1 4 -> evicts 2... then 1 2 3 4 1)': (OS, assert) => {
      // frames [1,2,3], all bits 1. Ref 4: hand clears 1,2,3, wraps, evicts 1. Frames [4,2,3].
      const st = OS.logic.pageReplace('Clock', [1, 2, 3, 4], 3);
      assert.strictEqual(st[3].victim, 1);
      assert.deepStrictEqual(st[3].fr, [4, 2, 3]);
      // then ref 2 (hit, bit 1) and 5: hand at frame 1 (page 2, bit 1 -> cleared), frame 2 (page 3, bit 0) -> evict 3
      const st2 = OS.logic.pageReplace('Clock', [1, 2, 3, 4, 2, 5], 3);
      assert.strictEqual(st2[5].victim, 3);
    },
    'OPT evicts the page used farthest in the future': (OS, assert) => {
      const st = OS.logic.pageReplace('OPT', REFS, 3);
      assert.strictEqual(st[3].victim, 7); // at ref 2: 7 is next used at index 17, the farthest
    }
  }
};
