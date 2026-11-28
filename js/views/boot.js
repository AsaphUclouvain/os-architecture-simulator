/* views/boot.js — drawing for the boot sequence sim. The sequence itself is data in js/logic/boot.js
   (OS.logic.bootSequence), tested in tests/sims/boot.test.js. */
(function () {
  'use strict';
  const { h, clear } = OS;
  const LG = OS.logic;
  const STAGE = { firmware: ['Firmware', '#7a4f12'], bootloader: ['Boot loader', '#22365e'], kernel: ['Kernel', '#5a1f2a'],
    initramfs: ['initramfs', '#3a2a5e'], init: ['init (PID 1)', '#1f4f3f'], services: ['Services & login', '#1f4f3f'] };
  const COMP = { fw: 'firmware code', mbr: 'MBR (512 B)', grub: 'GRUB', kernel: 'kernel image', initrd: 'initramfs', init: 'systemd / init' };

  // ---- drawing -------------------------------------------------------------------------------------------
  function diagram(f, firmware) {
    const W = 920, H = 250, D = OS.Diagram(W, H, { minWidth: 680 });
    const stages = LG.BOOT_STAGES, sw = 140, gap = 12;
    stages.forEach((st, i) => {
      const [label, col] = STAGE[st], x = 10 + i * (sw + gap), on = st === f.stage, past = stages.indexOf(f.stage) > i;
      D.node({ id: 's_' + st, x, y: 34, w: sw, h: 50, label, fill: col, cls: on ? 'lit' : past ? '' : 'dim',
        help: { firmware: 'Code in flash memory on the motherboard (BIOS or UEFI): the first thing the CPU runs.',
          bootloader: 'GRUB: finds and loads the kernel and the initramfs.',
          kernel: 'The Linux kernel sets up memory, interrupts and drivers, in kernel mode.',
          initramfs: 'A small temporary root file system in RAM, used to reach the real root disk.',
          init: 'The first user process, PID 1: systemd on most distributions.',
          services: 'Daemons, the login prompt and your shell.' }[st] });
      if (i) D.wire({ id: 'a' + i, a: 's_' + stages[i - 1], b: 's_' + st, pts: [[x - gap, 59], [x, 59]], color: past || on ? '#ffd166' : '#3a4a6e' });
    });
    D.text(10, 22, `Boot stages (${firmware === 'uefi' ? 'UEFI' : 'legacy BIOS'})`, { fill: '#c9d4ee', 'font-weight': 600 });
    // storage -> RAM
    D.node({ id: 'disk', x: 10, y: 120, w: 260, h: 110, label: 'where this step reads from', sub: f.from, subMono: true, fill: '#141c2e',
      help: 'The flash chip, the disk, or RAM: what this step reads.' });
    D.node({ id: 'ram', x: 330, y: 120, w: 280, h: 110, label: '', fill: '#141c2e',
      help: 'Every stage loads the next one into RAM before jumping to it.' });
    D.label(470, 142, 'RAM: loaded so far', { 'text-anchor': 'middle', 'font-weight': 600, 'font-size': 12 });
    f.loaded.forEach((c, i) => D.label(345 + (i % 2) * 135, 166 + Math.floor(i / 2) * 18, '■ ' + COMP[c], { class: 'mono', 'font-size': 11, fill: '#e6ebf5' }));
    D.wire({ id: 'load', a: 'disk', b: 'ram', pts: [[270, 175], [330, 175]], color: '#7fb0ff', label: 'load' });
    D.node({ id: 'cpu', x: 670, y: 120, w: 240, h: 110, label: '', fill: f.ring.startsWith('ring 0') ? '#5a1f2a' : f.ring.startsWith('ring 3') ? '#1f4f3f' : '#3a2a12',
      help: 'Which code runs and in which privilege mode.' });
    D.label(790, 146, 'CPU', { 'text-anchor': 'middle', 'font-weight': 600, 'font-size': 13 });
    D.label(790, 170, f.ring, { 'text-anchor': 'middle', 'font-size': 11, fill: '#ffd166' });
    D.label(790, 192, f.who, { 'text-anchor': 'middle', 'font-size': 11, fill: '#e6ebf5' });
    D.label(790, 211, f.cpu.length > 36 ? f.cpu.slice(0, 35) + '…' : f.cpu, { 'text-anchor': 'middle', 'font-size': 10, fill: '#93a0bd' });
    D.wire({ id: 'run', a: 'ram', b: 'cpu', pts: [[610, 175], [670, 175]], color: '#ffd166', label: 'runs' });
    return D.svg;
  }

  function procTree(f) {
    return h('div', { class: 'box', style: { flex: '1 1 260px' } }, h('h5', null, 'Processes so far'),
      f.pids.length ? h('pre', { class: 'codepane' }, f.pids.map(p => h('div', null, /^\d/.test(p) ? 'PID ' + p : '  └─ ' + p)))
        : h('p', { class: 'mut' }, 'No processes yet: the kernel is not running.'));
  }

  // ---- registration ----------------------------------------------------------------------------------------
  OS.register({
    id: 'boot', cat: 'linux', after: '^', icon: '🔌', title: 'Booting Linux: firmware → GRUB → kernel → systemd',
    desc: 'From power-on to your shell: what the firmware (BIOS or UEFI) does, how GRUB loads the kernel and the ' +
      'initramfs, when the CPU enters kernel mode, and how PID 1 starts everything else.',
    tags: 'boot bios uefi mbr esp grub bootloader kernel initramfs initrd pid 1 systemd init sysv runlevel target kthreadd',
    source: 'Linux manual pages boot(7) and bootup(7) (man7.org); OSTEP ch. 6 "Mechanism: Limited Direct Execution" (trap table set up at boot)',
    theory: '<p>At power-on RAM is empty, so the CPU starts in the <b>firmware</b> (BIOS or UEFI) stored in flash memory. ' +
      'It tests and initialises the hardware, then loads a <b>boot loader</b>: a legacy BIOS loads the 512-byte MBR from ' +
      'sector 0, which loads the rest of GRUB; UEFI reads the EFI System Partition directly.</p><p><b>GRUB</b> loads the ' +
      'kernel image and the <b>initramfs</b> into RAM and jumps to the kernel with its command line. The kernel sets up ' +
      'paging, the interrupt and trap table and its drivers, in <b>kernel mode</b>. It mounts the initramfs, a temporary ' +
      'root in RAM that holds the drivers needed to reach the real root disk, and starts the first user process, ' +
      '<b>PID 1</b>.</p><p>PID 1 mounts the real root and execs the system manager: <b>systemd</b> on most distributions ' +
      '(units and targets, started in parallel), or SysV init (run levels and shell scripts). Every later process, your ' +
      'shell included, descends from PID 1; kernel threads descend from kthreadd (PID 2).</p>',
    mount(el) {
      const L = OS.layout(el, this);
      let fw = 'uefi', init = 'systemd';
      const fSel = OS.select([['uefi', 'UEFI (modern PCs)'], ['bios', 'legacy BIOS + MBR']], fw, () => { fw = fSel.value; gen(); });
      const iSel = OS.select([['systemd', 'systemd'], ['sysv', 'SysV init']], init, () => { init = iSel.value; gen(); });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' },
        OS.field('firmware', fSel, 'Which firmware starts the machine: UEFI or the older BIOS'),
        OS.field('init system', iSel, 'Which program PID 1 runs: systemd (most distributions) or the older SysV init')));
      let frames = [];
      function gen() { frames = LG.bootSequence(fw, init); P.load(frames); }
      function rf(f) {
        clear(L.stage);
        L.stage.append(h('div', { class: 'dscroll' }, diagram(f, fw)),
          h('div', { class: 'row', style: { marginTop: '8px', alignItems: 'flex-start' } }, procTree(f),
            h('div', { class: 'box', style: { flex: '1 1 260px' } }, h('h5', null, 'Now'),
              h('div', null, h('b', null, 'running: '), f.who), h('div', null, h('b', null, 'CPU mode: '), f.cpu),
              h('div', null, h('b', null, 'privilege: '), f.ring))));
        OS.msg(L.explain, STAGE[f.stage][0], f.msg);
      }
      gen();
    }
  });
})();
