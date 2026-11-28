/* Known answers for the file descriptor / open file table model (three levels: fd table -> open file entry ->
   inode). Expected file contents were traced by hand, as in CS:APP §10.8–10.9. */
const last = fr => fr[fr.length - 1];
const file = (f, name) => f.inodes.find(n => n.name === name).data;
module.exports = {
  id: 'pipes',
  cases: {
    'ls | wc -l prints 3; read blocks while the parent still holds the write end, then gets EOF': (OS, assert) => {
      const sc = OS.logic.PIPE_SCENARIOS['ls | wc -l (pipe, fork, dup2)'];
      const fr = OS.logic.fdRun(sc);
      assert.strictEqual(last(fr).out, '3\n');
      const i = sc.findIndex(st => /again/.test(st.line));
      assert.match(fr[i].msg, /blocks/);
      assert.match(fr[i + 2].msg, /end of file/);
    },
    'fork shares one offset, a second open() has its own: "hello\\n" -> "OOPSo\\nchild\\nparent\\n"': (OS, assert) => {
      // hello\n at 0-5, child\n at 6-11 (shared offset), parent\n at 12-18; the new entry writes OOPS at 0
      const f = last(OS.logic.fdRun(OS.logic.PIPE_SCENARIOS['fork shares the offset']));
      assert.strictEqual(file(f, 'out.txt'), 'OOPSo\nchild\nparent\n');
    },
    '2>&1 shares the entry: both lines end up in the file, in order': (OS, assert) => {
      const f = last(OS.logic.fdRun(OS.logic.PIPE_SCENARIOS['cmd > out.txt 2>&1 (dup2)']));
      assert.strictEqual(file(f, 'out.txt'), 'result\nwarning\n');
      const ino = f.inodes.find(n => n.name === 'out.txt').id;
      assert.strictEqual(f.ofiles.find(o => o.ino === ino).refs, 2); // fd 1 and fd 2
    },
    'two separate opens of one file: stderr overwrites stdout -> "warn\\nt\\n"': (OS, assert) => {
      const f = last(OS.logic.fdRun(OS.logic.PIPE_SCENARIOS['cmd > out.txt 2> out.txt (two opens)']));
      assert.strictEqual(file(f, 'out.txt'), 'warn\nt\n');
    },
    'pipe() returns the lowest free descriptors 3 and 4; fork raises every refcount': (OS, assert) => {
      const sc = OS.logic.PIPE_SCENARIOS['ls | wc -l (pipe, fork, dup2)'];
      const fr = OS.logic.fdRun(sc.slice(0, 3));
      const sh = fr[2].procs.find(p => p.pid === 100);
      assert.deepStrictEqual(Object.keys(sh.fds).map(Number), [0, 1, 2, 3, 4]);
      const tty = fr[2].ofiles.find(o => o.ino === fr[0].ofiles[0].ino);
      assert.strictEqual(tty.refs, 6); // 3 descriptors in the shell + 3 in the child
    }
  }
};
