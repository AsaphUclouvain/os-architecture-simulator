/* views/malloc.js — drawing for the heap allocator sim. The allocator lives in js/logic/malloc.js
   (OS.logic.mallocRun), tested in tests/sims/malloc.test.js. */
(function () {
  'use strict';
  const { h, s, clear, hex } = OS;
  const LG = OS.logic;
  const A = LG.ALLOC;

  // ---- drawing -------------------------------------------------------------------------------------------
  function heapSvg(f) {
    const W = 900, scale = W / A.MAXH;
    const sv = s('svg', { viewBox: `0 0 ${W + 20} 150`, style: { width: '100%', background: '#0c111c', borderRadius: '8px' } });
    sv.append(s('defs', null, s('pattern', { id: 'hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse',
      patternTransform: 'rotate(45)' }, s('rect', { width: 3, height: 6, fill: '#00000077' }))));
    f.heap.forEach((b, i) => {
      const x = 10 + b.start * scale, w = b.size * scale;
      const chosen = f.hl && f.hl.pick === i, scanned = f.hl && f.hl.scan && f.hl.scan.includes(i);
      const col = b.free ? '#1d3b2c' : OS.palette[(b.name.charCodeAt(0) - 97) % 12];
      sv.append(s('rect', { x, y: 30, width: w - 1, height: 70, fill: col, rx: 3,
        stroke: chosen ? '#ffc145' : scanned ? '#7fb0ff' : '#0008', 'stroke-width': chosen ? 3 : scanned ? 2 : 1 }));
      sv.append(s('rect', { x, y: 30, width: A.HDR * scale - 1, height: 70, fill: '#00000066' }));
      if (!b.free && b.req != null) {
        const used = (A.HDR + b.req) * scale;
        sv.append(s('rect', { x: x + used, y: 30, width: Math.max(0, w - used - 1), height: 70, fill: 'url(#hatch)' }));
      }
      sv.append(
        s('text', { x: x + w / 2, y: 62, 'text-anchor': 'middle', fill: '#fff', 'font-size': 12, 'font-weight': 700 },
          b.free ? 'free' : b.name),
        s('text', { x: x + w / 2, y: 80, 'text-anchor': 'middle', fill: '#ffffffaa', 'font-size': 10, class: 'mono' }, b.size + 'B'),
        s('text', { x: x + 2, y: 116, fill: '#8fa3c9', 'font-size': 9, class: 'mono' }, b.start));
    });
    const bx = 10 + f.brk * scale, nearEnd = bx > W - 80;
    sv.append(
      s('line', { x1: bx, y1: 18, x2: bx, y2: 112, stroke: '#ffc145', 'stroke-width': 2, 'stroke-dasharray': '4 3' }),
      s('text', { x: nearEnd ? bx - 4 : bx + 4, y: 16, fill: '#ffc145', 'font-size': 11, 'text-anchor': nearEnd ? 'end' : 'start' },
        'brk = ' + f.brk),
      s('text', { x: 10, y: 16, fill: '#8fa3c9', 'font-size': 11 }, 'heap start'),
      s('rect', { x: bx, y: 30, width: Math.max(0, W + 10 - bx), height: 70, fill: '#141b2b' }));
    if (W + 10 - bx > 120) {
      sv.append(s('text', { x: (bx + W) / 2, y: 70, fill: '#4a5675', 'text-anchor': 'middle', 'font-size': 11 },
        'unmapped (needs sbrk)'));
    }
    sv.append(s('text', { x: 10, y: 140, fill: '#8fa3c9', 'font-size': 10 }, 'dark strip = 8-byte header · hatched = ' +
      'internal fragmentation (padding inside the block) · blue outline = blocks scanned · yellow = chosen'));
    return sv;
  }

  function statsRow(f) {
    const free = f.heap.filter(b => b.free), alloc = f.heap.filter(b => !b.free);
    const freeT = free.reduce((a, b) => a + b.size, 0), big = Math.max(0, ...free.map(b => b.size));
    const inner = alloc.reduce((a, b) => a + b.size - b.req, 0), used = alloc.reduce((a, b) => a + b.req, 0);
    const pill = t => h('span', { class: 'pill' }, t);
    return h('div', { class: 'row', style: { marginTop: '8px' } },
      pill(`heap size ${f.brk} B (${f.sbrks} sbrk call${f.sbrks === 1 ? '' : 's'} after the first)`),
      pill(`payload ${used} B`), pill(`internal frag. ${inner} B`), pill(`free ${freeT} B in ${free.length} block(s)`),
      pill(`largest free ${big} B`), pill(`external frag. ${freeT ? Math.round(100 * (1 - big / freeT)) : 0}%`));
  }

  function tablesRow(f) {
    const state = (k, v) => v == null ? 'malloc failed'
      : f.heap.some(b => !b.free && b.name === k) ? 'valid' : 'dangling (freed)';
    const ptrs = OS.table(['var', 'address', 'state'],
      Object.entries(f.vars).map(([k, v]) => [k, v == null ? 'NULL' : 'heap+' + v, state(k, v)]),
      (ri, ci, c) => c === 'valid' ? 'hit' : /dangling|failed/.test(c) ? 'miss' : '');
    const blocks = OS.table(['start', 'header', 'size', 'alloc'],
      f.heap.map(b => [b.start, '0x' + hex(b.size | (b.free ? 0 : 1), 3), b.size, b.free ? 0 : 1]));
    return h('div', { class: 'row', style: { marginTop: '8px' } },
      h('div', { class: 'box' }, h('h5', null, 'Pointers held by the program'), ptrs),
      h('div', { class: 'box' }, h('h5', null, 'Block list (headers)'), blocks));
  }

  // ---- registration ----------------------------------------------------------------------------------------
  OS.register({
    id: 'malloc', cat: 'memory', featured: true, icon: '🧰', title: 'malloc & free: a heap allocator',
    desc: 'An implicit free list with 8-byte headers: first fit, next fit, best fit, splitting, coalescing, sbrk when ' +
      'the heap is full, and fragmentation measured live.',
    tags: 'malloc free heap allocator first fit best fit next fit header coalescing fragmentation sbrk brk',
    source: 'CS:APP §9.9 "Dynamic Memory Allocation"; OSTEP ch. 17 "Free-Space Management"; LINFO1252 Leçon 3 and TD malloc',
    theory: '<p>malloc manages a region of the heap obtained from the kernel with <code>sbrk</code>/<code>brk</code> (or ' +
      '<code>mmap</code> for big blocks). Each block starts with a <b>header</b> holding its size and an allocated bit ' +
      '(the low bit is free because sizes are multiples of 8).</p><p><b>First fit</b> takes the first free block large ' +
      'enough; <b>next fit</b> continues from where the last search stopped; <b>best fit</b> takes the smallest block ' +
      'that fits (less waste, slower search). A block bigger than needed is <b>split</b>. On free, adjacent free blocks ' +
      'are <b>coalesced</b> so that large requests can still succeed.</p><p><b>Internal fragmentation</b>: wasted bytes ' +
      'inside allocated blocks (header + rounding). <b>External fragmentation</b>: enough free bytes in total, but no ' +
      'single free block is large enough.</p><p>malloc is a <i>library function</i> (libc), not a system call. It only ' +
      'calls the kernel (sbrk) when it needs more heap.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      let policy = 'first';
      const ta = h('textarea', { class: 'code', style: { minHeight: '210px', width: '200px' },
        title: 'The program: one x=malloc(n) or free(x) per line. Edit it and press Replay script.' });
      ta.value = 'a=malloc(20)\nb=malloc(40)\nc=malloc(12)\nfree(b)\nd=malloc(16)\ne=malloc(30)\nfree(a)\nfree(c)\nf=malloc(60)\ng=malloc(100)';
      const pSel = OS.select([['first', 'first fit'], ['next', 'next fit'], ['best', 'best fit'], ['worst', 'worst fit']],
        'first', () => { policy = pSel.value; gen(); });
      const P = OS.Player(L.controls, { render: rf });
      const qIn = OS.input('24', { style: { width: '60px' } });
      function addMalloc() {
        const used = new Set(ta.value.match(/^\w+(?==)/gm) || []);
        let n = 'p';
        for (const c of 'abcdefghijklmnopqrstuvwxyz') if (!used.has(c)) { n = c; break; }
        ta.value += `\n${n}=malloc(${+qIn.value || 1})`;
        gen(true);
      }
      L.controls.append(
        h('div', { class: 'group' }, OS.field('policy', pSel, 'How malloc chooses a free block'),
          OS.btn('Replay script', 'Run the script on the left from an empty heap', () => gen(), 'primary')),
        h('div', { class: 'group' }, OS.field('malloc(', qIn, 'Size in bytes of the next request'),
          OS.btn('add malloc', 'Append a malloc of this size to the script and replay', addMalloc)));
      function gen(toEnd) {
        const frames = LG.mallocRun(ta.value, policy);
        P.load(frames, toEnd ? frames.length - 1 : 0);
      }
      function rf(f) {
        clear(L.stage);
        L.stage.append(h('div', { class: 'row' }, ta,
          h('div', { style: { flex: 1, minWidth: '600px' } }, heapSvg(f), statsRow(f), tablesRow(f))));
        OS.msg(L.explain, 'Heap allocator', f.msg);
      }
      gen();
    }
  });
})();
