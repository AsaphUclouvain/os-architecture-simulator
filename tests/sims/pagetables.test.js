/* Known answers for multi-level page tables, worked out by hand from the bit layouts
   (x86: 10 + 10 + 12 bits; x86-64: 9 + 9 + 9 + 9 + 12 bits). */
module.exports = {
  id: 'pagetables',
  cases: {
    'x86 32-bit: 0x08048A3C -> directory 32, table 72, offset 0xA3C': (OS, assert) => {
      const r = OS.logic.splitVA(OS.logic.PT_SCHEMES.x86_32, 0x08048A3C);
      assert.deepStrictEqual(r.idx, [32, 72]);
      assert.strictEqual(r.off, 0xA3C);
      assert.strictEqual(r.vpn, 0x08048);
    },
    'x86-64: 0x7FFFFFFFE5A0 -> indexes 255, 511, 511, 510, offset 0x5A0': (OS, assert) => {
      const r = OS.logic.splitVA(OS.logic.PT_SCHEMES.x86_64, 0x7FFFFFFFE5A0n);
      assert.deepStrictEqual(r.idx, [255, 511, 511, 510]);
      assert.strictEqual(r.off, 0x5A0);
    },
    'flat table: 4 MiB on 32-bit x86, 512 GiB on x86-64': (OS, assert) => {
      assert.strictEqual(OS.logic.flatTableBytes(OS.logic.PT_SCHEMES.x86_32), 4 * 1024 * 1024);
      assert.strictEqual(OS.logic.flatTableBytes(OS.logic.PT_SCHEMES.x86_64), 512 * 1024 ** 3);
    },
    'multi-level for code at 0x08048-0x0804C and stack at 0xBFFFE-F: 1 directory + 2 tables = 12 KiB': (OS, assert) => {
      const r = OS.logic.multiLevelBytes(OS.logic.PT_SCHEMES.x86_32, [0x08048, 0x08049, 0x0804C, 0xBFFFE, 0xBFFFF]);
      assert.deepStrictEqual(r.tables, [1, 2]);
      assert.strictEqual(r.bytes, 3 * 4096);
    },
    'walk: mapped page -> 2 table reads + 1 data read; unmapped region stops at level 1': (OS, assert) => {
      const sc = OS.logic.PT_SCHEMES.x86_32, mapped = new Map([[0x08048, 0x120]]);
      const ok = OS.logic.pageWalk(sc, 0x08048A3Cn, mapped);
      assert.strictEqual(ok.pa, 0x120A3C);
      assert.strictEqual(ok.memAccesses, 3);
      const bad = OS.logic.pageWalk(sc, 0x40000000n, mapped);
      assert.strictEqual(bad.present, false);
      assert.strictEqual(bad.steps.length, 1);
    }
  }
};
