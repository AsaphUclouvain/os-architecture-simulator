/* Known answers for the heap allocator (8-byte header, 8-byte alignment, initial heap 128 B, sbrk by 64 B).
   Block size = ceil((request + 8) / 8) * 8. Worked out by hand. */
const last = fr => fr[fr.length - 1];
const layout = f => f.heap.map(b => (b.free ? 'free' : b.name) + ':' + b.start + '+' + b.size).join(' ');
module.exports = {
  id: 'malloc',
  cases: {
    'block sizes: 20 -> 32, 1 -> 16, 8 -> 16, 9 -> 24': (OS, assert) => {
      assert.deepStrictEqual([20, 1, 8, 9].map(OS.logic.blockSize), [32, 16, 16, 24]);
    },
    'split and return address: a=malloc(20) -> block 0+32, a = heap+8': (OS, assert) => {
      const f = last(OS.logic.mallocRun('a=malloc(20)', 'first'));
      assert.strictEqual(layout(f), 'a:0+32 free:32+96');
      assert.strictEqual(f.vars.a, 8);
    },
    'first, best and worst fit choose different holes (holes 40 at 0, 24 at 64)': (OS, assert) => {
      // a 40, b 24, c 24, d 16 ... free a and c -> holes of 40 (at 0) and 24 (at 64); then ask for 16 (block 24)
      const script = 'a=malloc(32)\nb=malloc(16)\nc=malloc(16)\nd=malloc(8)\nfree(a)\nfree(c)\ne=malloc(16)';
      const at = pol => last(OS.logic.mallocRun(script, pol)).heap.find(b => b.name === 'e').start;
      assert.strictEqual(at('first'), 0);
      assert.strictEqual(at('best'), 64);
      assert.strictEqual(at('worst'), 0);
    },
    'worst fit takes the largest hole (the 24 B tail after d)': (OS, assert) => {
      // heap 128: a 40 [0], b 24 [40], c 24 [64], d 16 [88], tail free 24 [104]. free(a) -> holes 40 and 24
      const f = last(OS.logic.mallocRun('a=malloc(32)\nb=malloc(16)\nc=malloc(16)\nd=malloc(8)\nfree(a)\ne=malloc(8)', 'worst'));
      assert.strictEqual(f.heap.find(b => b.name === 'e').start, 0);
      const g = last(OS.logic.mallocRun('a=malloc(32)\nb=malloc(16)\nc=malloc(16)\nd=malloc(8)\nfree(a)\ne=malloc(8)', 'best'));
      assert.strictEqual(g.heap.find(b => b.name === 'e').start, 104);
    },
    'coalescing: free(b) between two free blocks merges all three into one 128 B block': (OS, assert) => {
      const f = last(OS.logic.mallocRun('a=malloc(20)\nb=malloc(20)\nc=malloc(20)\nfree(a)\nfree(c)\nfree(b)', 'first'));
      assert.strictEqual(layout(f), 'free:0+128');
    },
    'sbrk grows the heap by 64-byte steps when nothing fits': (OS, assert) => {
      const f = last(OS.logic.mallocRun('a=malloc(100)\nb=malloc(40)', 'first'));
      // a = 112 B, tail free 16 B; b needs 48 -> extend by 32 -> rounded to 64 -> brk 192
      assert.strictEqual(f.brk, 192);
      assert.strictEqual(f.sbrks, 1);
      assert.strictEqual(layout(f), 'a:0+112 b:112+48 free:160+32');
    },
    'malloc returns NULL past the heap limit, double free is reported': (OS, assert) => {
      const fr = OS.logic.mallocRun('a=malloc(400)\nb=malloc(8)\nfree(b)\nfree(b)', 'first');
      assert.strictEqual(last(fr).vars.a, null);
      assert.ok(fr.some(f => f.hl && f.hl.fail && /double free/.test(f.msg)));
    },
    'next fit continues after the last allocation': (OS, assert) => {
      // a 24 [0], b 24 [24], c 24 [48]; free(a) -> hole at 0; next fit for d starts after c and takes the tail at 72
      const f = last(OS.logic.mallocRun('a=malloc(16)\nb=malloc(16)\nc=malloc(16)\nfree(a)\nd=malloc(16)', 'next'));
      assert.strictEqual(f.heap.find(b => b.name === 'd').start, 72);
      const g = last(OS.logic.mallocRun('a=malloc(16)\nb=malloc(16)\nc=malloc(16)\nfree(a)\nd=malloc(16)', 'first'));
      assert.strictEqual(g.heap.find(b => b.name === 'd').start, 0);
    }
  }
};
