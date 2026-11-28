/* logic/pagetables.js — multi-level page tables, with no drawing code.
   A scheme is {name, vaBits, offBits, levels: [bits per index, top level first], pteBytes}. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};

  LG.PT_SCHEMES = {
    x86_32: { name: '32-bit x86 (2 levels: 10 + 10 + 12)', vaBits: 32, offBits: 12, levels: [10, 10], pteBytes: 4,
      levelNames: ['page directory', 'page table'] },
    x86_64: { name: 'x86-64 (4 levels: 9 + 9 + 9 + 9 + 12)', vaBits: 48, offBits: 12, levels: [9, 9, 9, 9], pteBytes: 8,
      levelNames: ['PML4', 'PDPT', 'page directory', 'page table'] },
    toy: { name: 'Toy 16-bit (2 levels: 4 + 4 + 8)', vaBits: 16, offBits: 8, levels: [4, 4], pteBytes: 2,
      levelNames: ['top level', 'second level'] }
  };

  // BigInt keeps 48-bit addresses exact.
  LG.splitVA = function (scheme, va) {
    va = BigInt(va);
    const off = Number(va & ((1n << BigInt(scheme.offBits)) - 1n));
    const idx = [];
    let shift = scheme.offBits;
    for (let i = scheme.levels.length - 1; i >= 0; i--) {
      const bits = scheme.levels[i];
      idx[i] = Number((va >> BigInt(shift)) & ((1n << BigInt(bits)) - 1n));
      shift += bits;
    }
    return { idx, off, vpn: Number(va >> BigInt(scheme.offBits)) };
  };

  // Bytes for one flat table covering the whole virtual address space.
  LG.flatTableBytes = s => Math.pow(2, s.vaBits - s.offBits) * s.pteBytes;

  // Bytes for a multi-level table that maps exactly the given virtual page numbers: one table per distinct
  // prefix at each level. Every table has 2^bits entries.
  LG.multiLevelBytes = function (s, vpns) {
    let bytes = 0;
    const tables = [];
    for (let lvl = 0; lvl < s.levels.length; lvl++) {
      const below = s.levels.slice(lvl).reduce((a, b) => a + b, 0); // bits of index from this level down
      const prefixes = new Set(vpns.map(v => Math.floor(v / Math.pow(2, below))));
      const n = lvl === 0 ? 1 : prefixes.size;
      tables.push(n);
      bytes += n * Math.pow(2, s.levels[lvl]) * s.pteBytes;
    }
    return { bytes, tables };
  };

  // A page walk through a sparse model of the tables: mapped = Map(vpn -> frame). Returns the steps.
  LG.pageWalk = function (s, va, mapped) {
    const { idx, off, vpn } = LG.splitVA(s, va);
    const steps = [];
    let present = true;
    for (let lvl = 0; lvl < s.levels.length; lvl++) {
      const below = s.levels.slice(lvl + 1).reduce((a, b) => a + b, 0);
      // the entry at this level is present if some mapped page shares the prefix up to and including idx[lvl]
      const prefix = Math.floor(vpn / Math.pow(2, below));
      const ok = [...mapped.keys()].some(v => Math.floor(v / Math.pow(2, below)) === prefix);
      steps.push({ lvl, index: idx[lvl], present: ok });
      if (!ok) { present = false; break; }
    }
    const frame = present ? mapped.get(vpn) : null;
    const pa = present ? frame * Math.pow(2, s.offBits) + off : null;
    return { idx, off, vpn, steps, present, frame, pa, memAccesses: steps.length + (present ? 1 : 0) };
  };

  LG.fmtBytes = function (b) {
    const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
    let i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (Number.isInteger(b) ? b : b.toFixed(1)) + ' ' + u[i];
  };
})(typeof window !== 'undefined' ? window : globalThis);
