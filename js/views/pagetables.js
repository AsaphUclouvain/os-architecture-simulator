/* views/pagetables.js — drawing for the multi-level page tables sim. The address split, the page walk and the
   memory cost live in js/logic/pagetables.js, tested in tests/sims/pagetables.test.js. */
(function () {
  'use strict';
  const { h, clear } = OS;
  const LG = OS.logic;
  const hx = (v, d) => '0x' + v.toString(16).toUpperCase().padStart(d || 1, '0');
  const LCOL = ['#4f8cff', '#c77dff', '#2ec4b6', '#ffc145'];

  // Pages a small process really uses: code and data at the bottom, heap above, the stack at the top.
  const LAYOUT = {
    toy: { pages: [[0x00, 'code'], [0x01, 'code'], [0x02, 'data'], [0x10, 'heap'], [0x11, 'heap'], [0xFE, 'stack'], [0xFF, 'stack']],
      vas: [['0x0234', 'code'], ['0x11A0', 'heap'], ['0xFF10', 'stack'], ['0x8000', 'unmapped']] },
    x86_32: { pages: [[0x08048, 'code'], [0x08049, 'code'], [0x0804A, 'data'], [0x0804B, 'heap'], [0x0804C, 'heap'],
      [0xBFFFE, 'stack'], [0xBFFFF, 'stack']],
    vas: [['0x08048A3C', 'code'], ['0x0804C010', 'heap'], ['0xBFFFF5A0', 'stack'], ['0x40000000', 'unmapped']] },
    x86_64: { pages: [[0x400, 'code'], [0x401, 'code'], [0x601, 'data'], [0x602, 'heap'], [0x603, 'heap'],
      [0x7FFFFFFFD, 'stack'], [0x7FFFFFFFE, 'stack']],
    vas: [['0x401A3C', 'code'], ['0x603010', 'heap'], ['0x7FFFFFFFE5A0', 'stack'], ['0x7F0000000000', 'unmapped']] }
  };
  const mappedOf = key => new Map(LAYOUT[key].pages.map(([v], i) => [v, 0x120 + i * 7]));

  // ---- drawing -------------------------------------------------------------------------------------------
  function bitsBar(sc, r) {
    const parts = sc.levels.map((b, i) => ({ bits: b, label: sc.levelNames[i], val: r.idx[i], col: LCOL[i] }))
      .concat([{ bits: sc.offBits, label: 'offset', val: r.off, col: '#38c793' }]);
    const hiBits = sc.vaBits;
    return h('div', { class: 'row', style: { gap: '2px', flexWrap: 'nowrap', marginBottom: '8px' } }, parts.map(p =>
      h('div', { style: { flex: p.bits + ' 1 0', minWidth: '52px', border: '1px solid ' + p.col, borderRadius: '6px',
        padding: '4px', textAlign: 'center', background: p.col + '22' } },
      h('div', { style: { fontSize: '11px', color: p.col, fontWeight: 700 } }, `${p.label} (${p.bits} bits)`),
      h('div', { class: 'mono', style: { fontSize: '12px' } }, String(p.val) + ' = ' + hx(p.val))))
      .concat([h('span', { class: 'mut', style: { fontSize: '11px', alignSelf: 'center', whiteSpace: 'nowrap' } }, hiBits + '-bit VA')]));
  }

  function walkDiagram(sc, r, upto) {
    const L = sc.levels.length, cw = 150, gap = 48, x0 = 110, W = x0 + (L + 1) * (cw + gap) + 10, H = 230;
    const D = OS.Diagram(W, H, { minWidth: 640 });
    D.node({ id: 'cr3', x: 10, y: 92, w: 72, h: 46, label: 'CR3', sub: 'top table', fill: '#2a2140', cls: upto >= 1 ? 'lit' : '',
      help: 'CR3 holds the physical address of the top-level table of the running process. A context switch reloads it.' });
    let prev = 'cr3';
    for (let i = 0; i < L; i++) {
      const x = x0 + i * (cw + gap), st = r.steps[i], reached = upto >= i + 1 && st;
      const g = D.node({ id: 't' + i, x, y: 40, w: cw, h: 150, rx: 6, fill: '#141c2e', stroke: LCOL[i], cls: reached ? 'lit' : (upto > 0 && !st ? 'dim' : ''),
        label: sc.levelNames[i], sub: `${Math.pow(2, sc.levels[i])} entries × ${sc.pteBytes} B`,
        help: `A ${sc.levelNames[i]}: one page-sized table of ${Math.pow(2, sc.levels[i])} entries. The ${sc.levels[i]}-bit index picks one entry.` });
      // the selected entry, drawn inside the table (decoration only)
      const ey = 120;
      g.append(
        OS.s('rect', { x: x + 8, y: ey, width: cw - 16, height: 24, rx: 3, fill: reached ? (st.present ? '#1f4f3f' : '#5a1f2a') : '#222c44' }),
        OS.s('text', { x: x + cw / 2, y: ey + 16, 'text-anchor': 'middle', 'font-size': 11, fill: '#e6ebf5', class: 'mono' },
          reached ? `[${r.idx[i]}] ${st.present ? 'present' : 'NOT present'}` : `[${r.idx[i]}]`));
      const [ax, ay] = prev === 'cr3' ? [82, 115] : [x - gap, 132];
      D.wire({ id: 'w' + i, a: prev, b: 't' + i, pts: prev === 'cr3' ? [[ax, ay], [x, ay]] : [[ax, ay], [x - gap / 2, ay], [x - gap / 2, 80], [x, 80]],
        color: reached ? LCOL[i] : '#3a4a6e', width: 2.5 });
      prev = 't' + i;
    }
    const xf = x0 + L * (cw + gap), done = upto > L;
    D.node({ id: 'page', x: xf, y: 40, w: cw, h: 150, rx: 6, fill: done && r.present ? '#1f4f3f' : done ? '#5a1f2a' : '#141c2e',
      cls: done ? 'lit' : '', label: done ? (r.present ? 'physical page' : 'page fault') : 'physical page',
      sub: done && r.present ? `frame ${hx(r.frame)} + offset ${hx(r.off)}` : done ? 'trap to the kernel' : '',
      help: 'The data page itself. Physical address = frame number × page size + offset.' });
    if (r.present || !done) {
      D.wire({ id: 'wp', a: prev, b: 'page', pts: [[xf - gap, 132], [xf - gap / 2, 132], [xf - gap / 2, 80], [xf, 80]],
        color: done ? '#38c793' : '#3a4a6e', width: 2.5 });
    }
    D.text(10, 22, 'Each arrow is one memory read during the walk (without a TLB hit).', { fill: '#93a0bd' });
    return D.svg;
  }

  function costBox(sc, key) {
    const vpns = LAYOUT[key].pages.map(p => p[0]);
    const flat = LG.flatTableBytes(sc), ml = LG.multiLevelBytes(sc, vpns);
    const rows = sc.levels.map((b, i) => [sc.levelNames[i], ml.tables[i], LG.fmtBytes(ml.tables[i] * Math.pow(2, b) * sc.pteBytes)]);
    return h('div', { class: 'box', style: { flex: '1 1 320px' } },
      h('h5', null, `Memory for the page tables of this process (${vpns.length} pages in use)`),
      OS.table(['level', 'tables needed', 'size'], rows.concat([['total multi-level', '', LG.fmtBytes(ml.bytes)],
        ['one flat table', '1', LG.fmtBytes(flat)]]), (ri, ci) => ri >= rows.length && ci === 2 ? (ri === rows.length ? 'hit' : 'miss') : ''),
      h('p', { class: 'mut', style: { fontSize: '12px' } }, 'A flat table needs one entry for every virtual page, used or not. ' +
        'The multi-level table only allocates the lower tables that cover pages in use; empty regions are one ' +
        '"not present" entry higher up.'));
  }

  function pagesBox(key, r) {
    return h('div', { class: 'box', style: { flex: '1 1 220px' } }, h('h5', null, 'Mapped pages (VPN → frame)'),
      OS.table(['VPN', 'region', 'frame'], LAYOUT[key].pages.map(([v, n], i) => [hx(v), n, hx(0x120 + i * 7)]),
        (ri) => LAYOUT[key].pages[ri][0] === r.vpn ? 'hit' : ''));
  }

  // ---- registration ----------------------------------------------------------------------------------------
  OS.register({
    id: 'pagetables', cat: 'memory', after: 'paging', icon: '🌳', title: 'Multi-level page tables: the page walk',
    desc: 'Split a virtual address into one index per level, walk the tables from CR3 down to the page, and see why a ' +
      'tree of small tables uses far less memory than one flat table.',
    tags: 'multi-level page table page walk page directory pml4 cr3 x86-64 x86 index offset sparse address space tlb',
    source: 'OSTEP ch. 20 "Paging: Smaller Tables"; CS:APP §9.6.3 (multi-level page tables) and §9.7 (Core i7/Linux)',
    theory: '<p>A flat page table needs one entry per virtual page. With 32-bit addresses and 4 KiB pages that is 2<sup>20</sup> ' +
      'entries × 4 B = 4 MiB <i>per process</i>; with 48-bit x86-64 addresses it would be 512 GiB. But a process uses only ' +
      'a few regions (code, heap, stack) of its huge address space.</p><p>A <b>multi-level</b> table is a tree. The virtual ' +
      'page number is cut into one index per level. CR3 points to the top table; each entry points to a table of the next ' +
      'level, and the last level gives the frame. If a whole region is unused, its entry in an upper table is simply ' +
      '<b>not present</b> and no lower table exists. Every table is exactly one page, which also makes them easy to allocate.</p>' +
      '<p>The price: a walk costs one memory read per level (4 on x86-64) before the data itself, which is why the ' +
      '<b>TLB</b> caches translations. See the sim <a href="#/paging">Virtual memory: paging, page table &amp; TLB</a> for ' +
      'single-level translation and the TLB.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      let key = 'x86_32';
      const schSel = OS.select(Object.entries(LG.PT_SCHEMES).map(([k, v]) => [k, v.name]), key, () => { key = schSel.value; preset(0); });
      const vaIn = OS.input('', { style: { width: '150px' }, class: 'mono' });
      const preSel = h('select', { onchange: () => preset(+preSel.value) });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' },
        OS.field('address format', schSel, 'How many levels and how many bits per index'),
        OS.field('example', preSel, 'Pick an address in the code, heap or stack of this process, or an unmapped one'),
        OS.field('virtual address', vaIn, 'Any virtual address in hexadecimal, e.g. 0x08048A3C'),
        OS.btn('Translate', 'Walk the page tables for this address, one level per step', gen, 'primary')),
      h('div', { class: 'group' }, h('a', { href: '#/paging', class: 'btn', 'data-help': 'Open the single-level paging and TLB simulation' },
        '← single-level paging & TLB')));
      let sc, r, err = '';
      function preset(i) {
        clear(preSel);
        LAYOUT[key].vas.forEach(([v, n], k) => preSel.append(h('option', { value: k }, `${n}: ${v}`)));
        preSel.value = i; vaIn.value = LAYOUT[key].vas[i][0]; gen();
      }
      function gen() {
        sc = LG.PT_SCHEMES[key]; err = '';
        let va;
        try { va = BigInt(vaIn.value.trim()); } catch (e) { va = null; }
        if (va == null || va < 0n || va >= (1n << BigInt(sc.vaBits))) {
          err = `Not a valid ${sc.vaBits}-bit address; using 0.`; va = 0n;
        }
        r = LG.pageWalk(sc, va, mappedOf(key));
        P.load(Array.from({ length: sc.levels.length + 2 }, (_, k) => ({ k })));
      }
      function rf(f) {
        clear(L.stage);
        L.stage.append(bitsBar(sc, r), h('div', { class: 'dscroll' }, walkDiagram(sc, r, f.k)),
          h('div', { class: 'row', style: { marginTop: '10px', alignItems: 'flex-start' } }, costBox(sc, key), pagesBox(key, r)));
        const n = sc.levels.length;
        let title, text;
        if (f.k === 0) {
          title = 'Split the address';
          text = `The ${sc.vaBits}-bit address is cut into ${n} indexes of ${sc.levels.join(' + ')} bits and a ${sc.offBits}-bit ` +
            `offset (pages of ${Math.pow(2, sc.offBits)} B). VPN = ${hx(r.vpn)}.`;
        } else if (f.k <= n) {
          const st = r.steps[f.k - 1];
          if (!st) { title = 'Walk stopped'; text = 'An upper level was not present, so this level is never read.'; }
          else {
            title = `Level ${f.k}: ${sc.levelNames[f.k - 1]}`;
            text = `${f.k === 1 ? 'CR3 gives the address of the top table.' : 'The previous entry gave the address of this table.'} ` +
              `Index ${st.index} selects entry [${st.index}] (memory read #${f.k}). ` +
              (st.present ? (f.k < n ? 'It is present and points to the next table.' : 'It is present and holds the frame number.')
                : '<b>Not present</b>: no table exists below it, so the walk stops here and the CPU raises a <b>page fault</b>.');
          }
        } else if (r.present) {
          title = 'Physical address';
          text = `Frame ${hx(r.frame)} × ${Math.pow(2, sc.offBits)} + offset ${hx(r.off)} = <b>${hx(r.pa)}</b>. ` +
            `That took ${n} reads of page tables plus 1 read of the data: ${r.memAccesses} memory accesses. A TLB hit skips the ${n} table reads.`;
        } else {
          title = 'Page fault';
          text = `The walk stopped at level ${r.steps.length}. The kernel decides: a valid address not yet loaded (allocate or read ` +
            'the page, then retry) or an invalid one (<b>segmentation fault</b>).';
        }
        OS.msg(L.explain, title, text + (err ? '<br><br><b>' + err + '</b>' : ''));
      }
      preset(0);
    }
  });
})();
