/* Known answers for the boot sequence, checked against boot(7) and bootup(7): the order of the stages, what each
   firmware loads, when the CPU enters kernel mode, and which program is PID 1. */
const seq = (OS, fw, init) => OS.logic.bootSequence(fw, init);
module.exports = {
  id: 'boot',
  cases: {
    'stages always go firmware -> boot loader -> kernel -> initramfs -> init -> services, never backwards': (OS, assert) => {
      for (const fw of ['bios', 'uefi']) {
        for (const init of ['systemd', 'sysv']) {
          const order = seq(OS, fw, init).map(f => OS.logic.BOOT_STAGES.indexOf(f.stage));
          assert.ok(order.every((v, i) => v >= 0 && (i === 0 || v >= order[i - 1])), fw + '/' + init);
          assert.deepStrictEqual([...new Set(order)], [0, 1, 2, 3, 4, 5]);
        }
      }
    },
    'BIOS loads the 512-byte MBR first; UEFI never does (it reads the EFI System Partition)': (OS, assert) => {
      const b = seq(OS, 'bios', 'systemd'), u = seq(OS, 'uefi', 'systemd');
      assert.ok(b.some(f => f.loaded.includes('mbr') && /512/.test(f.from)));
      assert.ok(!u.some(f => f.loaded.includes('mbr')));
      assert.ok(u.some(f => /EFI System Partition/.test(f.from)));
    },
    'GRUB loads both the kernel and the initramfs before the kernel runs': (OS, assert) => {
      const fr = seq(OS, 'uefi', 'systemd');
      const k = fr.findIndex(f => f.stage === 'kernel');
      assert.ok(fr[k - 1].loaded.includes('kernel') && fr[k - 1].loaded.includes('initrd'));
      assert.ok(fr[k].ring.startsWith('ring 0'));
      assert.ok(fr.slice(0, k).every(f => !f.ring.startsWith('ring')));
    },
    'PID 1 is /init from the initramfs, then the same PID execs systemd (or init); PID 2 is kthreadd': (OS, assert) => {
      const fr = seq(OS, 'uefi', 'systemd');
      const first = fr.find(f => f.pids.some(p => p.startsWith('1 ')));
      assert.strictEqual(first.stage, 'initramfs');
      assert.ok(first.pids.includes('1 /init'));
      const end = fr[fr.length - 1].pids;
      assert.ok(end.includes('1 systemd') && end.includes('2 kthreadd') && end.includes('bash'));
      const sv = seq(OS, 'bios', 'sysv');
      assert.ok(sv[sv.length - 1].pids.includes('1 init'));
      assert.ok(!sv.some(f => /systemd/.test(f.pids.join(' '))));
    }
  }
};
