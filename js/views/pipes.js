/* views/pipes.js — drawing for the file descriptor / pipe sim: the three levels of Unix file bookkeeping.
   The kernel model lives in js/logic/pipes.js (OS.logic.fdRun), tested in tests/sims/pipes.test.js. */
(function () {
  'use strict';
  const { h, clear } = OS;
  const LG = OS.logic;
  const show = t => JSON.stringify(t).slice(1, -1);
  const STD = { 0: 'stdin', 1: 'stdout', 2: 'stderr' };

  const SCEN = LG.PIPE_SCENARIOS;

  // ---- drawing -------------------------------------------------------------------------------------------
  const COL = { x1: 10, w1: 190, x2: 360, w2: 200, x3: 720, w3: 200 }, ROW = 26;
  const kindColor = { tty: '#22365e', pipe: '#5c3d12', file: '#1f4f3f' };

  function changed(prev, f) {
    const lit = new Set();
    f.procs.forEach(p => Object.entries(p.fds).forEach(([fd, of]) => {
      const pp = prev && prev.procs.find(q => q.pid === p.pid);
      if (!pp || pp.fds[fd] !== of) lit.add(`p${p.pid}_${fd}`);
    }));
    f.ofiles.forEach(o => {
      const po = prev && prev.ofiles.find(q => q.id === o.id);
      if (!po || po.offset !== o.offset || po.refs !== o.refs) lit.add(o.id);
    });
    f.inodes.forEach(n => {
      const pn = prev && prev.inodes.find(q => q.id === n.id);
      if (!pn || pn.data !== n.data) lit.add(n.id);
    });
    return lit;
  }

  function diagram(f, prev) {
    const lit = changed(prev, f);
    // column 1: one zone per process, one node per descriptor
    let y = 34;
    const cells = [];
    const procY = f.procs.map(p => {
      const fds = Object.keys(p.fds).map(Number).sort((a, b) => a - b);
      const top = y;
      fds.forEach((fd, i) => cells.push({ id: `p${p.pid}_${fd}`, pid: p.pid, fd, of: p.fds[fd], y: top + 26 + i * ROW }));
      y = top + 26 + Math.max(fds.length, 1) * ROW + 16;
      return { p, top, h: y - top - 10 };
    });
    const H1 = y;
    // column 2: open file entries ; column 3: inodes
    const inc = id => cells.filter(c => c.of === id).length;
    let y2 = 34;
    const ents = f.ofiles.map(o => { const hh = Math.max(46, inc(o.id) * 14 + 18); const e = { o, y: y2, h: hh }; y2 += hh + 14; return e; });
    let y3 = 34;
    const inos = f.inodes.map(n => { const k = f.ofiles.filter(o => o.ino === n.id).length; const hh = Math.max(56, k * 16 + 24); const e = { n, y: y3, h: hh }; y3 += hh + 16; return e; });
    const H = Math.max(H1, y2, y3, 160) + 10;
    const D = OS.Diagram(COL.x3 + COL.w3 + 10, H, { minWidth: 600 });
    D.text(COL.x1, 18, 'per-process fd tables', { 'font-weight': 700, fill: '#c9d4ee' });
    D.text(COL.x2, 18, 'system-wide open file table', { 'font-weight': 700, fill: '#c9d4ee' });
    D.text(COL.x3, 18, 'inodes / pipe / terminal', { 'font-weight': 700, fill: '#c9d4ee' });
    procY.forEach(({ p, top, h: hh }) => D.zone(COL.x1, top, COL.w1, hh, `${p.name} (PID ${p.pid})`, '#7fb0ff'));
    cells.forEach(c => D.node({ id: c.id, x: COL.x1 + 10, y: c.y, w: COL.w1 - 20, h: ROW - 4, rx: 4, align: 'left', fs: 11.5,
      label: `fd ${c.fd}${STD[c.fd] ? '  ' + STD[c.fd] : ''}`, cls: lit.has(c.id) ? 'lit' : '',
      help: `Descriptor ${c.fd} of process ${c.pid}: an index into this process's table. It points to open file entry ${c.of}.` }));
    ents.forEach(e => D.node({ id: e.o.id, x: COL.x2, y: e.y, w: COL.w2, h: e.h, rx: 6, cls: lit.has(e.o.id) ? 'lit' : '',
      label: `entry ${e.o.id.slice(1)}  (${e.o.mode})`, sub: `offset ${e.o.offset} · refcount ${e.o.refs}`, subMono: true,
      help: 'Open file entry: created by open() or pipe(). It holds the offset and the mode, and counts how many descriptors (in any process) point to it. It is freed when the count reaches 0.' }));
    inos.forEach(e => {
      const n = e.n, data = n.kind === 'tty' ? 'screen' : (show(n.data) || '(empty)');
      D.node({ id: n.id, x: COL.x3, y: e.y, w: COL.w3, h: e.h, rx: 6, fill: kindColor[n.kind], cls: lit.has(n.id) ? 'lit' : '',
        label: n.kind === 'pipe' ? 'pipe buffer' : n.name, sub: data.length > 26 ? data.slice(0, 25) + '…' : data, subMono: true,
        help: n.kind === 'pipe' ? 'The pipe: a kernel buffer with no name. It disappears when no open file entry points to it.'
          : n.kind === 'tty' ? 'The terminal device.' : 'The inode of a regular file: its bytes (shown here) and metadata. Shared by every open of the file.' });
    });
    // wires fd -> entry, each in its own vertical lane of the gap, ending on its own port
    const lane = (x0, x1, i, n) => x0 + 18 + (x1 - x0 - 36) * (n > 1 ? i / (n - 1) : 0.5);
    const portIdx = {};
    const nextPort = (id, n) => { portIdx[id] = (portIdx[id] || 0) + 1; return portIdx[id] / (n + 1); };
    // sort so that lanes nearer the targets serve wires going further, which limits crossings
    const cw = cells.map(c => ({ c, e: ents.find(e => e.o.id === c.of) })).filter(x => x.e);
    cw.forEach((x, i) => {
      const x0 = COL.x1 + COL.w1 - 10, ty = x.e.y + x.e.h * nextPort(x.e.o.id, inc(x.e.o.id)), cy = x.c.y + (ROW - 4) / 2;
      const lx = lane(COL.x1 + COL.w1, COL.x2, i, cw.length);
      D.wire({ id: 'w' + x.c.id, a: x.c.id, b: x.e.o.id, pts: [[x0, cy], [lx, cy], [lx, ty], [COL.x2, ty]],
        color: lit.has(x.c.id) ? '#ffd166' : '#5a6c96', width: 2 });
    });
    ents.forEach((e, i) => {
      const t = inos.find(n => n.n.id === e.o.ino);
      if (!t) return;
      const k = f.ofiles.filter(o => o.ino === t.n.id).length;
      const ty = t.y + t.h * nextPort(t.n.id, k), cy = e.y + e.h / 2;
      const lx = lane(COL.x2 + COL.w2, COL.x3, i, ents.length);
      D.wire({ id: 'w' + e.o.id, a: e.o.id, b: t.n.id, pts: [[COL.x2 + COL.w2, cy], [lx, cy], [lx, ty], [COL.x3, ty]],
        color: '#7a8bb0', width: 2 });
    });
    return D.svg;
  }

  function codePane(script, i) {
    const lines = [];
    script.forEach((st, k) => { if (!lines.length || lines[lines.length - 1].t !== st.line) lines.push({ t: st.line, k }); else lines[lines.length - 1].k2 = k; });
    const curLine = script[i].line;
    return h('pre', { class: 'codepane', style: { minWidth: '330px', flex: '1 1 330px' } },
      lines.map(l => h('div', { class: l.t === curLine ? 'cur' : '' }, l.t || ' ')));
  }

  // ---- registration ----------------------------------------------------------------------------------------
  OS.register({
    id: 'pipes', cat: 'linux', icon: '🚰', title: 'File descriptors, the open file table, dup2 & pipes',
    desc: 'The three levels behind every read and write: each process\'s descriptor table, the kernel\'s open file ' +
      'table (offset and reference count) and the inodes. See how fork and dup2 share an entry and its offset, and how ' +
      'the shell builds ls | wc -l.',
    tags: 'file descriptor fd table open file table offset refcount inode pipe dup2 redirection 2>&1 stdin stdout stderr shell fork',
    source: 'CS:APP §10.8 "Sharing Files" and §10.9 "I/O Redirection"; OSTEP ch. 39 "Interlude: Files and Directories"; LINFO1252 TD Shell et Bash',
    theory: '<p>Three levels of tables. Each process has a <b>file descriptor table</b>: small integers (0 = stdin, ' +
      '1 = stdout, 2 = stderr) that point to entries of the kernel\'s system-wide <b>open file table</b>. An entry is ' +
      'created by each <code>open()</code> (and two by <code>pipe()</code>); it holds the <b>offset</b>, the mode and a ' +
      '<b>reference count</b>. Entries point to <b>inodes</b> (or to a pipe buffer or a device).</p><p><code>fork</code> ' +
      'copies the descriptor table, so parent and child point to the same entries and <b>share the offset</b>. ' +
      '<code>dup2(old, new)</code> makes <i>new</i> point to the same entry as <i>old</i>: that is how <code>&gt;</code>, ' +
      '<code>2&gt;&amp;1</code> and <code>|</code> work. Two separate <code>open()</code> calls of one file give two ' +
      'entries with independent offsets.</p><p>An entry is freed when its count reaches 0. A reader of a pipe gets end ' +
      'of file only when <i>every</i> write end is closed, so close the ends you do not use.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      let key = Object.keys(SCEN)[0], frames = [];
      const sel = OS.select(Object.keys(SCEN), key, () => { key = sel.value; load(); });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' }, OS.field('scenario', sel, 'Which sequence of system calls to replay')));
      function load() { frames = LG.fdRun(SCEN[key]); P.load(frames); }
      function rf(f, i) {
        i = frames.indexOf(f);
        clear(L.stage);
        const legend = h('p', { class: 'mut', style: { fontSize: '12px', margin: '6px 0 0' } },
          'Yellow = changed by this call. Hover a box to see what it is. Terminal output so far: ',
          h('code', null, show(f.out) || '(nothing)'));
        L.stage.append(h('div', { class: 'row', style: { alignItems: 'flex-start' } }, codePane(SCEN[key], i),
          h('div', { class: 'dscroll', style: { flex: '3 1 560px' } }, diagram(f, frames[i - 1]), legend)));
        OS.msg(L.explain, 'Step ' + (i + 1) + ' of ' + frames.length, f.msg);
      }
      load();
    }
  });
})();
