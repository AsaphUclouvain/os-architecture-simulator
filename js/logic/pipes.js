/* logic/pipes.js — the three levels of Unix file bookkeeping, with no drawing code:
   per-process file descriptor tables -> system-wide open file table (offset, mode, reference count) ->
   inodes (a file, a pipe buffer or the terminal). Scenarios are scripts of system calls; OS.logic.fdRun
   replays one and returns a snapshot after each call. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};

  function Kernel() {
    const k = { procs: [], ofiles: [], inodes: [], nextPid: 100, nextOf: 1, nextIno: 1, out: '' };
    k.inode = function (name, kind) {
      const n = { id: 'i' + k.nextIno++, name, kind, data: '' };
      k.inodes.push(n); return n;
    };
    k.ofile = function (ino, mode) {
      const f = { id: 'f' + k.nextOf++, ino: ino.id, mode, offset: 0, refs: 0 };
      k.ofiles.push(f); return f;
    };
    k.proc = pid => k.procs.find(p => p.pid === pid);
    k.of = id => k.ofiles.find(f => f.id === id);
    k.ino = id => k.inodes.find(n => n.id === id);
    k.lowestFd = p => { let fd = 0; while (p.fds[fd] !== undefined) fd++; return fd; };
    k.attach = (p, fd, fid) => { p.fds[fd] = fid; k.of(fid).refs++; };
    k.detach = function (p, fd) {
      const fid = p.fds[fd];
      if (fid === undefined) return false;
      delete p.fds[fd];
      const f = k.of(fid);
      if (--f.refs === 0) k.ofiles.splice(k.ofiles.indexOf(f), 1);
      // an inode stays while an open file points to it (or it is a named file); a pipe disappears with its ends
      const ino = k.ino(f.ino);
      if (ino.kind === 'pipe' && !k.ofiles.some(o => o.ino === ino.id)) k.inodes.splice(k.inodes.indexOf(ino), 1);
      return true;
    };
    k.writers = ino => k.ofiles.filter(f => f.ino === ino.id && f.mode === 'w').reduce((a, f) => a + f.refs, 0);
    return k;
  }

  const OPS = {
    boot(k, a) {
      const tty = k.inode('/dev/pts/0', 'tty');
      const f = k.ofile(tty, 'rw');
      const p = { pid: k.nextPid++, name: a.name || 'shell', fds: {} };
      k.procs.push(p);
      [0, 1, 2].forEach(fd => k.attach(p, fd, f.id));
      return { fd: null };
    },
    open(k, a) {
      const p = k.proc(a.pid);
      let ino = k.inodes.find(n => n.name === a.path);
      if (!ino) ino = k.inode(a.path, 'file');
      if (a.trunc) ino.data = '';
      const f = k.ofile(ino, a.mode || 'rw');
      const fd = k.lowestFd(p);
      k.attach(p, fd, f.id);
      return { fd, of: f.id, ino: ino.id };
    },
    pipe(k, a) {
      const p = k.proc(a.pid);
      const ino = k.inode('pipe', 'pipe');
      const r = k.ofile(ino, 'r'), w = k.ofile(ino, 'w');
      const fr = k.lowestFd(p); k.attach(p, fr, r.id);
      const fw = k.lowestFd(p); k.attach(p, fw, w.id);
      return { fd: [fr, fw], of: [r.id, w.id], ino: ino.id };
    },
    fork(k, a) {
      const p = k.proc(a.pid);
      const c = { pid: k.nextPid++, name: a.name || 'child', fds: {} };
      k.procs.push(c);
      Object.keys(p.fds).forEach(fd => k.attach(c, +fd, p.fds[fd]));
      return { pid: c.pid };
    },
    dup2(k, a) {
      const p = k.proc(a.pid);
      if (p.fds[a.old] === undefined) return { err: 'EBADF' };
      if (a.old === a.new) return { fd: a.new };
      k.detach(p, a.new);
      k.attach(p, a.new, p.fds[a.old]);
      return { fd: a.new, of: p.fds[a.old] };
    },
    close(k, a) {
      const p = k.proc(a.pid);
      (Array.isArray(a.fd) ? a.fd : [a.fd]).forEach(fd => k.detach(p, fd));
      return {};
    },
    exec(k, a) { k.proc(a.pid).name = a.name; return {}; },
    exit(k, a) {
      const p = k.proc(a.pid);
      Object.keys(p.fds).forEach(fd => k.detach(p, +fd));
      k.procs.splice(k.procs.indexOf(p), 1);
      return {};
    },
    write(k, a) {
      const p = k.proc(a.pid), f = k.of(p.fds[a.fd]), ino = k.ino(f.ino);
      if (ino.kind === 'tty') { k.out += a.text; return { n: a.text.length }; }
      if (ino.kind === 'pipe') { ino.data += a.text; return { n: a.text.length }; }
      const d = ino.data.padEnd(f.offset, '\0');
      ino.data = d.slice(0, f.offset) + a.text + d.slice(f.offset + a.text.length);
      f.offset += a.text.length;
      return { n: a.text.length, at: f.offset - a.text.length };
    },
    read(k, a) {
      const p = k.proc(a.pid), f = k.of(p.fds[a.fd]), ino = k.ino(f.ino);
      if (ino.kind === 'pipe') {
        if (!ino.data) return { n: 0, eof: k.writers(ino) === 0, block: k.writers(ino) > 0 };
        const got = ino.data.slice(0, a.n || ino.data.length);
        ino.data = ino.data.slice(got.length);
        return { n: got.length, got };
      }
      const got = ino.data.slice(f.offset, f.offset + (a.n || ino.data.length));
      f.offset += got.length;
      return { n: got.length, got };
    }
  };

  // Snapshot: plain data the drawing code turns into the diagram.
  function snap(k) {
    return {
      procs: k.procs.map(p => ({ pid: p.pid, name: p.name, fds: Object.assign({}, p.fds) })),
      ofiles: k.ofiles.map(f => Object.assign({}, f)),
      inodes: k.inodes.map(n => Object.assign({}, n)),
      out: k.out
    };
  }

  // script: [{op, ...args, line, msg}] ; msg may be a function of the result.
  LG.fdRun = function (script) {
    const k = Kernel(), frames = [];
    script.forEach(s => {
      const r = OPS[s.op](k, s);
      const msg = typeof s.msg === 'function' ? s.msg(r) : s.msg;
      frames.push(Object.assign(snap(k), { line: s.line, msg, res: r, hl: s.hl || [] }));
    });
    return frames;
  };
  // ---- scenarios (scripts of system calls), replayed by the view and checked by the tests -----------------
  const SH = 100, C1 = 101, C2 = 102;
  const show = t => JSON.stringify(t).slice(1, -1);
  const SCEN = LG.PIPE_SCENARIOS = {
    'ls | wc -l (pipe, fork, dup2)': [
      { op: 'boot', line: '// the shell, PID 100', msg: 'The shell has descriptors 0, 1 and 2. All three point to <b>one</b> open file entry for the terminal, so its reference count is 3.' },
      { op: 'pipe', pid: SH, line: 'pipe(fd);              // fd[0]=3, fd[1]=4', msg: r => `<b>pipe(fd)</b>: the kernel creates a pipe buffer (an inode with no name) and <b>two</b> open file entries: one opened for reading, one for writing. The lowest free descriptors are returned: ${r.fd[0]} = read end, ${r.fd[1]} = write end.` },
      { op: 'fork', pid: SH, name: 'child', line: 'if (fork() == 0) {     // child 101', msg: '<b>fork</b> copies the descriptor <i>table</i>, not the open files: every descriptor of child 101 points to the <b>same</b> open file entry as in the parent, and each entry\'s reference count goes up by one.' },
      { op: 'dup2', pid: C1, old: 4, new: 1, line: '    dup2(fd[1], 1);    // stdout -> pipe', msg: '<b>dup2(4, 1)</b> in 101: fd 1 drops the terminal entry (its count goes down) and now points to the pipe\'s write entry (its count goes up). Whatever ls prints goes into the pipe.' },
      { op: 'close', pid: C1, fd: [3, 4], line: '    close(fd[0]); close(fd[1]);', msg: 'Child 101 closes 3 and 4. It keeps the write end only through fd 1. Closing removes a descriptor and lowers the count of the entry it pointed to.' },
      { op: 'exec', pid: C1, name: 'ls', line: '    execlp("ls", ...); }', msg: '<b>exec</b> replaces the program but keeps the descriptor table: ls inherits fd 1 = pipe without knowing it.' },
      { op: 'write', pid: C1, fd: 1, text: 'a.c\nb.c\nMakefile\n', line: '        // ls: write(1, "a.c\\nb.c\\n...")', msg: 'ls writes its output to fd 1. The bytes land in the <b>pipe buffer</b>, not on the screen.' },
      { op: 'exit', pid: C1, line: '        // ls exits', msg: 'ls exits: the kernel closes all its descriptors. The pipe\'s write entry is still open, because the shell still holds fd 4.' },
      { op: 'fork', pid: SH, name: 'child', line: 'if (fork() == 0) {     // child 102', msg: 'Second <b>fork</b>: child 102 copies the shell\'s table, so it also gets 3 and 4.' },
      { op: 'dup2', pid: C2, old: 3, new: 0, line: '    dup2(fd[0], 0);    // stdin <- pipe', msg: '<b>dup2(3, 0)</b>: stdin of 102 is now the pipe\'s read entry.' },
      { op: 'close', pid: C2, fd: [3, 4], line: '    close(fd[0]); close(fd[1]);', msg: 'Child 102 closes 3 and 4. <b>Important</b>: if it kept fd 4 (a write end), wc would never see end of file, because it would be waiting for itself.' },
      { op: 'exec', pid: C2, name: 'wc', line: '    execlp("wc", "wc", "-l", ...); }', msg: '<b>exec wc -l</b>: wc reads from fd 0, which is the pipe.' },
      { op: 'read', pid: C2, fd: 0, line: '        // wc: read(0, buf, ...)', msg: r => `wc reads ${r.n} bytes from the pipe: ${show(r.got)}. Reading a pipe removes the bytes from the buffer.` },
      { op: 'read', pid: C2, fd: 0, line: '        // wc: read(0, buf, ...) again', msg: r => r.block ? 'The pipe is empty, but a write end is still open (the shell\'s fd 4), so read() <b>blocks</b>: more data could still come. This is why the parent must close its copies too.' : 'read returned 0.' },
      { op: 'close', pid: SH, fd: [3, 4], line: 'close(fd[0]); close(fd[1]);   // parent', msg: 'The parent closes both ends. The write entry\'s count drops to 0, so the entry is freed: <b>no write end is left</b>.' },
      { op: 'read', pid: C2, fd: 0, line: '        // wc: read(0, ...) wakes up', msg: r => r.eof ? 'With no writer left, read() returns 0 = <b>end of file</b>. wc knows the input is complete.' : 'read is still blocked.' },
      { op: 'write', pid: C2, fd: 1, text: '3\n', line: '        // wc: write(1, "3\\n")', msg: 'wc prints 3 on fd 1, which still points to the terminal entry.' },
      { op: 'exit', pid: C2, line: 'wait(NULL); wait(NULL);', msg: 'wc exits; its descriptors are closed. The last end of the pipe is gone, so the pipe itself disappears. The shell reaps both children.' }
    ],
    'fork shares the offset': [
      { op: 'boot', line: '// a process, PID 100', msg: 'One process with 0, 1, 2 on the terminal.' },
      { op: 'open', pid: SH, path: 'out.txt', mode: 'w', trunc: true, line: 'int fd = open("out.txt", O_WRONLY|O_CREAT|O_TRUNC);', msg: r => `<b>open</b> creates a new open file entry with <b>offset 0</b>, pointing to the inode of out.txt, and returns the lowest free descriptor: ${r.fd}.` },
      { op: 'write', pid: SH, fd: 3, text: 'hello\n', line: 'write(fd, "hello\\n", 6);', msg: 'The write goes at the entry\'s offset (0) and moves the offset to 6. The offset lives in the open file entry, not in the descriptor.' },
      { op: 'fork', pid: SH, name: 'child', line: 'if (fork() == 0) {', msg: '<b>fork</b>: the child\'s fd 3 points to the <b>same entry</b> (count 2), so both processes share one offset.' },
      { op: 'write', pid: C1, fd: 3, text: 'child\n', line: '    write(fd, "child\\n", 6);', msg: r => `The child writes at offset ${r.at}; the shared offset moves to ${r.at + r.n}.` },
      { op: 'write', pid: SH, fd: 3, text: 'parent\n', line: '} else write(fd, "parent\\n", 7);', msg: r => `The parent writes at offset <b>${r.at}</b>, right after the child, because it sees the offset the child moved. Nothing is overwritten.` },
      { op: 'open', pid: C1, path: 'out.txt', mode: 'w', line: '// child: fd2 = open("out.txt", O_WRONLY);', msg: r => `Now the child calls <b>open</b> again on the same file. This makes a <b>second</b> entry with its own offset 0 (fd ${r.fd}). Same inode, different open file.` },
      { op: 'write', pid: C1, fd: 4, text: 'OOPS', line: 'write(fd2, "OOPS", 4);', msg: 'Writing through the new entry starts at offset 0 and <b>overwrites</b> "hell". Two open() calls means two independent offsets; fork and dup2 share one.' }
    ],
    'cmd > out.txt 2>&1 (dup2)': [
      { op: 'boot', name: 'child', line: '// child of the shell, before exec', msg: 'The shell has forked; this child will become cmd. It starts with 0, 1, 2 on the terminal.' },
      { op: 'open', pid: SH, path: 'out.txt', mode: 'w', trunc: true, line: 'fd = open("out.txt", O_WRONLY|O_CREAT|O_TRUNC);  // > out.txt', msg: r => `<b>&gt; out.txt</b>: the shell opens the file: new entry, offset 0, fd ${r.fd}.` },
      { op: 'dup2', pid: SH, old: 3, new: 1, line: 'dup2(fd, 1);', msg: 'dup2(3, 1): stdout now points to the out.txt entry (count 2).' },
      { op: 'dup2', pid: SH, old: 1, new: 2, line: 'dup2(1, 2);                     // 2>&1', msg: '<b>2&gt;&amp;1</b> is dup2(1, 2): stderr points to <b>the same entry</b> as stdout (count 3). The terminal entry now has only stdin.' },
      { op: 'close', pid: SH, fd: 3, line: 'close(fd);', msg: 'The extra descriptor 3 is closed; the entry stays, used by fd 1 and fd 2.' },
      { op: 'exec', pid: SH, name: 'cmd', line: 'execvp("cmd", ...);', msg: 'exec cmd: it inherits this table.' },
      { op: 'write', pid: SH, fd: 1, text: 'result\n', line: '// cmd: printf("result\\n")   -> fd 1', msg: 'cmd writes to stdout: offset 0 → 7.' },
      { op: 'write', pid: SH, fd: 2, text: 'warning\n', line: '// cmd: fprintf(stderr, "warning\\n") -> fd 2', msg: r => `cmd writes to stderr. It is the same entry, so the write starts at offset ${r.at}: both lines end up in the file, one after the other.` }
    ],
    'cmd > out.txt 2> out.txt (two opens)': [
      { op: 'boot', name: 'child', line: '// child of the shell, before exec', msg: 'Same command, but the shell opens the file twice instead of using 2>&1.' },
      { op: 'open', pid: SH, path: 'out.txt', mode: 'w', trunc: true, line: 'fd = open("out.txt", ...); dup2(fd, 1); close(fd);', msg: 'First open: entry A, offset 0, fd 3.' },
      { op: 'dup2', pid: SH, old: 3, new: 1, line: '', msg: 'dup2(3, 1): stdout → entry A.' },
      { op: 'close', pid: SH, fd: 3, line: '', msg: 'close(3).' },
      { op: 'open', pid: SH, path: 'out.txt', mode: 'w', trunc: true, line: 'fd = open("out.txt", ...); dup2(fd, 2); close(fd);', msg: 'Second open of the same file: a <b>new</b> entry B with its own offset 0.' },
      { op: 'dup2', pid: SH, old: 3, new: 2, line: '', msg: 'dup2(3, 2): stderr → entry B.' },
      { op: 'close', pid: SH, fd: 3, line: '', msg: 'close(3). Now fd 1 and fd 2 point to two different entries of the same inode.' },
      { op: 'write', pid: SH, fd: 1, text: 'result\n', line: '// cmd: printf("result\\n")   -> fd 1', msg: 'stdout writes through entry A: offset A goes 0 → 7.' },
      { op: 'write', pid: SH, fd: 2, text: 'warn\n', line: '// cmd: fprintf(stderr, "warn\\n") -> fd 2', msg: 'stderr writes through entry B, whose offset is still <b>0</b>: "warn\\n" overwrites the start of "result". The file now holds "warn\\nt\\n". This is why you write 2>&1 and not two redirections to the same file.' }
    ]
  };
  // skip empty-line steps in the listing but keep them as steps
  Object.values(SCEN).forEach(sc => sc.forEach((st, i) => { if (!st.line && i) st.line = sc[i - 1].line; }));

})(typeof window !== 'undefined' ? window : globalThis);
