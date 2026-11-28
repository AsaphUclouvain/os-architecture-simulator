/* logic/malloc.js — the heap allocator of the malloc simulation (implicit free list, 8-byte headers), with no
   drawing code. OS.logic.mallocRun(script, policy) replays a script and returns one frame per event. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};
  const hex = (v, d) => (v >>> 0).toString(16).toUpperCase().padStart(d || 2, '0');

  LG.ALLOC = { HDR: 8, ALIGN: 8, INIT: 128, MAXH: 384, GROW: 64 };
  LG.blockSize = req => Math.ceil((req + LG.ALLOC.HDR) / LG.ALLOC.ALIGN) * LG.ALLOC.ALIGN;

  // Which block a policy chooses. Returns {pick, scanned} where pick is an index into heap or null.
  LG.findFit = function (heap, need, policy, rover) {
    const scanned = [];
    if (policy === 'first') {
      for (let i = 0; i < heap.length; i++) {
        scanned.push(i);
        if (heap[i].free && heap[i].size >= need) return { pick: i, scanned };
      }
      return { pick: null, scanned };
    }
    if (policy === 'next') {
      const n = heap.length;
      let st = heap.findIndex(b => b.start >= rover);
      if (st < 0) st = 0;
      for (let k = 0; k < n; k++) {
        const i = (st + k) % n;
        scanned.push(i);
        if (heap[i].free && heap[i].size >= need) return { pick: i, scanned };
      }
      return { pick: null, scanned };
    }
    // best / worst fit look at every block; ties keep the lowest address
    let pick = null;
    heap.forEach((b, i) => {
      scanned.push(i);
      if (!b.free || b.size < need) return;
      if (pick == null) { pick = i; return; }
      const better = policy === 'best' ? b.size < heap[pick].size : b.size > heap[pick].size;
      if (better) pick = i;
    });
    return { pick, scanned };
  };

  LG.mallocRun = function (script, policy) {
    const { HDR, ALIGN, INIT, MAXH, GROW } = LG.ALLOC;
    const heap = [{ start: 0, size: INIT, free: true }];
    const vars = {}, frames = [];
    let brk = INIT, rover = 0, sbrks = 0;
    const snap = (msg, hl, extra) => frames.push(Object.assign({
      heap: JSON.parse(JSON.stringify(heap)), brk, msg, hl, vars: Object.assign({}, vars), sbrks
    }, extra || {}));

    function doMalloc(line, name, req) {
      const need = LG.blockSize(req);
      let { pick, scanned } = LG.findFit(heap, need, policy, rover);
      snap(`<b>${line}</b>: request ${req} B + ${HDR} B header, rounded to a multiple of ${ALIGN} → block of ` +
        `<b>${need} B</b>. ${policy} fit scans the blocks: ${scanned.map(i => heap[i].start).join(', ')}.`,
      { scan: scanned, pick, need });
      if (pick == null) {
        const last = heap[heap.length - 1];
        const extend = need - (last.free ? last.size : 0);
        const inc = Math.ceil(extend / GROW) * GROW;
        if (brk + inc > MAXH) {
          snap('No free block is large enough and sbrk would exceed the heap limit: <b>malloc returns NULL</b>. ' +
            'Always check the return value of malloc!', { fail: true });
          vars[name] = null;
          return;
        }
        brk += inc; sbrks++;
        if (last.free) last.size += inc; else heap.push({ start: brk - inc, size: inc, free: true });
        pick = heap.length - 1;
        snap(`No free block fits. malloc asks the <b>kernel</b> for more memory: <code>sbrk(${inc})</code> moves the ` +
          `program break from ${brk - inc} to ${brk}. This is the only moment malloc makes a system call.`, { sbrk: true });
      }
      const b = heap[pick];
      if (b.size - need >= HDR + ALIGN) {
        heap.splice(pick + 1, 0, { start: b.start + need, size: b.size - need, free: true });
        b.size = need;
      }
      b.free = false; b.name = name; b.req = req;
      rover = b.start + b.size;
      vars[name] = b.start + HDR;
      const extra = b.size > need ? `, the remainder was too small to split, ${b.size - need} B extra` : '';
      snap(`Block at ${b.start} is now allocated (${b.size} B${extra}). The header stores size ${b.size} | ` +
        `alloc bit 1 = 0x${hex(b.size | 1)}. malloc returns the address <b>after</b> the header: ${name} = ` +
        `heap+${b.start + HDR}. Internal waste: ${b.size - req} B.`, { pick });
    }

    function doFree(line, name) {
      const i = heap.findIndex(b => !b.free && b.name === name);
      if (i < 0) {
        const why = vars[name] === undefined ? 'It was never allocated.'
          : 'It was already freed: <b>double free</b> → undefined behaviour (glibc aborts with "free(): double free detected").';
        snap(`<b>${line}</b>: ${name} is not an allocated block! ${why}`, { fail: true });
        return;
      }
      heap[i].free = true; delete heap[i].name; delete heap[i].req;
      snap(`<b>${line}</b>: the alloc bit in the header at ${heap[i].start} is cleared. Note: ${name} still holds the ` +
        `address ${vars[name]}: it is now a <b>dangling pointer</b>.`, { pick: i });
      const merged = [];
      if (heap[i + 1] && heap[i + 1].free) { merged.push('next'); heap[i].size += heap[i + 1].size; heap.splice(i + 1, 1); }
      if (heap[i - 1] && heap[i - 1].free) { merged.push('previous'); heap[i - 1].size += heap[i].size; heap.splice(i, 1); }
      if (merged.length) {
        snap(`<b>Coalescing</b> with the ${merged.join(' and ')} free block(s): one larger free block avoids external ` +
          'fragmentation.', { pick: merged.includes('previous') ? i - 1 : i });
      }
    }

    snap(`Empty heap: malloc obtained ${INIT} bytes with sbrk(${INIT}). It is one big free block.`);
    script.split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
      let m;
      if ((m = line.match(/^(\w+)\s*=\s*malloc\((\d+)\)/))) doMalloc(line, m[1], +m[2]);
      else if ((m = line.match(/^free\((\w+)\)/))) doFree(line, m[1]);
      else snap(`<b>${line}</b>: not understood. Use <code>x=malloc(20)</code> or <code>free(x)</code>.`, { fail: true });
    });
    return frames;
  };
})(typeof window !== 'undefined' ? window : globalThis);
