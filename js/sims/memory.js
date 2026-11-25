/* memory.js — malloc allocator, paging & TLB, page replacement, pointer lifetimes */
(function () {
  'use strict';
  const { h, s, clear, hex, bin } = OS;

  // ================= malloc =================
  OS.register({ id: 'malloc', cat: 'memory', featured: true, icon: '🧰', title: 'malloc & free: a heap allocator', desc: 'An implicit free list with 8-byte headers: first fit, next fit, best fit, splitting, coalescing, sbrk when the heap is full, and fragmentation measured live.', tags: 'malloc free heap allocator first fit best fit next fit header coalescing fragmentation sbrk brk',
    theory: '<p>malloc manages a region of the heap obtained from the kernel with <code>sbrk</code>/<code>brk</code> (or <code>mmap</code> for big blocks). Each block starts with a <b>header</b> holding its size and an allocated bit (the low bit is free because sizes are multiples of 8).</p><p><b>First fit</b> takes the first free block large enough; <b>next fit</b> continues from where the last search stopped; <b>best fit</b> takes the smallest block that fits (less waste, slower search). A block bigger than needed is <b>split</b>. On free, adjacent free blocks are <b>coalesced</b> so that large requests can still succeed.</p><p><b>Internal fragmentation</b>: wasted bytes inside allocated blocks (header + rounding). <b>External fragmentation</b>: enough free bytes in total, but no single free block is large enough.</p><p>malloc is a <i>library function</i> (libc), not a system call. It only calls the kernel (sbrk) when it needs more heap.</p>',
    mount(el) {
      const L = OS.layout(el, this); const HDR = 8, ALIGN = 8, INIT = 128, MAXH = 384;
      let policy = 'first', ops = 'a=malloc(20)\nb=malloc(40)\nc=malloc(12)\nfree(b)\nd=malloc(16)\ne=malloc(30)\nfree(a)\nfree(c)\nf=malloc(60)\ng=malloc(100)';
      const ta = h('textarea', { class: 'code', style: { minHeight: '210px', width: '200px' } }); ta.value = ops;
      const pSel = OS.select([['first', 'first fit'], ['next', 'next fit'], ['best', 'best fit'], ['worst', 'worst fit']], 'first', () => { policy = pSel.value; gen(); });
      const P = OS.Player(L.controls, { render: rf });
      const qIn = OS.input('24', { style: { width: '60px' } });
      L.controls.append(h('div', { class: 'group' }, OS.field('policy', pSel, 'How malloc chooses a free block'), OS.btn('Replay script', 'Run the script on the left from an empty heap', gen, 'primary')), h('div', { class: 'group' }, OS.field('malloc(', qIn), OS.btn('add malloc', 'Append a malloc of this size to the script and replay', () => { const used = new Set(ta.value.match(/^\w+(?==)/gm) || []); let n = 'p'; for (const c of 'abcdefghijklmnopqrstuvwxyz') if (!used.has(c)) { n = c; break; } ta.value += `\n${n}=malloc(${+qIn.value || 1})`; gen(true); })));
      const live = h('div', { class: 'row' });
      function gen(toEnd) {
        let heap = [{ start: 0, size: INIT, free: true }], brk = INIT, rover = 0, sbrks = 0; const vars = {}; const frames = [];
        const snap = (msg, hl, extra) => frames.push(Object.assign({ heap: JSON.parse(JSON.stringify(heap)), brk, msg, hl, vars: Object.assign({}, vars), sbrks }, extra || {}));
        snap(`Empty heap: malloc obtained ${INIT} bytes with sbrk(${INIT}). It is one big free block.`);
        ta.value.split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
          let m;
          if ((m = line.match(/^(\w+)\s*=\s*malloc\((\d+)\)/))) {
            const name = m[1], req = +m[2], need = Math.ceil((req + HDR) / ALIGN) * ALIGN;
            const cand = heap.map((b, i) => [b, i]).filter(([b]) => b.free && b.size >= need);
            let pick = null, scanned = [];
            if (policy === 'first') { for (const [b, i] of heap.map((b, i) => [b, i])) { scanned.push(i); if (b.free && b.size >= need) { pick = i; break; } } }
            else if (policy === 'next') { const n = heap.length; let st = heap.findIndex(b => b.start >= rover); if (st < 0) st = 0; for (let k = 0; k < n; k++) { const i = (st + k) % n; scanned.push(i); if (heap[i].free && heap[i].size >= need) { pick = i; break; } } }
            else { scanned = heap.map((_, i) => i); if (cand.length) pick = cand.reduce((a, c) => (policy === 'best' ? c[0].size < a[0].size : c[0].size > a[0].size) ? c : a)[1]; }
            snap(`<b>${line}</b>: request ${req} B + ${HDR} B header, rounded to a multiple of ${ALIGN} → block of <b>${need} B</b>. ${policy} fit scans the blocks: ${scanned.map(i => heap[i].start).join(', ')}.`, { scan: scanned, pick, need });
            if (pick == null) {
              const last = heap[heap.length - 1]; const extend = need - (last.free ? last.size : 0); const inc = Math.ceil(extend / 64) * 64;
              if (brk + inc > MAXH) { snap(`No free block is large enough and sbrk would exceed the heap limit: <b>malloc returns NULL</b>. Always check the return value of malloc!`, { fail: true }); vars[name] = null; return; }
              brk += inc; sbrks++;
              if (last.free) last.size += inc; else heap.push({ start: brk - inc, size: inc, free: true });
              pick = heap.length - 1;
              snap(`No free block fits. malloc asks the <b>kernel</b> for more memory: <code>sbrk(${inc})</code> moves the program break from ${brk - inc} to ${brk}. This is the only moment malloc makes a system call.`, { sbrk: true });
            }
            const b = heap[pick];
            if (b.size - need >= HDR + ALIGN) { heap.splice(pick + 1, 0, { start: b.start + need, size: b.size - need, free: true }); b.size = need; }
            b.free = false; b.name = name; b.req = req; rover = b.start + b.size; vars[name] = b.start + HDR;
            snap(`Block at ${b.start} is now allocated (${b.size} B${b.size > need ? `, the remainder was too small to split, ${b.size - need} B extra` : ''}). The header stores size ${b.size} | alloc bit 1 = 0x${hex(b.size | 1)}. malloc returns the address <b>after</b> the header: ${name} = heap+${b.start + HDR}. Internal waste: ${b.size - req} B.`, { pick });
          } else if ((m = line.match(/^free\((\w+)\)/))) {
            const name = m[1]; const i = heap.findIndex(b => !b.free && b.name === name);
            if (i < 0) { snap(`<b>${line}</b>: ${name} is not an allocated block! ${vars[name] === undefined ? 'It was never allocated.' : 'It was already freed: <b>double free</b> → undefined behaviour (glibc aborts with "free(): double free detected").'}`, { fail: true }); return; }
            heap[i].free = true; delete heap[i].name;
            snap(`<b>${line}</b>: the alloc bit in the header at ${heap[i].start} is cleared. Note: ${name} still holds the address ${vars[name]}: it is now a <b>dangling pointer</b>.`, { pick: i });
            let merged = [];
            if (heap[i + 1] && heap[i + 1].free) { merged.push('next'); heap[i].size += heap[i + 1].size; heap.splice(i + 1, 1); }
            if (heap[i - 1] && heap[i - 1].free) { merged.push('previous'); heap[i - 1].size += heap[i].size; heap.splice(i, 1); }
            if (merged.length) snap(`<b>Coalescing</b> with the ${merged.join(' and ')} free block(s): one larger free block avoids external fragmentation.`, { pick: merged.includes('previous') ? i - 1 : i });
          }
        });
        P.load(frames, toEnd ? frames.length - 1 : 0);
      }
      function rf(f) {
        clear(L.stage);
        const W = 900, scale = W / MAXH;
        const sv = s('svg', { viewBox: `0 0 ${W + 20} 150`, style: { width: '100%', background: '#0c111c', borderRadius: '8px' } });
        f.heap.forEach((b, i) => {
          const x = 10 + b.start * scale, w = b.size * scale; const hl = f.hl && (f.hl.pick === i), sc = f.hl && f.hl.scan && f.hl.scan.includes(i);
          const col = b.free ? '#1d3b2c' : OS.palette[(b.name.charCodeAt(0) - 97) % 12];
          sv.append(s('rect', { x, y: 30, width: w - 1, height: 70, fill: col, stroke: hl ? '#ffc145' : sc ? '#7fb0ff' : '#0008', 'stroke-width': hl ? 3 : sc ? 2 : 1, rx: 3 }));
          sv.append(s('rect', { x, y: 30, width: HDR * scale - 1, height: 70, fill: '#00000066' }));
          if (!b.free && b.req != null) { const used = (HDR + b.req) * scale; sv.append(s('rect', { x: x + used, y: 30, width: Math.max(0, w - used - 1), height: 70, fill: 'url(#hatch)' })); }
          sv.append(s('text', { x: x + w / 2, y: 62, 'text-anchor': 'middle', fill: '#fff', 'font-size': 12, 'font-weight': 700 }, b.free ? 'free' : b.name), s('text', { x: x + w / 2, y: 80, 'text-anchor': 'middle', fill: '#ffffffaa', 'font-size': 10, class: 'mono' }, b.size + 'B'), s('text', { x: x + 2, y: 116, fill: '#8fa3c9', 'font-size': 9, class: 'mono' }, b.start));
        });
        sv.prepend(s('defs', null, s('pattern', { id: 'hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, s('rect', { width: 3, height: 6, fill: '#00000077' }))));
        const bx = 10 + f.brk * scale; sv.append(s('line', { x1: bx, y1: 18, x2: bx, y2: 112, stroke: '#ffc145', 'stroke-width': 2, 'stroke-dasharray': '4 3' }), s('text', { x: bx > W - 80 ? bx - 4 : bx + 4, y: 16, fill: '#ffc145', 'font-size': 11, 'text-anchor': bx > W - 80 ? 'end' : 'start' }, 'brk = ' + f.brk), s('text', { x: 10, y: 16, fill: '#8fa3c9', 'font-size': 11 }, 'heap start'), s('rect', { x: bx, y: 30, width: Math.max(0, W + 10 - bx), height: 70, fill: '#141b2b' }), (W + 10 - bx > 120 ? s('text', { x: (bx + W) / 2, y: 70, fill: '#4a5675', 'text-anchor': 'middle', 'font-size': 11 }, 'unmapped (needs sbrk)') : null));
        sv.append(s('text', { x: 10, y: 140, fill: '#8fa3c9', 'font-size': 10 }, 'dark strip = 8-byte header · hatched = internal fragmentation (padding inside the block) · blue outline = blocks scanned · yellow = chosen'));
        const free = f.heap.filter(b => b.free), freeT = free.reduce((a, b) => a + b.size, 0), big = Math.max(0, ...free.map(b => b.size)), alloc = f.heap.filter(b => !b.free), inner = alloc.reduce((a, b) => a + b.size - b.req, 0), used = alloc.reduce((a, b) => a + b.req, 0);
        L.stage.append(h('div', { class: 'row' }, ta, h('div', { style: { flex: 1, minWidth: '600px' } }, sv,
          h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'pill' }, `heap size ${f.brk} B (${f.sbrks} sbrk call${f.sbrks === 1 ? '' : 's'} after the first)`), h('span', { class: 'pill' }, `payload ${used} B`), h('span', { class: 'pill' }, `internal frag. ${inner} B`), h('span', { class: 'pill' }, `free ${freeT} B in ${free.length} block(s)`), h('span', { class: 'pill' }, `largest free ${big} B`), h('span', { class: 'pill' }, `external frag. ${freeT ? Math.round(100 * (1 - big / freeT)) : 0}%`)),
          h('div', { class: 'row', style: { marginTop: '8px' } }, h('div', { class: 'box' }, h('h5', null, 'Pointers held by the program'), OS.table(['var', 'address', 'state'], Object.entries(f.vars).map(([k, v]) => [k, v == null ? 'NULL' : 'heap+' + v, v == null ? 'malloc failed' : f.heap.some(b => !b.free && b.name === k) ? 'valid' : 'dangling (freed)']), (ri, ci, c) => c === 'valid' ? 'hit' : /dangling|failed/.test(c) ? 'miss' : '')), h('div', { class: 'box' }, h('h5', null, 'Block list (headers)'), OS.table(['start', 'header', 'size', 'alloc'], f.heap.map(b => [b.start, '0x' + hex(b.size | (b.free ? 0 : 1), 3), b.size, b.free ? 0 : 1])))))));
        OS.msg(L.explain, 'Heap allocator', f.msg);
      }
      gen();
    } });

  // ================= Paging & TLB =================
  OS.register({ id: 'paging', cat: 'memory', featured: true, icon: '🗺️', title: 'Virtual memory: paging, page table & TLB', desc: 'Translate virtual addresses step by step: split into page number and offset, check the TLB, walk the page table, handle page faults, and see the physical frame.', tags: 'virtual memory paging page table tlb page fault mmu frame translation present bit',
    theory: '<p>Every process sees its own <b>virtual address space</b>. The MMU translates each address: <b>virtual page number (VPN) | offset</b>. The page table maps VPN → physical frame number (PFN) with permission bits (present, writable, user).</p><p>Walking the page table costs memory accesses, so recent translations are cached in the <b>TLB</b>. A TLB hit translates in ~1 cycle.</p><p>If the present bit is 0, the MMU raises a <b>page fault</b>: the kernel loads the page from disk (or allocates a zero page), updates the table, and restarts the instruction. An access outside any mapping is a <b>segmentation fault</b>.</p><p>Here: 16-bit virtual addresses, 256-byte pages → 8-bit VPN, 8-bit offset, 8 physical frames. Linux x86-64 uses 4 KiB pages and a 4-level table.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const seqIn = OS.input('0x0234 0x0250 0x1A10 0x0204 0x3388 0x1AFF 0x5000 0x2004 0x0010', { style: { width: '420px' } });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' }, OS.field('virtual addresses', seqIn, 'Hex 16-bit addresses separated by spaces'), OS.btn('Translate', 'Replay the translations', gen, 'primary')));
      function gen() {
        const PT = { 0x00: { p: 1, f: 3, w: 0, n: 'text' }, 0x01: { p: 0, f: null, w: 0, n: 'text' }, 0x02: { p: 1, f: 5, w: 1, n: 'data' }, 0x1A: { p: 0, f: null, w: 1, n: 'heap' }, 0x33: { p: 1, f: 1, w: 1, n: 'stack' }, 0x20: { p: 0, f: null, w: 1, n: 'heap' } };
        const usedF = new Set([3, 5, 1]); const TLB = []; const frames = []; let hits = 0, faults = 0, cnt = 0;
        const snap = (o) => frames.push(Object.assign({ PT: JSON.parse(JSON.stringify(PT)), TLB: JSON.parse(JSON.stringify(TLB)), hits, faults, cnt }, o));
        snap({ msg: 'Initial state: some pages are present in physical memory, others are on disk (present = 0). The TLB is empty.' });
        seqIn.value.trim().split(/\s+/).forEach(t => {
          const va = parseInt(t, 16) & 0xFFFF, vpn = va >> 8, off = va & 255; cnt++;
          snap({ va, vpn, off, stage: 'split', msg: `VA 0x${hex(va, 4)} = <code>${bin(vpn, 8)} | ${bin(off, 8)}</code>: VPN = 0x${hex(vpn)}, offset = 0x${hex(off)} (the offset is copied unchanged).` });
          const te = TLB.find(e => e.vpn === vpn);
          if (te) { hits++; te.t = cnt; const pa = (te.f << 8) | off; snap({ va, vpn, off, stage: 'tlbhit', pfn: te.f, pa, msg: `<b style="color:#38e08a">TLB hit</b>: VPN 0x${hex(vpn)} → frame ${te.f} found without touching the page table. PA = frame ${te.f} × 256 + 0x${hex(off)} = <b>0x${hex(pa, 4)}</b>.` }); return; }
          snap({ va, vpn, off, stage: 'tlbmiss', msg: `<b style="color:#ff5d6c">TLB miss</b>: the MMU walks the page table in memory (entry ${vpn}).` });
          const pte = PT[vpn];
          if (!pte) { faults++; snap({ va, vpn, off, stage: 'segv', msg: `No mapping for VPN 0x${hex(vpn)}: this address is not part of any segment. The kernel sends <b>SIGSEGV</b> → "Segmentation fault (core dumped)".` }); return; }
          if (!pte.p) {
            faults++; let f = [0, 1, 2, 3, 4, 5, 6, 7].find(x => !usedF.has(x)); let ev = '';
            if (f == null) { const vk = Object.keys(PT).find(k => PT[k].p && +k !== vpn); f = PT[vk].f; PT[vk].p = 0; PT[vk].f = null; ev = ` No free frame: page 0x${hex(+vk)} is evicted to disk.`; const ti = TLB.findIndex(e => e.vpn === +vk); if (ti >= 0) TLB.splice(ti, 1); }
            snap({ va, vpn, off, stage: 'fault', msg: `<b>Page fault</b>: present bit = 0. The CPU traps into the kernel, which finds the page on disk (${pte.n}), picks a free frame (${f}),${ev} reads the page (≈ ms!), updates the PTE, then restarts the instruction.` });
            usedF.add(f); pte.p = 1; pte.f = f;
          }
          if (TLB.length >= 4) { const o = TLB.reduce((a, e, i) => e.t < TLB[a].t ? i : a, 0); TLB.splice(o, 1); }
          TLB.push({ vpn, f: pte.f, t: cnt });
          const pa = (pte.f << 8) | off;
          snap({ va, vpn, off, stage: 'walk', pfn: pte.f, pa, msg: `PTE[0x${hex(vpn)}] = present, frame ${pte.f}. The translation is inserted in the TLB (LRU replacement, 4 entries). PA = <b>0x${hex(pa, 4)}</b>.` });
        });
        P.load(frames);
      }
      function rf(f) {
        clear(L.stage);
        const stageCol = { tlbhit: '#38e08a', walk: '#4f8cff', fault: '#ffc145', segv: '#ff5d6c', tlbmiss: '#ff9f43', split: '#c77dff' }[f.stage] || '#8fa3c9';
        if (f.va != null) L.stage.append(h('div', { class: 'row', style: { alignItems: 'center', marginBottom: '10px', gap: '14px' } }, h('div', { class: 'box' }, h('h5', null, 'Virtual address'), h('div', { class: 'mono', style: { fontSize: '18px' } }, h('span', { style: { background: '#6a3fa0', padding: '2px 6px', borderRadius: '4px' } }, 'VPN ' + hex(f.vpn)), ' ', h('span', { style: { background: '#1f6a48', padding: '2px 6px', borderRadius: '4px' } }, 'off ' + hex(f.off)))), h('div', { style: { fontSize: '26px', color: stageCol } }, '→'), h('div', { class: 'box', style: { borderColor: stageCol } }, h('h5', null, 'MMU'), h('div', { style: { color: stageCol, fontWeight: 700 } }, { split: 'split address', tlbhit: 'TLB HIT', tlbmiss: 'TLB miss → page walk', fault: 'PAGE FAULT → kernel', walk: 'translated', segv: 'SEGFAULT' }[f.stage])), h('div', { style: { fontSize: '26px', color: stageCol } }, '→'), h('div', { class: 'box' }, h('h5', null, 'Physical address'), h('div', { class: 'mono', style: { fontSize: '18px' } }, f.pa != null ? [h('span', { style: { background: '#2a4c99', padding: '2px 6px', borderRadius: '4px' } }, 'frame ' + f.pfn), ' ', h('span', { style: { background: '#1f6a48', padding: '2px 6px', borderRadius: '4px' } }, 'off ' + hex(f.off)), '  = 0x' + hex(f.pa, 4)] : '—'))));
        const pt = OS.table(['VPN', 'segment', 'present', 'frame', 'writable'], Object.keys(f.PT).map(Number).sort((a, b) => a - b).map(k => ['0x' + hex(k), f.PT[k].n, f.PT[k].p, f.PT[k].f == null ? 'disk' : f.PT[k].f, f.PT[k].w ? 'rw' : 'r-']), (ri) => { const k = Object.keys(f.PT).map(Number).sort((a, b) => a - b)[ri]; return k === f.vpn ? (f.stage === 'fault' ? 'miss' : 'hi') : ''; });
        const tlb = OS.table(['VPN', 'frame'], f.TLB.map(e => ['0x' + hex(e.vpn), e.f]).concat(Array.from({ length: 4 - f.TLB.length }, () => ['—', '—'])), (ri) => f.TLB[ri] && f.TLB[ri].vpn === f.vpn && f.stage === 'tlbhit' ? 'hit' : '');
        const ram = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, 90px)', gap: '4px' } }); for (let i = 0; i < 8; i++) { const owner = Object.keys(f.PT).find(k => f.PT[k].p && f.PT[k].f === i); ram.append(h('div', { class: 'mono', style: { padding: '8px', borderRadius: '6px', textAlign: 'center', fontSize: '12px', background: owner ? (i === f.pfn ? '#7a6a1c' : '#22365e') : '#161d2c', border: i === f.pfn ? '2px solid #ffc145' : '1px solid var(--line)' } }, 'frame ' + i, h('br'), owner ? 'VPN 0x' + hex(+owner) : 'free')); }
        L.stage.append(h('div', { class: 'row' }, h('div', { class: 'box' }, h('h5', null, 'TLB (4 entries)'), tlb), h('div', { class: 'box' }, h('h5', null, 'Page table of the process'), pt), h('div', { class: 'box' }, h('h5', null, 'Physical memory (8 frames × 256 B)'), ram)), h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'pill hit' }, 'TLB hits ' + f.hits), h('span', { class: 'pill miss' }, 'faults ' + f.faults), h('span', { class: 'pill' }, 'accesses ' + f.cnt)));
        OS.msg(L.explain, f.va != null ? 'VA 0x' + hex(f.va, 4) : 'Paging', f.msg);
      }
      gen();
    } });

  // ================= Page replacement =================
  OS.register({ id: 'pagerepl', cat: 'memory', icon: '🔄', title: 'Page replacement: FIFO, LRU, OPT, Clock', desc: 'Run a reference string against a few frames and compare algorithms side by side: hits, faults, the victim chosen each time, and Belady\'s anomaly.', tags: 'page replacement fifo lru optimal clock second chance belady anomaly working set thrashing',
    theory: '<p>When memory is full and a page fault occurs, the kernel must evict a page. <b>OPT</b> (Belady) evicts the page used farthest in the future: optimal but impossible in practice (it is the benchmark). <b>FIFO</b> evicts the oldest loaded page; it can suffer <b>Belady\'s anomaly</b> (more frames → more faults: try 1 2 3 4 1 2 5 1 2 3 4 5 with 3 then 4 frames). <b>LRU</b> evicts the least recently used page. <b>Clock</b> (second chance) approximates LRU with one reference bit per page, which the hardware sets on access; Linux uses a variant with active/inactive lists.</p><p>If the working set of the processes does not fit in memory, the system spends its time paging: <b>thrashing</b>.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const refIn = OS.input('7 0 1 2 0 3 0 4 2 3 0 3 2 1 2 0 1 7 0 1', { style: { width: '340px' } });
      const nIn = OS.input('3', { type: 'number', min: 1, max: 7, style: { width: '50px' } });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' }, OS.field('references', refIn, 'Sequence of page numbers accessed'), OS.field('frames', nIn), OS.btn('Simulate', 'Run all four algorithms', gen, 'primary'), OS.btn('Belady example', 'Load the classic reference string where FIFO gets worse with more frames', () => { refIn.value = '1 2 3 4 1 2 5 1 2 3 4 5'; gen(); })));
      const ALG = ['FIFO', 'LRU', 'OPT', 'Clock'];
      function sim(alg, refs, n) {
        let fr = [], meta = {}, hand = 0, out = [];
        refs.forEach((p, t) => {
          let hit = fr.includes(p), victim = null;
          if (hit) { if (alg === 'LRU') meta[p] = t; if (alg === 'Clock') meta[p] = 1; }
          else {
            if (fr.length < n) { fr.push(p); }
            else {
              let vi;
              if (alg === 'FIFO') vi = fr.reduce((a, q, i) => meta[q] < meta[fr[a]] ? i : a, 0);
              else if (alg === 'LRU') vi = fr.reduce((a, q, i) => meta[q] < meta[fr[a]] ? i : a, 0);
              else if (alg === 'OPT') { const nxt = q => { const k = refs.indexOf(q, t + 1); return k < 0 ? 1e9 : k; }; vi = fr.reduce((a, q, i) => nxt(q) > nxt(fr[a]) ? i : a, 0); }
              else { while (meta[fr[hand]]) { meta[fr[hand]] = 0; hand = (hand + 1) % n; } vi = hand; hand = (hand + 1) % n; }
              victim = fr[vi]; delete meta[victim]; fr[vi] = p;
            }
            meta[p] = alg === 'Clock' ? 1 : t;
          }
          out.push({ fr: fr.slice(), hit, victim, bits: alg === 'Clock' ? fr.map(q => meta[q]) : null, hand });
        });
        return out;
      }
      let R = {};
      function gen() { const refs = refIn.value.trim().split(/[\s,]+/).map(Number); const n = Math.max(1, Math.min(7, +nIn.value)); R = { refs, n }; ALG.forEach(a => R[a] = sim(a, refs, n)); P.load(refs.map((_, t) => ({ t }))); }
      function rf(f) {
        clear(L.stage); const { refs, n } = R;
        ALG.forEach(a => {
          const t = h('table', { class: 'tbl', style: { marginBottom: '6px' } });
          t.append(h('tr', null, h('th', { style: { width: '60px' } }, a), refs.map((p, i) => h('th', { class: i === f.t ? 'hi' : '' }, p))));
          for (let r = 0; r < n; r++) t.append(h('tr', null, h('td', null, 'frame ' + r), refs.map((_, i) => { if (i > f.t) return h('td', null, ''); const st = R[a][i]; const v = st.fr[r]; const isNew = !st.hit && v === refs[i]; return h('td', { class: isNew ? 'miss' : '', style: { opacity: i === f.t ? 1 : .75 } }, v == null ? '' : String(v) + (st.bits ? (st.bits[r] ? '¹' : '⁰') : '')); })));
          t.append(h('tr', null, h('td', null, ''), refs.map((_, i) => i > f.t ? h('td', null, '') : h('td', { class: R[a][i].hit ? 'hit' : 'miss' }, R[a][i].hit ? 'hit' : 'F'))));
          const faults = R[a].slice(0, f.t + 1).filter(x => !x.hit).length;
          L.stage.append(h('div', { class: 'row', style: { alignItems: 'flex-start' } }, t, h('span', { class: 'pill' }, `${a}: ${faults} faults`)));
        });
        const cur = refs[f.t];
        OS.msg(L.explain, `Reference ${f.t + 1}: page ${cur}`, ALG.map(a => { const st = R[a][f.t]; return `<b>${a}</b>: ${st.hit ? 'hit' : st.victim != null ? `fault, evicts page ${st.victim}` + ({ FIFO: ' (loaded first)', LRU: ' (least recently used)', OPT: ' (used farthest in the future)', Clock: ' (first page with reference bit 0 under the hand)' }[a]) : 'fault, free frame used'}`; }).join('<br>') + '<br><br>In Clock, the small ¹/⁰ is the reference bit.');
      }
      gen();
    } });

  // ================= Pointer lifetimes =================
  OS.register({ id: 'pointers', cat: 'memory', icon: '🎯', title: 'Pointer lifetimes: stack vs heap vs static', desc: 'Step through classic C bugs: returning the address of a local, use after free, double free, memory leaks, and the correct versions. See which pointers are valid at every line.', tags: 'pointer dangling use after free double free memory leak valgrind stack heap static lifetime',
    theory: '<p><b>Storage duration</b>: local variables live on the stack until the function returns; malloc\'d memory lives on the heap until free; globals and static variables live for the whole program (.data/.bss).</p><p>Classic bugs: returning a pointer to a local (dangling as soon as the function returns), using memory after free, freeing twice, losing the last pointer to a heap block (a <b>leak</b>, reported by valgrind as "definitely lost"). The compiler warns about some of them (<code>-Wall</code>); <code>valgrind</code> and <code>-fsanitize=address</code> catch the rest at run time.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const progs = {
        'Return address of a local (BUG)': { code: ['char *greet() {', '    char buf[16] = "hello";', '    return buf;      // warning!', '}', 'int main() {', '    char *p = greet();', '    printf("%s", p); // ???', '}'], steps: [[4, 'main starts.', {}, ['main: p=?']], [5, 'main calls greet(): a new frame is pushed.', {}, ['main: p=?', 'greet: buf[16]']], [1, 'buf is a local array: 16 bytes inside greet\'s frame on the stack.', { buf: ['stack', 'valid'] }, ['main: p=?', 'greet: buf="hello"']], [2, 'return buf returns the ADDRESS of the array (arrays decay to pointers). gcc: "function returns address of local variable".', { buf: ['stack', 'valid'] }, ['main: p=?', 'greet: buf="hello"']], [5, 'greet\'s frame is popped. p now points into dead stack memory.', { p: ['stack (dead frame)', 'dangling'] }, ['main: p=0x7ffc..']], [6, 'printf itself pushes a frame on the same addresses and overwrites "hello": garbage or a crash. <b>Fix</b>: malloc the buffer, use a static buffer, or let the caller pass the buffer.', { p: ['stack (overwritten)', 'dangling'] }, ['main: p=0x7ffc..', 'printf frame (reuses the addresses!)']]] },
        'Correct: caller owns heap memory': { code: ['char *greet() {', '    char *buf = malloc(16);', '    if (buf == NULL) return NULL;', '    strcpy(buf, "hello");', '    return buf;', '}', 'int main() {', '    char *p = greet();', '    printf("%s", p);', '    free(p);', '    p = NULL;', '}'], steps: [[7, 'main calls greet.', {}, ['main: p=?', 'greet: buf=?']], [1, 'malloc returns a heap block. buf (on the stack) holds its address.', { heap16: ['heap', 'valid'] }, ['main: p=?', 'greet: buf=heap+8']], [2, 'Always check for NULL.', { heap16: ['heap', 'valid'] }, ['main: p=?', 'greet: buf=heap+8']], [3, 'The string is copied into the heap block.', { heap16: ['heap "hello"', 'valid'] }, ['main: p=?', 'greet: buf=heap+8']], [4, 'greet returns. buf disappears with the frame, but the heap block survives: its address is returned in rax.', { heap16: ['heap "hello"', 'valid'] }, ['main: p=?']], [8, 'p points to the heap: valid after greet returned.', { p: ['heap "hello"', 'valid'] }, ['main: p=heap+8']], [9, 'free gives the block back to malloc. p still holds the address (dangling).', { p: ['heap (freed)', 'dangling'] }, ['main: p=heap+8']], [10, 'Setting p = NULL makes any later misuse crash immediately instead of silently corrupting memory. valgrind: "All heap blocks were freed -- no leaks are possible".', { p: ['NULL', 'null'] }, ['main: p=NULL']]] },
        'Use after free & double free (BUG)': { code: ['int *a = malloc(4 * sizeof(int));', 'a[0] = 42;', 'free(a);', 'int *b = malloc(16);', 'a[0] = 7;        // use after free', 'printf("%d", b[0]);', 'free(a);         // double free'], steps: [[0, 'a points to a 16-byte heap block.', { a: ['heap block A', 'valid'] }, []], [1, 'a[0] = 42 writes into the block.', { a: ['heap block A [42]', 'valid'] }, []], [2, 'free(a): the block returns to the free list. a is dangling.', { a: ['freed block', 'dangling'] }, []], [3, 'malloc(16) is very likely to return THE SAME block (first fit, same size).', { a: ['block A = block B', 'dangling'], b: ['block B', 'valid'] }, []], [4, 'Writing through a modifies b\'s data! No crash, silent corruption. ASan: "heap-use-after-free".', { a: ['block B [7]', 'dangling'], b: ['block B [7]', 'valid'] }, []], [5, 'Prints 7, not what b\'s owner expected.', { a: ['block B', 'dangling'], b: ['block B [7]', 'valid'] }, []], [6, 'free(a) frees b\'s block (or the same block twice): glibc aborts "free(): double free detected in tcache 2".', { a: ['freed twice', 'dangling'], b: ['freed behind its back', 'dangling'] }, []]] },
        'Memory leak (BUG)': { code: ['for (int i = 0; i < 3; i++) {', '    char *line = malloc(100);', '    fgets(line, 100, stdin);', '    process(line);', '}                 // no free!'], steps: [[1, 'Iteration 0: block #0 allocated, line points to it.', { 'block#0': ['heap', 'valid'] }, []], [4, 'End of iteration: line goes out of scope. Nobody holds the address of block #0 anymore: it is LEAKED.', { 'block#0': ['heap', 'leaked'] }, []], [1, 'Iteration 1: block #1. #0 is still allocated and unreachable.', { 'block#0': ['heap', 'leaked'], 'block#1': ['heap', 'valid'] }, []], [4, 'Block #1 leaked too.', { 'block#0': ['heap', 'leaked'], 'block#1': ['heap', 'leaked'] }, []], [1, 'Iteration 2.', { 'block#0': ['heap', 'leaked'], 'block#1': ['heap', 'leaked'], 'block#2': ['heap', 'valid'] }, []], [4, 'End: 300 bytes lost. valgrind --leak-check=full: "300 bytes in 3 blocks are definitely lost". Fix: free(line) at the end of each iteration.', { 'block#0': ['heap', 'leaked'], 'block#1': ['heap', 'leaked'], 'block#2': ['heap', 'leaked'] }, []]] }
      };
      let pk = Object.keys(progs)[0];
      const sel = OS.select(Object.keys(progs), pk, () => { pk = sel.value; load(); });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' }, OS.field('scenario', sel)));
      function load() { P.load(progs[pk].steps.map(s2 => ({ line: s2[0], msg: s2[1], ptr: s2[2], stack: s2[3] }))); }
      function rf(f) {
        clear(L.stage); const pr = progs[pk];
        const st = h('div', { class: 'col', style: { minWidth: '220px' } }, h('h5', null, 'Stack frames'), f.stack.length ? f.stack.slice().reverse().map((x, i) => h('div', { class: 'box', style: { borderColor: i === 0 ? '#ffc145' : 'var(--line)' } }, h('span', { class: 'mono' }, x))) : h('div', { class: 'box' }, '(not shown)'));
        const pt = h('div', { class: 'col', style: { minWidth: '260px' } }, h('h5', null, 'Pointers / blocks'), OS.table(['name', 'points to', 'state'], Object.entries(f.ptr).map(([k, v]) => [k, v[0], v[1]]), (ri, ci, c) => c === 'valid' ? 'hit' : c === 'null' ? '' : /dangling|leaked/.test(c) ? 'miss' : ''));
        L.stage.append(h('div', { class: 'row' }, h('div', { class: 'asm', style: { minWidth: '320px' } }, pr.code.map((l, i) => h('div', { class: i === f.line ? 'cur' : '' }, l))), st, pt));
        OS.msg(L.explain, 'Line ' + (f.line + 1), f.msg);
      }
      load();
    } });
})();
