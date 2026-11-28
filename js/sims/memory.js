/* memory.js — paging & TLB, pointer lifetimes (malloc and page replacement are in js/views/) */
(function () {
  'use strict';
  const { h, s, clear, hex, bin } = OS;

  // ================= Paging & TLB =================
  OS.register({ id: 'paging',
    source: 'OSTEP ch. 18 "Paging: Introduction" and ch. 19 "Paging: Faster Translations (TLBs)"; CS:APP §9.6 "Address Translation"',
    cat: 'memory', featured: true, icon: '🗺️', title: 'Virtual memory: paging, page table & TLB', desc: 'Translate virtual addresses step by step: split into page number and offset, check the TLB, walk the page table, handle page faults, and see the physical frame.', tags: 'virtual memory paging page table tlb page fault mmu frame translation present bit',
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

  // ================= Pointer lifetimes =================
  OS.register({ id: 'pointers',
    source: 'CS:APP §9.11 "Common Memory-Related Bugs in C Programs"; OSTEP ch. 14 "Interlude: Memory API"; LINFO1252 Leçon 3',
    cat: 'memory', icon: '🎯', title: 'Pointer lifetimes: stack vs heap vs static', desc: 'Step through classic C bugs: returning the address of a local, use after free, double free, memory leaks, and the correct versions. See which pointers are valid at every line.', tags: 'pointer dangling use after free double free memory leak valgrind stack heap static lifetime',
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
