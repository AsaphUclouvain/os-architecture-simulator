/* linux.js — inodes & links, system calls vs library calls, signals (file descriptors & pipes are in js/views/pipes.js) */
(function () {
  'use strict';
  const { h, clear } = OS;
  const stepper = (el, def, scen, render) => {
    const L = OS.layout(el, def); let k = Object.keys(scen)[0];
    const sel = OS.select(Object.keys(scen), k, () => { k = sel.value; P.load(scen[k].steps); });
    const P = OS.Player(L.controls, { render: f => render(L, scen[k], f) });
    L.controls.append(h('div', { class: 'group' }, OS.field('scenario', sel)));
    P.load(scen[k].steps);
  };
  const code = (lines, cur) => h('div', { class: 'asm', style: { minWidth: '300px' } }, lines.map((l, i) => h('div', { class: i === cur ? 'cur' : '' }, l || ' ')));

  // ================= inodes & links =================
  OS.register({ id: 'inodes',
    source: 'OSTEP ch. 39 "Interlude: Files and Directories" and ch. 40 "File System Implementation"',
    cat: 'linux', icon: '📁', title: 'Filesystem: directories, inodes, hard & symbolic links', desc: 'A directory is a table name → inode number. Create files, hard links and symlinks, delete names, and watch link counts, data blocks and dangling symlinks.', tags: 'inode directory hard link symbolic link ln unlink link count data blocks filesystem ext4 rm',
    theory: '<p>A file\'s metadata (size, owner, permissions, timestamps, pointers to data blocks, <b>link count</b>) lives in its <b>inode</b>. The <b>name</b> is not in the inode: a directory is just a list of (name, inode number) entries.</p><p>A <b>hard link</b> (<code>ln a b</code>) adds a second name for the same inode (link count + 1). <code>rm</code> calls <code>unlink</code>: it removes a name and decrements the count; the data is freed only when the count reaches 0 <i>and</i> no process has the file open.</p><p>A <b>symbolic link</b> (<code>ln -s</code>) is a separate small file containing a path. If the target is removed, the symlink is <b>dangling</b>.</p>',
    mount(el) {
      const S = (dir, ino, line, msg) => ({ dir, ino, line, msg });
      const steps = [
        S({ '.': 2, '..': 1 }, { 2: { t: 'dir', n: 2, b: [9] } }, 0, 'The directory /home/swampi is inode 2. It contains only . and .. .'),
        S({ '.': 2, '..': 1, 'notes.txt': 12 }, { 2: { t: 'dir', n: 2, b: [9] }, 12: { t: 'file', n: 1, b: [40, 41], data: 'OS exam: Dec' } }, 1, '<b>echo … &gt; notes.txt</b>: the kernel allocates inode 12, two data blocks (40, 41), and adds the entry notes.txt → 12. Link count = 1.'),
        S({ '.': 2, '..': 1, 'notes.txt': 12, 'copy.txt': 12 }, { 2: { t: 'dir', n: 2, b: [9] }, 12: { t: 'file', n: 2, b: [40, 41], data: 'OS exam: Dec' } }, 2, '<b>ln notes.txt copy.txt</b> (hard link): a new directory entry pointing to the <i>same</i> inode 12. Link count = 2. Neither name is the "original": both are equal.'),
        S({ '.': 2, '..': 1, 'notes.txt': 12, 'copy.txt': 12, 'short': 13 }, { 2: { t: 'dir', n: 2, b: [9] }, 12: { t: 'file', n: 2, b: [40, 41], data: 'OS exam: Dec' }, 13: { t: 'symlink', n: 1, b: [], data: 'notes.txt' } }, 3, '<b>ln -s notes.txt short</b>: a new inode 13 of type symlink whose content is the path "notes.txt". Opening short makes the kernel follow the path.'),
        S({ '.': 2, '..': 1, 'copy.txt': 12, 'short': 13 }, { 2: { t: 'dir', n: 2, b: [9] }, 12: { t: 'file', n: 1, b: [40, 41], data: 'OS exam: Dec' }, 13: { t: 'symlink', n: 1, b: [], data: 'notes.txt', dangling: true } }, 4, '<b>rm notes.txt</b> = unlink: the entry is removed and the link count drops to 1. The data is still there, reachable through copy.txt. But the symlink short now points to a name that does not exist: <b>dangling</b> (cat short → "No such file or directory").'),
        S({ '.': 2, '..': 1, 'short': 13 }, { 2: { t: 'dir', n: 2, b: [9] }, 13: { t: 'symlink', n: 1, b: [], data: 'notes.txt', dangling: true } }, 5, '<b>rm copy.txt</b>: link count 0 and no process has it open → inode 12 and blocks 40, 41 are marked free in the bitmaps. (The bytes are not erased: that is why deleted files can sometimes be recovered.)')
      ];
      const cmds = ['$ ls -i', '$ echo "OS exam: Dec" > notes.txt', '$ ln notes.txt copy.txt', '$ ln -s notes.txt short', '$ rm notes.txt', '$ rm copy.txt'];
      stepper(el, this, { 'links demo': { steps } }, (L, sc, f) => {
        clear(L.stage);
        const dir = h('div', { class: 'box' }, h('h5', null, 'Directory /home/swampi (data of inode 2)'), OS.table(['name', 'inode'], Object.entries(f.dir)));
        const inodes = h('div', { class: 'row' }, Object.entries(f.ino).map(([n, i]) => h('div', { class: 'box', style: { minWidth: '170px', borderColor: i.dangling ? '#ff5d6c' : i.t === 'symlink' ? '#c77dff' : i.t === 'dir' ? '#4f8cff' : '#38c793' } }, h('h5', null, `inode ${n} · ${i.t}`), h('div', { class: 'mono' }, `links = ${i.n}`), h('div', { class: 'mono' }, `blocks = ${i.b.join(', ') || '—'}`), i.data ? h('div', { class: 'mono' }, `${i.t === 'symlink' ? 'target' : 'content'}: "${i.data}"`) : null, i.dangling ? h('div', { class: 'pill miss' }, 'dangling') : null)));
        const disk = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(16, 30px)', gap: '2px' } });
        const used = new Set([].concat(...Object.values(f.ino).map(i => i.b)));
        for (let b = 32; b < 48; b++) disk.append(h('div', { class: 'mono', style: { height: '26px', fontSize: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '3px', background: used.has(b) ? '#1f6a48' : '#161d2c' } }, b));
        L.stage.append(h('div', { class: 'row' }, code(cmds, f.line), h('div', { class: 'col' }, dir, inodes, h('div', { class: 'box' }, h('h5', null, 'Data blocks 32–47 (green = used)'), disk))));
        OS.msg(L.explain, cmds[f.line], f.msg);
      });
    } });

  // ================= syscalls =================
  OS.register({ id: 'syscall',
    source: 'OSTEP ch. 6 "Mechanism: Limited Direct Execution"; CS:APP §8.1 "Exceptions" (system calls); LINFO1252 Leçon 3',
    cat: 'linux', icon: '📞', title: 'Library call vs system call', desc: 'Follow printf and malloc from your code through libc into the kernel and back: buffering, the syscall instruction, the mode switch, and what strace would show.', tags: 'system call syscall library function libc printf write malloc brk mmap strace user mode kernel mode trap',
    theory: '<p>A <b>library function</b> (printf, malloc, strlen) is ordinary code in libc running in user mode. A <b>system call</b> (write, read, brk, mmap, fork) asks the kernel to do something privileged: the <code>syscall</code> instruction switches to kernel mode and jumps to the kernel\'s entry point; the syscall number goes in rax, the arguments in rdi, rsi, rdx…</p><p>printf formats into a buffer in user space and only calls <code>write</code> when the buffer is full, on a newline (if stdout is a terminal) or on exit. malloc only calls <code>brk</code>/<code>mmap</code> when its heap is exhausted. <code>strace ./prog</code> shows only system calls; <code>ltrace</code> shows library calls.</p>',
    mount(el) {
      const C = ['int main() {', '    char *p = malloc(100);', '    char *q = malloc(50);', '    printf("x=%d ", 42);', '    printf("done\\n");', '    free(p);', '    return 0;', '}'];
      const st = (line, layer, msg, strace, buf) => ({ line, layer, msg, strace, buf });
      const steps = [
        st(1, 'user', 'main calls <b>malloc(100)</b>: a normal function call into libc (user mode).', [], ''),
        st(1, 'libc', 'malloc has no heap yet: it needs memory from the kernel.', [], ''),
        st(1, 'kernel', 'libc executes <code>syscall</code> with rax = 12 (<b>brk</b>). The CPU switches to kernel mode; the kernel extends the heap segment (adds a VMA, no physical page yet) and returns the new break.', ['brk(NULL) = 0x55a4c000', 'brk(0x55a6d000) = 0x55a6d000'], ''),
        st(1, 'libc', 'Back in user mode, malloc carves a 100-byte block (+ header) from the new heap and returns its address.', ['brk(NULL) = 0x55a4c000', 'brk(0x55a6d000) = 0x55a6d000'], ''),
        st(2, 'libc', '<b>malloc(50)</b>: there is still room in the heap → <b>no system call at all</b>. This is why malloc is fast and why it is NOT a system call.', ['brk(NULL) = 0x55a4c000', 'brk(0x55a6d000) = 0x55a6d000'], ''),
        st(3, 'libc', '<b>printf("x=%d ", 42)</b>: libc formats the string into the stdout buffer. No newline, so it stays in the buffer: nothing is on the screen yet!', ['brk(NULL) = 0x55a4c000', 'brk(0x55a6d000) = 0x55a6d000'], 'x=42 '),
        st(4, 'libc', '<b>printf("done\\n")</b>: appended to the buffer. stdout is a terminal, so it is line-buffered: the newline triggers a flush.', ['brk(NULL) = 0x55a4c000', 'brk(0x55a6d000) = 0x55a6d000'], 'x=42 done\n'),
        st(4, 'kernel', 'libc calls <b>write(1, "x=42 done\\n", 10)</b>: rax = 1, rdi = 1, rsi = buffer, rdx = 10, then <code>syscall</code>. The kernel copies the bytes to the terminal driver. Two printf calls = one system call.', ['brk(NULL) = 0x55a4c000', 'brk(0x55a6d000) = 0x55a6d000', 'write(1, "x=42 done\\n", 10) = 10'], ''),
        st(5, 'libc', '<b>free(p)</b>: the block goes back to malloc\'s free list. No system call: the memory stays in the process.', ['brk(NULL) = 0x55a4c000', 'brk(0x55a6d000) = 0x55a6d000', 'write(1, "x=42 done\\n", 10) = 10'], ''),
        st(6, 'kernel', 'return 0 → libc\'s exit flushes buffers and calls <b>exit_group(0)</b>. The kernel frees the whole address space and makes the process a zombie until its parent waits.', ['brk(NULL) = 0x55a4c000', 'brk(0x55a6d000) = 0x55a6d000', 'write(1, "x=42 done\\n", 10) = 10', 'exit_group(0) = ?', '+++ exited with 0 +++'], '')
      ];
      stepper(el, this, { 'malloc & printf': { steps } }, (L, sc, f) => {
        clear(L.stage);
        const layer = (n, t, d) => h('div', { class: 'box', style: { borderColor: f.layer === n ? '#ffc145' : 'var(--line)', background: f.layer === n ? '#2a2616' : '#121a2b', borderWidth: '2px' } }, h('h5', null, t), h('div', { style: { fontSize: '12.5px', color: '#8fa3c9' } }, d));
        L.stage.append(h('div', { class: 'row' }, code(C, f.line), h('div', { class: 'col', style: { minWidth: '300px' } }, layer('user', 'Your program (user mode)', 'main(), your code'), h('div', { style: { textAlign: 'center', color: '#8fa3c9' } }, '↕ function call'), layer('libc', 'libc (user mode)', 'printf, malloc, free: buffers, free lists'), h('div', { style: { textAlign: 'center', color: '#ff9aa5' } }, '↕ syscall instruction: mode switch'), layer('kernel', 'Linux kernel (kernel mode)', 'write, brk, mmap, exit_group')), h('div', { class: 'col', style: { minWidth: '300px' } }, h('div', { class: 'box' }, h('h5', null, 'stdout buffer (in libc, user space)'), h('pre', { class: 'mono', style: { margin: 0, minHeight: '30px' } }, f.buf ? JSON.stringify(f.buf) : '(empty)')), h('div', { class: 'box' }, h('h5', null, '$ strace ./prog'), h('pre', { class: 'mono', style: { margin: 0, color: '#5dff8b', minHeight: '90px' } }, f.strace.join('\n') || ' ')))));
        OS.msg(L.explain, { user: 'User code', libc: 'Library code (user mode)', kernel: 'System call (kernel mode)' }[f.layer], f.msg);
      });
    } });

  // ================= signals =================
  OS.register({ id: 'signals',
    source: 'CS:APP §8.5 "Signals"',
    cat: 'linux', icon: '🚨', title: 'Signals: SIGINT, SIGSEGV, SIGCHLD & handlers', desc: 'Send signals to a process and see the pending/blocked masks, the default action or the installed handler, and how the kernel delivers a signal on return to user mode.', tags: 'signal sigint sigterm sigkill sigsegv sigchld handler sigaction mask pending kill ctrl c',
    theory: '<p>A signal is an asynchronous notification sent by the kernel or another process (<code>kill(pid, sig)</code>). The kernel sets a bit in the process\'s <b>pending</b> set; when the process next returns to user mode and the signal is not <b>blocked</b>, it is delivered: default action (terminate, core dump, ignore, stop) or the handler installed with <code>sigaction</code>.</p><p>Ctrl-C sends SIGINT; an invalid memory access raises SIGSEGV; a child\'s death sends SIGCHLD to the parent. <b>SIGKILL and SIGSTOP cannot be caught or blocked.</b> Handlers should only call async-signal-safe functions (no printf/malloc).</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const SIG = { SIGINT: [2, 'terminate', 'Ctrl-C from the terminal'], SIGTERM: [15, 'terminate', 'polite request to stop (kill default)'], SIGKILL: [9, 'terminate (cannot be caught)', 'kill -9'], SIGSEGV: [11, 'terminate + core dump', 'invalid memory access'], SIGCHLD: [17, 'ignore', 'a child terminated'], SIGUSR1: [10, 'terminate', 'user-defined'] };
      let handlers = { SIGINT: true }, blocked = new Set(), pending = new Set(), state = 'running', log = ['process 4242 started; handler installed for SIGINT'];
      const ctr = h('div', { class: 'group' });
      Object.keys(SIG).forEach(sn => ctr.append(OS.btn('send ' + sn, `${SIG[sn][2]}. Default action: ${SIG[sn][1]}.`, () => send(sn))));
      L.controls.append(ctr, h('div', { class: 'group' }, OS.btn('Toggle handler for SIGTERM', 'Install/remove a handler with sigaction', () => { handlers.SIGTERM = !handlers.SIGTERM; log.push((handlers.SIGTERM ? 'installed' : 'removed') + ' handler for SIGTERM'); draw(); }), OS.btn('Block/unblock SIGINT', 'sigprocmask: blocked signals stay pending', () => { if (blocked.has('SIGINT')) { blocked.delete('SIGINT'); log.push('sigprocmask: SIGINT unblocked'); deliver(); } else { blocked.add('SIGINT'); log.push('sigprocmask: SIGINT blocked'); } draw(); }), OS.btn('Restart process', 'Start again', () => { handlers = { SIGINT: true }; blocked = new Set(); pending = new Set(); state = 'running'; log = ['process 4242 restarted']; draw(); })));
      function send(sn) { if (state !== 'running') { log.push(`kill(4242, ${sn}): No such process (it is ${state})`); return draw(); } pending.add(sn); log.push(`kernel: ${sn} (${SIG[sn][0]}) marked pending`); deliver(); draw(); }
      function deliver() {
        for (const sn of [...pending]) {
          if (blocked.has(sn) && sn !== 'SIGKILL') { log.push(`${sn} is blocked: it stays pending`); continue; }
          pending.delete(sn);
          if (handlers[sn] && sn !== 'SIGKILL') log.push(`on return to user mode: the kernel builds a frame on the user stack and runs handler_${sn.toLowerCase()}(); then sigreturn resumes the program`);
          else { const a = SIG[sn][1]; if (a.startsWith('ignore')) log.push(`${sn}: default action is ignore`); else { state = a.includes('core') ? 'killed (core dumped)' : 'terminated'; log.push(`${sn}: default action: ${a}. Shell prints: ${sn === 'SIGSEGV' ? 'Segmentation fault (core dumped)' : sn === 'SIGKILL' ? 'Killed' : sn === 'SIGINT' ? '^C' : 'Terminated'}; exit status ${128 + SIG[sn][0]}`); break; } }
        }
      }
      function draw() {
        clear(L.stage);
        L.stage.append(h('div', { class: 'row' }, h('div', { class: 'box', style: { minWidth: '260px', borderColor: state === 'running' ? '#38c793' : '#ff5d6c' } }, h('h5', null, 'process 4242'), h('div', { class: 'pill ' + (state === 'running' ? 'hit' : 'miss') }, state), h('div', { style: { marginTop: '8px' } }, OS.table(['signal', 'nr', 'disposition', 'blocked', 'pending'], Object.keys(SIG).map(sn => [sn, SIG[sn][0], handlers[sn] && sn !== 'SIGKILL' ? 'handler' : 'default: ' + SIG[sn][1], blocked.has(sn) ? 'yes' : '', pending.has(sn) ? 'yes' : ''])))), h('div', { class: 'box', style: { flex: 1 } }, h('h5', null, 'What happened (newest first)'), h('div', { class: 'log' }, log.slice().reverse().map(l => h('div', null, l))))));
        OS.msg(L.explain, 'Signals', log[log.length - 1] + '<br><br>Try: block SIGINT, send SIGINT twice (pending is one bit: the second is merged), then unblock it.');
      }
      draw();
    } });
})();
