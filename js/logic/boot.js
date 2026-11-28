/* logic/boot.js — the Linux boot sequence as data, with no drawing code.
   OS.logic.bootSequence(firmware, init) -> frames. firmware: 'bios' | 'uefi' ; init: 'systemd' | 'sysv'.
   Each frame: {stage, who, cpu, ring, loaded: [component ids now in RAM], from: storage location read, msg}.
   Facts follow boot(7) and bootup(7) (man7.org). */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};

  LG.BOOT_STAGES = ['firmware', 'bootloader', 'kernel', 'initramfs', 'init', 'services'];

  LG.bootSequence = function (firmware, init) {
    const uefi = firmware === 'uefi', sysd = init !== 'sysv';
    const fr = [];
    const loaded = [];
    const add = (stage, who, cpu, ring, from, msg, load) => {
      if (load) loaded.push(load);
      fr.push({ stage, who, cpu, ring, from, msg, loaded: loaded.slice(), pids: [] });
    };
    const pids = [];
    const step = (stage, who, cpu, ring, from, msg, load, newPids) => {
      if (newPids) newPids.forEach(p => pids.push(p));
      add(stage, who, cpu, ring, from, msg, load);
      fr[fr.length - 1].pids = pids.slice();
    };
    const fwName = uefi ? 'UEFI firmware' : 'BIOS';
    step('firmware', fwName, uefi ? '16-bit real mode at reset; the firmware switches to 64-bit mode' : '16-bit real mode', 'firmware',
      'flash ROM on the motherboard',
      'Power on. RAM is empty, so the CPU starts executing the <b>firmware</b> stored in flash memory on the motherboard. ' +
      'Nothing is loaded from disk yet.', 'fw');
    step('firmware', fwName, uefi ? '64-bit (long) mode' : '16-bit real mode', 'firmware', 'NVRAM settings',
      'The firmware runs a basic <b>self-test</b> (POST), initialises the RAM controller and the devices it needs, and reads ' +
      'its settings from non-volatile memory: which <b>boot device</b> to use.');
    if (uefi) {
      step('bootloader', 'UEFI firmware', '64-bit (long) mode', 'firmware', 'EFI System Partition (FAT): \\EFI\\...\\grubx64.efi',
        'UEFI understands partitions and the FAT file system. It reads its boot entry and loads the boot loader as an ' +
        '<b>EFI application</b> from the EFI System Partition. No 512-byte limit.', 'grub');
    } else {
      step('bootloader', 'BIOS', '16-bit real mode', 'firmware', 'sector 0 of the disk: the MBR (512 bytes)',
        'The BIOS loads the first 512-byte block of the boot device, the <b>MBR</b> (Master Boot Record, which also holds the ' +
        'partition table) and jumps to it. 512 bytes are far too small for a real loader, so this is only the <b>first stage</b>.',
        'mbr');
      step('bootloader', 'GRUB stage 1', '16-bit real mode', 'firmware', 'sectors after the MBR / /boot partition',
        'The first stage loads the <b>second stage</b> of GRUB from a larger area of the disk. GRUB can now read file systems.', 'grub');
    }
    step('bootloader', 'GRUB', uefi ? '64-bit (long) mode' : 'switches to 32-bit protected mode', 'firmware',
      '/boot/grub/grub.cfg', 'GRUB shows its menu (pick a kernel, edit the <b>kernel command line</b>, e.g. <code>root=/dev/sda2 quiet</code>).');
    step('bootloader', 'GRUB', uefi ? '64-bit (long) mode' : '32-bit protected mode', 'firmware', '/boot/vmlinuz-… and /boot/initrd.img-…',
      'GRUB loads <b>two files</b> into RAM: the compressed kernel image (vmlinuz) and the <b>initramfs</b> (a compressed cpio ' +
      'archive). Then it jumps to the kernel\'s entry point and passes it the command line. The boot loader\'s job is over.',
      'kernel');
    fr[fr.length - 1].loaded.push('initrd'); loaded.push('initrd');
    step('kernel', 'kernel', '64-bit (long) mode', 'ring 0 (kernel mode)', 'RAM (already loaded)',
      'The kernel decompresses itself, sets up its own <b>page tables</b> and enables paging, installs the interrupt/trap ' +
      'table, and from now on runs in <b>kernel mode</b> (ring 0). This is the mode system calls will later trap into.');
    step('kernel', 'kernel', '64-bit (long) mode', 'ring 0 (kernel mode)', 'RAM',
      'The kernel initialises its subsystems and <b>drivers</b> (memory allocator, scheduler, timers, PCI, disks). It ' +
      'creates kernel threads, managed by <b>kthreadd (PID 2)</b>, e.g. kswapd, the page-out daemon.', null, ['2 kthreadd']);
    step('initramfs', 'kernel', '64-bit (long) mode', 'ring 0 (kernel mode)', 'initramfs in RAM',
      'The kernel extracts the initramfs into a <b>tmpfs</b> (a file system in RAM) and mounts it as a temporary root. Why? ' +
      'The driver needed to read the real root disk (NVMe, RAID, encryption, LVM…) may itself be a module stored on that disk.');
    step('initramfs', '/init (from initramfs), PID 1', '64-bit (long) mode', 'ring 3 (user mode)', 'initramfs in RAM',
      'The kernel starts the first user-space process, <b>PID 1</b>, running <code>/init</code> from the initramfs. It ' +
      'loads the needed modules, finds the real root file system named on the command line and mounts it.', null, ['1 /init']);
    step('init', sysd ? 'systemd, PID 1' : '/sbin/init (SysV), PID 1', '64-bit (long) mode', 'ring 3 (user mode)',
      'root file system: ' + (sysd ? '/lib/systemd/systemd' : '/sbin/init'),
      'PID 1 switches to the real root (<code>switch_root</code>) and <b>execs</b> the system manager: same PID 1, new ' +
      'program. PID 1 is special: it adopts orphan processes and must never exit.', 'init');
    fr[fr.length - 1].pids = fr[fr.length - 1].pids.map(p => p.startsWith('1 ') ? '1 ' + (sysd ? 'systemd' : 'init') : p);
    pids.splice(0, pids.length, ...fr[fr.length - 1].pids);
    if (sysd) {
      step('services', 'systemd, PID 1', '64-bit (long) mode', 'ring 3 (user mode)', '/etc/systemd, /lib/systemd',
        'systemd starts every unit pulled in by <b>default.target</b>, in parallel where dependencies allow: mounts and swap ' +
        '(local-fs.target, swap.target), then <b>sysinit.target</b>, sockets and timers, then <b>basic.target</b>.',
        null, ['systemd-udevd', 'systemd-journald']);
      step('services', 'systemd, PID 1', '64-bit (long) mode', 'ring 3 (user mode)', '/etc/systemd, /lib/systemd',
        'Then the services of <b>multi-user.target</b> (network, sshd, cron…) and, on a desktop, <b>graphical.target</b> ' +
        '(the display manager). Every service is a process forked by PID 1.', null, ['sshd', 'getty / display manager']);
    } else {
      step('services', 'init, PID 1', '64-bit (long) mode', 'ring 3 (user mode)', '/etc/inittab, /etc/rc.d',
        'SysV init reads <b>/etc/inittab</b> to pick the <b>run level</b> (S = single user, 2–5 = multi-user…) and runs the ' +
        'boot scripts of that run level one after the other.', null, ['rc scripts']);
      step('services', 'init, PID 1', '64-bit (long) mode', 'ring 3 (user mode)', '/etc/inittab',
        'The scripts start the daemons (network, sshd, cron…). init then starts a <b>getty</b> on each terminal.', null, ['sshd', 'getty']);
    }
    step('services', 'login', '64-bit (long) mode', 'ring 3 (user mode)', '/etc/passwd, /etc/shadow',
      'You log in: getty → login → your <b>shell</b> (fork + exec). From here every process you start descends from PID 1.',
      null, ['bash']);
    return fr;
  };
})(typeof window !== 'undefined' ? window : globalThis);
