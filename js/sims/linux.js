/* linux.js — file descriptors & pipes, inodes & links, system calls vs library calls, signals */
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

  // ================= File descriptors & pipes =================
  OS.register({ id: 'pipes', cat: 'linux', icon: '🚰', title: 'File descriptors, dup2 & pipes', desc: 'How the shell runs ls | wc -l: each process\'s file descriptor table, the kernel\'s open file table, pipe(), fork(), dup2() and close(), step by step.', tags: 'file descriptor fd table open file pipe dup2 redirection stdin stdout stderr shell',
    theory: '<p>Each process has a <b>file descriptor table</b>: small integers pointing to entries of the kernel\'s <b>open file table</b> (which holds the offset and mode) that point to inodes. 0 = stdin, 1 = stdout, 2 = stderr. fork copies the table: parent and child share the same open files.</p><p><code>pipe(fd)</code> creates a kernel buffer with a read end fd[0] and a write end fd[1]. <code>dup2(old, new)</code> makes <i>new</i> point where <i>old</i> points: that is how <code>&gt;</code> and <code>|</code> are implemented. <b>Close the unused ends</b>: a reader only gets EOF when <i>every</i> write end is closed.</p>',
    mount(el) {
      const C = ['int fd[2];', 'pipe(fd);                    // fd[0]=3 read, fd[1]=4 write', 'if (fork() == 0) {           // child 1: ls', '    dup2(fd[1], 1);          // stdout -> pipe', '    close(fd[0]); close(fd[1]);', '    execlp("ls", "ls", NULL);', '}', 'if (fork() == 0) {           // child 2: wc -l', '    dup2(fd[0], 0);          // stdin <- pipe', '    close(fd[0]); close(fd[1]);', '    execlp("wc", "wc", "-l", NULL);', '}', 'close(fd[0]); close(fd[1]);  // parent', 'wait(NULL); wait(NULL);'];
      const T = 'terminal', base = { 0: T, 1: T, 2: T };
      const st = (line, msg, procs, pipe) => ({ line, msg, procs, pipe });
      const sh = (x) => Object.assign({}, base, x || {});
      const steps = [
        st(0, 'The shell (PID 100) has the 3 standard descriptors, all pointing to the terminal.', { 'shell 100': sh() }, null),
        st(1, '<b>pipe(fd)</b>: the kernel creates a pipe buffer (64 KiB on Linux) and returns the two lowest free descriptors: 3 = read end, 4 = write end.', { 'shell 100': sh({ 3: 'pipe:read', 4: 'pipe:write' }) }, { data: '', writers: 1, readers: 1 }),
        st(2, '<b>fork</b>: child 101 gets a copy of the descriptor table. Both point to the same pipe (reference counts: 2 writers, 2 readers).', { 'shell 100': sh({ 3: 'pipe:read', 4: 'pipe:write' }), 'child 101': sh({ 3: 'pipe:read', 4: 'pipe:write' }) }, { data: '', writers: 2, readers: 2 }),
        st(3, '<b>dup2(4, 1)</b> in child 101: descriptor 1 now points to the pipe write end. Anything ls prints with printf/write(1, …) goes into the pipe.', { 'shell 100': sh({ 3: 'pipe:read', 4: 'pipe:write' }), 'child 101': sh({ 1: 'pipe:write', 3: 'pipe:read', 4: 'pipe:write' }) }, { data: '', writers: 3, readers: 2 }),
        st(4, 'Child 101 closes 3 and 4: it only keeps the write end on fd 1.', { 'shell 100': sh({ 3: 'pipe:read', 4: 'pipe:write' }), 'child 101': sh({ 1: 'pipe:write' }) }, { data: '', writers: 2, readers: 1 }),
        st(5, '<b>exec ls</b>: the program is replaced, the descriptor table is kept. ls writes "a.c\\nb.c\\nMakefile\\n" to fd 1 → into the pipe.', { 'shell 100': sh({ 3: 'pipe:read', 4: 'pipe:write' }), 'ls 101': sh({ 1: 'pipe:write' }) }, { data: 'a.c\nb.c\nMakefile\n', writers: 2, readers: 1 }),
        st(7, 'Second <b>fork</b>: child 102 copies the shell\'s table (with 3 and 4).', { 'shell 100': sh({ 3: 'pipe:read', 4: 'pipe:write' }), 'ls 101': sh({ 1: 'pipe:write' }), 'child 102': sh({ 3: 'pipe:read', 4: 'pipe:write' }) }, { data: 'a.c\nb.c\nMakefile\n', writers: 3, readers: 2 }),
        st(8, '<b>dup2(3, 0)</b>: stdin of 102 is now the pipe read end.', { 'shell 100': sh({ 3: 'pipe:read', 4: 'pipe:write' }), 'ls 101': sh({ 1: 'pipe:write' }), 'child 102': sh({ 0: 'pipe:read', 3: 'pipe:read', 4: 'pipe:write' }) }, { data: 'a.c\nb.c\nMakefile\n', writers: 3, readers: 3 }),
        st(9, 'Child 102 closes 3 and 4. <b>Important</b>: if it kept fd 4 (a write end), wc would never see EOF, because it would be waiting for itself!', { 'shell 100': sh({ 3: 'pipe:read', 4: 'pipe:write' }), 'ls 101': sh({ 1: 'pipe:write' }), 'child 102': sh({ 0: 'pipe:read' }) }, { data: 'a.c\nb.c\nMakefile\n', writers: 2, readers: 2 }),
        st(10, '<b>exec wc -l</b>: wc reads fd 0 → the pipe. It consumes the 3 lines.', { 'shell 100': sh({ 3: 'pipe:read', 4: 'pipe:write' }), 'ls 101': sh({ 1: 'pipe:write' }), 'wc 102': sh({ 0: 'pipe:read' }) }, { data: '', writers: 2, readers: 2 }),
        st(12, 'The parent closes both ends. ls has exited too (its fd 1 was closed on exit). Now <b>0 write ends</b> remain.', { 'shell 100': sh(), 'wc 102': sh({ 0: 'pipe:read' }) }, { data: '', writers: 0, readers: 1 }),
        st(13, 'With no writer left, wc\'s next read() returns 0 = <b>EOF</b>. wc prints 3 on fd 1 (the terminal) and exits. The shell reaps both children.', { 'shell 100': sh() }, null)
      ];
      stepper(el, this, { 'ls | wc -l': { steps } }, (L, sc, f) => {
        clear(L.stage);
        const col = v => v === T ? '#22365e' : /write/.test(v) ? '#7a3a1c' : '#1f5c45';
        const tables = Object.entries(f.procs).map(([n, t]) => h('div', { class: 'box', style: { minWidth: '170px' } }, h('h5', null, n), OS.table(['fd', 'points to'], Object.entries(t).map(([k, v]) => [k, v]), (ri, ci, c) => ci === 1 ? '' : ''), h('div', { style: { marginTop: '4px' } }, Object.entries(t).map(([k, v]) => h('span', { class: 'pill', style: { background: col(v), marginRight: '3px' } }, k + '→' + v.replace('pipe:', ''))))));
        const pipe = f.pipe ? h('div', { class: 'box', style: { borderColor: '#ffc145' } }, h('h5', null, 'Kernel pipe buffer'), h('pre', { class: 'mono', style: { minHeight: '60px', background: '#0c111c', padding: '6px', borderRadius: '6px', margin: 0 } }, f.pipe.data || '(empty)'), h('div', { class: 'mono' }, `write ends open: ${f.pipe.writers}`), h('div', { class: 'mono' }, `read ends open: ${f.pipe.readers}`)) : h('div', { class: 'box' }, h('h5', null, 'Kernel pipe buffer'), 'none');
        L.stage.append(h('div', { class: 'row' }, code(C, f.line), h('div', { class: 'col' }, h('div', { class: 'row' }, tables), pipe)));
        OS.msg(L.explain, 'Line ' + (f.line + 1), f.msg);
      });
    } });

  // ================= inodes & links =================
  OS.register({ id: 'inodes', cat: 'linux', icon: '📁', title: 'Filesystem: directories, inodes, hard & symbolic links', desc: 'A directory is a table name → inode number. Create files, hard links and symlinks, delete names, and watch link counts, data blocks and dangling symlinks.', tags: 'inode directory hard link symbolic link ln unlink link count data blocks filesystem ext4 rm',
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
  OS.register({ id: 'syscall', cat: 'linux', icon: '📞', title: 'Library call vs system call', desc: 'Follow printf and malloc from your code through libc into the kernel and back: buffering, the syscall instruction, the mode switch, and what strace would show.', tags: 'system call syscall library function libc printf write malloc brk mmap strace user mode kernel mode trap',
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
  OS.register({ id: 'signals', cat: 'linux', icon: '🚨', title: 'Signals: SIGINT, SIGSEGV, SIGCHLD & handlers', desc: 'Send signals to a process and see the pending/blocked masks, the default action or the installed handler, and how the kernel delivers a signal on return to user mode.', tags: 'signal sigint sigterm sigkill sigsegv sigchld handler sigaction mask pending kill ctrl c',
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
