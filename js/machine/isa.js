/* isa.js — the SIM-8 educational instruction set, assembler and disassembler.
   8-bit data, 8-bit addresses (256 bytes of RAM), 4 general registers R0..R3.
   Every instruction is 2 bytes:  byte0 = opcode(6 bits) | rd(2 bits),  byte1 = operand. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  // mode: '-' none, 'ri' reg+imm, 'ra' reg+[addr], 'rr' reg,reg, 'r' reg, 'a' addr, 'rp' reg,port, 'i' imm, 'rm' reg,[reg], 'rs' reg,SP-offset
  const OPS = [
    ['NOP', '-', 'Do nothing for one instruction.'],
    ['HLT', '-', 'Stop the processor (end of program).'],
    ['LDI', 'ri', 'Load an immediate constant into a register: Rd ← imm.'],
    ['LD', 'ra', 'Load a byte from memory: Rd ← M[addr].'],
    ['ST', 'ra', 'Store a register into memory: M[addr] ← Rd.'],
    ['LDR', 'rm', 'Load through a pointer held in a register: Rd ← M[Rs].'],
    ['STR', 'rm', 'Store through a pointer held in a register: M[Rs] ← Rd.'],
    ['MOV', 'rr', 'Copy a register: Rd ← Rs.'],
    ['ADD', 'rr', 'Add: Rd ← Rd + Rs (sets Z N C V).'],
    ['SUB', 'rr', 'Subtract: Rd ← Rd − Rs, computed as Rd + ~Rs + 1 (sets Z N C V; C = borrow).'],
    ['AND', 'rr', 'Bitwise AND: Rd ← Rd & Rs.'],
    ['OR', 'rr', 'Bitwise OR: Rd ← Rd | Rs.'],
    ['XOR', 'rr', 'Bitwise XOR: Rd ← Rd ^ Rs.'],
    ['NOT', 'r', 'Bitwise NOT: Rd ← ~Rd.'],
    ['SHL', 'r', 'Shift left by one: Rd ← Rd << 1 (C = bit shifted out). Multiplies by 2.'],
    ['SHR', 'r', 'Logical shift right by one: Rd ← Rd >> 1 (C = bit shifted out). Divides by 2.'],
    ['ADDI', 'ri', 'Add an immediate: Rd ← Rd + imm.'],
    ['SUBI', 'ri', 'Subtract an immediate: Rd ← Rd − imm.'],
    ['CMP', 'rr', 'Compare: compute Rd − Rs, keep only the flags. C=1 means Rd < Rs (unsigned).'],
    ['CMPI', 'ri', 'Compare with an immediate: flags of Rd − imm.'],
    ['JMP', 'a', 'Jump: PC ← addr.'],
    ['JZ', 'a', 'Jump if zero flag set (equal after CMP).'],
    ['JNZ', 'a', 'Jump if zero flag clear (not equal).'],
    ['JC', 'a', 'Jump if carry/borrow set (Rd < Rs unsigned after CMP).'],
    ['JNC', 'a', 'Jump if carry/borrow clear (Rd ≥ Rs unsigned after CMP).'],
    ['JN', 'a', 'Jump if negative flag set (bit 7 of result).'],
    ['CALL', 'a', 'Call a function: push the return address on the stack, then PC ← addr.'],
    ['RET', '-', 'Return from a function: pop the return address into PC.'],
    ['PUSH', 'r', 'Push a register: SP ← SP−1, M[SP] ← Rd.'],
    ['POP', 'r', 'Pop into a register: Rd ← M[SP], SP ← SP+1.'],
    ['IN', 'rp', 'Read an I/O port (device register): Rd ← IO[port].'],
    ['OUT', 'rp', 'Write an I/O port (device register): IO[port] ← Rd.'],
    ['EI', '-', 'Enable interrupts (IE flag ← 1).'],
    ['DI', '-', 'Disable interrupts (IE flag ← 0).'],
    ['IRET', '-', 'Return from interrupt: pop FLAGS then PC (re-enables interrupts).'],
    ['LDS', 'rs', 'Load from the stack frame: Rd ← M[SP + off]. Used for locals and parameters.'],
    ['STS', 'rs', 'Store into the stack frame: M[SP + off] ← Rd.'],
    ['ADDSP', 'i', 'Adjust the stack pointer: SP ← SP + imm (negative imm reserves space for locals).'],
    ['INC', 'r', 'Increment: Rd ← Rd + 1.'],
    ['DEC', 'r', 'Decrement: Rd ← Rd − 1.']
  ];
  const OP = {}; OPS.forEach((o, i) => OP[o[0]] = i);
  const PORTS = { KBD_STATUS: 0, KBD_DATA: 1, SCREEN: 2, CURSOR: 3, MOUSE_X: 4, MOUSE_Y: 5, IRQ_CAUSE: 6 };
  const PORT_NAMES = ['KBD_STATUS', 'KBD_DATA', 'SCREEN', 'CURSOR', 'MOUSE_X', 'MOUSE_Y', 'IRQ_CAUSE'];
  const LAYOUT = { RESERVED_END: 0x08, TEXT_START: 0x08, STACK_TOP: 0xF0, ENV_START: 0xF0, VECTOR: 0xFF };
  const ENV = 'USER=swampi';

  function disasm(b0, b1, symAt) {
    const op = b0 >> 2, rd = b0 & 3, o = OPS[op];
    if (!o) return '??? ' + OS.hex(b0) + ' ' + OS.hex(b1);
    const n = o[0], m = o[1], R = 'R' + rd;
    const A = (v) => (symAt && symAt[v] ? symAt[v] : '0x' + OS.hex(v));
    const sgn = v => v > 127 ? v - 256 : v;
    switch (m) {
      case '-': return n;
      case 'ri': return `${n} ${R}, ${b1}`;
      case 'ra': return `${n} ${R}, [${A(b1)}]`;
      case 'rm': return `${n} ${R}, [R${b1 & 3}]`;
      case 'rr': return `${n} ${R}, R${b1 & 3}`;
      case 'r': return `${n} ${R}`;
      case 'a': return `${n} ${A(b1)}`;
      case 'rp': return `${n} ${R}, ${PORT_NAMES[b1] || b1}`;
      case 'rs': return `${n} ${R}, SP+${b1}`;
      case 'i': return `${n} ${sgn(b1)}`;
    }
  }

  // ---------------- assembler ----------------
  const SECTIONS = ['text', 'rodata', 'data', 'bss'];
  function parseNum(t) {
    t = t.trim();
    let m;
    if (/^-?0x[0-9a-f]+$/i.test(t)) return parseInt(t, 16);
    if (/^-?0b[01]+$/i.test(t)) return (t[0] === '-' ? -1 : 1) * parseInt(t.replace(/^-?0b/i, ''), 2);
    if (/^-?\d+$/.test(t)) return parseInt(t, 10);
    if ((m = t.match(/^'(\\?.)'$/))) return unesc(m[1]).charCodeAt(0);
    return null;
  }
  function unesc(s) { return s.replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t', '0': '\0', '\\': '\\', "'": "'", '"': '"' }[c] ?? c)); }
  function splitArgs(s) { const out = []; let cur = '', q = null; for (const ch of s) { if (q) { cur += ch; if (ch === q && cur[cur.length - 2] !== '\\') q = null; } else if (ch === '"' || ch === "'") { q = ch; cur += ch; } else if (ch === ',') { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; }
  function stripComment(l) { let q = null; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === q && l[i - 1] !== '\\') q = null; continue; } if (c === '"' || c === "'") q = c; else if (c === ';' || (c === '/' && l[i + 1] === '/')) return l.slice(0, i); } return l; }

  OS.assemble = function (src, opts) {
    opts = opts || {};
    const errors = [];
    const items = { text: [], rodata: [], data: [], bss: [] };
    let sec = 'text', isr = null, entry = null;
    const lines = src.split('\n');
    lines.forEach((raw, ln) => {
      let l = stripComment(raw).trim();
      if (!l) return;
      let m;
      while ((m = l.match(/^([A-Za-z_.$][\w.$]*):\s*/))) { items[sec].push({ kind: 'label', name: m[1], ln }); l = l.slice(m[0].length); }
      if (!l) return;
      const sp = l.search(/\s/); const head = (sp < 0 ? l : l.slice(0, sp)); const rest = sp < 0 ? '' : l.slice(sp + 1).trim();
      const hl = head.toLowerCase();
      if (hl[0] === '.') {
        const d = hl.slice(1);
        if (SECTIONS.includes(d)) { sec = d; return; }
        if (d === 'isr') { isr = rest; return; }
        if (d === 'entry') { entry = rest; return; }
        if (d === 'byte') { splitArgs(rest).forEach(a => items[sec].push({ kind: 'byte', expr: a, ln, src: raw.trim() })); return; }
        if (d === 'string' || d === 'asciz') { const mm = rest.match(/^"(.*)"$/); if (!mm) { errors.push(`line ${ln + 1}: .string needs "text"`); return; } const str = unesc(mm[1]) + '\0'; items[sec].push({ kind: 'bytes', data: [...str].map(c => c.charCodeAt(0) & 255), ln, src: raw.trim() }); return; }
        if (d === 'space' || d === 'zero') { const n = parseNum(rest); items[sec].push({ kind: 'bytes', data: new Array(n || 0).fill(0), ln, src: raw.trim() }); return; }
        errors.push(`line ${ln + 1}: unknown directive ${head}`); return;
      }
      const name = head.toUpperCase();
      if (!(name in OP)) { errors.push(`line ${ln + 1}: unknown instruction "${head}"`); return; }
      if (sec !== 'text') errors.push(`line ${ln + 1}: instruction outside .text`);
      items[sec].push({ kind: 'ins', name, args: splitArgs(rest), ln, src: raw.trim() });
    });
    // pass 1: layout
    const sym = {}, seg = {};
    let addr = LAYOUT.TEXT_START;
    for (const s of SECTIONS) {
      seg[s] = [addr, addr];
      for (const it of items[s]) {
        if (it.kind === 'label') { if (sym[it.name] != null) errors.push(`line ${it.ln + 1}: duplicate label ${it.name}`); sym[it.name] = addr; continue; }
        it.addr = addr;
        addr += it.kind === 'ins' ? 2 : it.kind === 'byte' ? 1 : it.data.length;
      }
      seg[s][1] = addr; // end (exclusive)
    }
    sym.__heap = sym.__heap ?? addr;
    seg.heap = [addr, addr];
    if (addr > 0xD8) errors.push(`program too large: it ends at 0x${OS.hex(addr)}, leaving only ${LAYOUT.STACK_TOP - addr} bytes for heap+stack`);
    if (addr > LAYOUT.STACK_TOP) errors.push('program does not fit in memory');
    // pass 2: encode
    const mem = new Uint8Array(256);
    const listing = [], srcAt = {};
    function val(e, ln) {
      e = e.trim();
      const n = parseNum(e); if (n != null) return n & 255;
      const m = e.match(/^([A-Za-z_.$][\w.$]*)\s*([+-])\s*(.+)$/);
      if (m) { const b = sym[m[1]]; const o = parseNum(m[3]); if (b == null || o == null) { errors.push(`line ${ln + 1}: bad expression ${e}`); return 0; } return (m[2] === '+' ? b + o : b - o) & 255; }
      if (e.toUpperCase() in PORTS) return PORTS[e.toUpperCase()];
      if (sym[e] != null) return sym[e];
      errors.push(`line ${ln + 1}: unknown symbol "${e}"`); return 0;
    }
    const reg = (a, ln) => { const m = /^R([0-3])$/i.exec((a || '').trim()); if (!m) { errors.push(`line ${ln + 1}: expected a register R0..R3, got "${a}"`); return 0; } return +m[1]; };
    const mem_ = (a, ln) => { const m = /^\[(.+)\]$/.exec((a || '').trim()); if (!m) { errors.push(`line ${ln + 1}: expected [address]`); return '0'; } return m[1]; };
    for (const s of SECTIONS) for (const it of items[s]) {
      if (it.kind === 'label') continue;
      if (it.kind === 'byte') { mem[it.addr] = val(it.expr, it.ln); listing.push({ addr: it.addr, bytes: [mem[it.addr]], src: it.src, sec: s, ln: it.ln }); continue; }
      if (it.kind === 'bytes') { it.data.forEach((b, i) => mem[it.addr + i] = b); listing.push({ addr: it.addr, bytes: it.data.slice(), src: it.src, sec: s, ln: it.ln }); continue; }
      const op = OP[it.name], mode = OPS[op][1], a = it.args, ln = it.ln;
      let rd = 0, b1 = 0;
      const need = { '-': 0, ri: 2, ra: 2, rm: 2, rr: 2, r: 1, a: 1, rp: 2, rs: 2, i: 1 }[mode];
      if (a.length !== need) errors.push(`line ${ln + 1}: ${it.name} expects ${need} operand(s)`);
      switch (mode) {
        case 'ri': case 'rp': case 'rs': rd = reg(a[0], ln); b1 = val((a[1] || '0').replace(/^SP\s*\+\s*/i, ''), ln); break;
        case 'ra': rd = reg(a[0], ln); b1 = val(mem_(a[1], ln), ln); break;
        case 'rm': rd = reg(a[0], ln); b1 = reg(mem_(a[1], ln), ln); break;
        case 'rr': rd = reg(a[0], ln); b1 = reg(a[1], ln); break;
        case 'r': rd = reg(a[0], ln); break;
        case 'a': case 'i': b1 = val(a[0] || '0', ln); break;
      }
      mem[it.addr] = (op << 2) | rd; mem[it.addr + 1] = b1 & 255;
      srcAt[it.addr] = ln;
      listing.push({ addr: it.addr, bytes: [mem[it.addr], mem[it.addr + 1]], src: it.src, sec: s, ln, ins: true });
    }
    // OS area: environment string + interrupt vector
    const env = ENV + '\0';
    for (let i = 0; i < env.length; i++) mem[LAYOUT.ENV_START + i] = env.charCodeAt(i);
    if (isr) mem[LAYOUT.VECTOR] = val(isr, 0);
    const symAt = {}; for (const k in sym) if (!k.startsWith('__L') && symAt[sym[k]] == null) symAt[sym[k]] = k;
    return { ok: errors.length === 0, errors, mem, seg, sym, symAt, listing, srcAt, isr: isr ? mem[LAYOUT.VECTOR] : null, entry: LAYOUT.TEXT_START, src };
  };

  OS.ISA = { OPS, OP, PORTS, PORT_NAMES, LAYOUT, ENV, disasm };
})(typeof window !== 'undefined' ? window : globalThis);
