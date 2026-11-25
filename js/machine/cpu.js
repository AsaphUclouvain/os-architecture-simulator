/* cpu.js — micro-step simulator of the SIM-8 machine (CPU + RAM + keyboard, screen, mouse, interrupt controller).
   Every instruction is broken into register-transfer micro-steps (fetch, decode, execute) so the
   view can show exactly which component drives which bus at each clock tick. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const { OPS, LAYOUT, PORT_NAMES } = OS.ISA;
  const F = { Z: 1, N: 2, C: 4, V: 8, IE: 16 };
  const hx = v => '0x' + OS.hex(v);

  function newDevices() {
    return { kq: [], mouse: { x: 0, y: 0, pend: false }, screen: new Array(32 * 8).fill(32), cur: 0, log: [] };
  }

  OS.Machine = function (image) {
    const M = { image };
    M.reset = function () {
      const s = M.s = {
        mem: new Uint8Array(image ? image.mem : 256), R: [0, 0, 0, 0], PC: LAYOUT.TEXT_START, SP: LAYOUT.STACK_TOP,
        IR0: 0, IR1: 0, MAR: 0, MDR: 0, A: 0, B: 0, RES: 0, FL: 0, halted: false, trap: null,
        cycle: 0, instrCount: 0, uq: [], cur: null, last: null, dev: newDevices(), insAddr: null, acc: null, writtenBy: {}
      };
      M.hist = [];
      return s;
    };
    M.seg = image ? image.seg : null;

    // ---------- memory regions & protection ----------
    M.region = function (a) {
      const sg = M.seg;
      if (a < LAYOUT.RESERVED_END) return 'reserved';
      if (a === LAYOUT.VECTOR) return 'vec';
      if (a >= LAYOUT.ENV_START) return 'env';
      if (!sg) return 'free';
      for (const k of ['text', 'rodata', 'data', 'bss']) if (a >= sg[k][0] && a < sg[k][1]) return k;
      const brk = M.brk();
      if (a >= sg.heap[0] && a < brk) return 'heap';
      if (a >= M.s.SP && a < LAYOUT.STACK_TOP) return 'stack';
      return 'free';
    };
    M.brk = function () { const img = M.image; if (img && img.sym.__brk != null) return M.s.mem[img.sym.__brk]; return M.seg ? M.seg.heap[0] : LAYOUT.TEXT_START; };
    function trap(s, msg) { s.trap = msg; s.halted = true; s.uq = []; }
    function memRead(s, a, kind) {
      if (a < LAYOUT.RESERVED_END) { trap(s, `Segmentation fault: ${kind === 'x' ? 'fetch' : 'read'} at ${hx(a)} inside the reserved "null page" (addresses 0x00–0x07). This is why dereferencing NULL crashes.`); return 0; }
      if (kind === 'x' && M.seg && !(a >= M.seg.text[0] && a < M.seg.text[1])) { trap(s, `Segmentation fault: tried to execute ${hx(a)}, which is not in the text segment (that memory is not executable).`); return 0; }
      s.acc = { addr: a, kind };
      return s.mem[a];
    }
    function memWrite(s, a, v) {
      const r = M.region(a);
      if (r === 'reserved') return trap(s, `Segmentation fault: write at ${hx(a)} in the reserved null page.`);
      if (r === 'text' || r === 'rodata') return trap(s, `Segmentation fault: write to ${hx(a)} in the read-only ${r} segment. The OS marks code and constants read-only, so the processor raises a trap and the process is killed.`);
      if (r === 'env' || r === 'vec') return trap(s, `Segmentation fault: write to ${hx(a)} in the read-only OS area (environment / interrupt vector).`);
      s.mem[a] = v & 255; s.acc = { addr: a, kind: 'w' }; s.writtenBy[a] = s.insAddr;
    }
    function spDec(s) {
      s.SP = (s.SP - 1) & 255;
      if (M.seg && s.SP < M.brk()) trap(s, `Stack overflow: SP fell to ${hx(s.SP)}, below the heap break ${hx(M.brk())}. The stack ran into the heap.`);
    }

    // ---------- devices ----------
    M.pending = function (s) { s = s || M.s; return (s.dev.kq.length ? 1 : 0) | (s.dev.mouse.pend ? 2 : 0); };
    function ioRead(s, p) {
      const d = s.dev;
      switch (p) {
        case 0: return d.kq.length ? 1 : 0;
        case 1: { const c = d.kq.length ? d.kq.shift() : 0; d.log.push(`keyboard controller hands over '${OS.chr(c)}' (${c}) and removes it from its buffer`); return c; }
        case 4: return d.mouse.x;
        case 5: d.mouse.pend = false; return d.mouse.y;
        case 6: return M.pending(s);
        default: return 0;
      }
    }
    function ioWrite(s, p, v) {
      const d = s.dev;
      if (p === 2) {
        if (v === 10) d.cur = (Math.floor(d.cur / 32) + 1) * 32;
        else if (v === 8) { d.cur = Math.max(0, d.cur - 1); d.screen[d.cur] = 32; }
        else if (v === 12) { d.screen.fill(32); d.cur = 0; }
        else { d.screen[d.cur] = v; d.cur++; }
        if (d.cur >= 256) { d.screen.splice(0, 32); for (let i = 0; i < 32; i++) d.screen.push(32); d.cur -= 32; }
      } else if (p === 3) d.cur = v & 255;
    }
    M.key = function (c) { M.s.dev.kq.push(c & 255); };
    M.click = function (x, y) { const m = M.s.dev.mouse; m.x = x; m.y = y; m.pend = true; };

    // ---------- ALU ----------
    function alu(s, op, a, b, setFlags) {
      let r = 0, c = 0, v = 0, unit = 'ADDER', binv = 0, cin = 0, bb = b, carries = [];
      const add = (x, y, ci) => { let carry = ci; const cs = []; let res = 0; for (let i = 0; i < 8; i++) { const xa = (x >> i) & 1, yb = (y >> i) & 1; const sum = xa ^ yb ^ carry; carry = (xa & yb) | (xa & carry) | (yb & carry); cs.push(carry); res |= sum << i; } return { res, carry, cs }; };
      switch (op) {
        case 'ADD': case 'INC': { if (op === 'INC') { b = 1; bb = 1; } const t = add(a, b, 0); r = t.res; c = t.carry; carries = t.cs; v = (~(a ^ b) & (a ^ r) & 0x80) ? 1 : 0; break; }
        case 'SUB': case 'CMP': case 'DEC': { if (op === 'DEC') b = 1; binv = 1; cin = 1; bb = (~b) & 255; const t = add(a, bb, 1); r = t.res; carries = t.cs; c = t.carry ? 0 : 1; /* borrow */ v = ((a ^ b) & (a ^ r) & 0x80) ? 1 : 0; break; }
        case 'AND': unit = 'LOGIC'; r = a & b; break;
        case 'OR': unit = 'LOGIC'; r = a | b; break;
        case 'XOR': unit = 'LOGIC'; r = a ^ b; break;
        case 'NOT': unit = 'LOGIC'; r = (~a) & 255; break;
        case 'SHL': unit = 'SHIFT'; r = (a << 1) & 255; c = (a >> 7) & 1; break;
        case 'SHR': unit = 'SHIFT'; r = a >> 1; c = a & 1; break;
        case 'AGU': { const t = add(a, b, 0); r = t.res; carries = t.cs; break; }
      }
      r &= 255;
      const before = s.FL;
      if (setFlags) {
        let fl = s.FL & F.IE;
        if (r === 0) fl |= F.Z; if (r & 0x80) fl |= F.N; if (c) fl |= F.C; if (v) fl |= F.V;
        s.FL = fl;
      }
      s.RES = r;
      return { op, a, b, bb, binv, cin, r, c, v, unit, carries, setFlags, flagsBefore: before, flagsAfter: s.FL };
    }
    M.alu = alu;

    // ---------- micro-op builders ----------
    // run(s) returns info: {mv:[[from,to,val,lane]], ctrl:[...], abus, dbus, alu}
    const mo = (ph, rtl, why, run) => ({ ph, rtl, why, run });
    const Rn = r => 'R' + r;
    const fetch = () => [
      mo('FETCH', 'MAR ← PC', 'Fetch, step 1: the Program Counter holds the address of the next instruction. It is copied over the internal bus into the Memory Address Register, the only register wired to the address bus.',
        s => { s.MAR = s.PC; s.insAddr = s.PC; return { mv: [['PC', 'MAR', s.PC, 'i']], ctrl: ['PC_out', 'MAR_in'] }; }),
      mo('FETCH', 'MDR ← M[MAR]', 'Fetch, step 2: MAR drives the address bus, the control unit asserts MEMR (memory read) on the control bus, RAM decodes the address and puts the first instruction byte on the data bus, latched by the Memory Data Register.',
        s => { const v = memRead(s, s.MAR, 'x'); s.MDR = v; return { mv: [['MAR', 'MEM', s.MAR, 'a'], ['MEM', 'MDR', v, 'd']], ctrl: ['MEMR'], abus: s.MAR, dbus: v }; }),
      mo('FETCH', 'IR.hi ← MDR ; PC ← PC + 1', 'Fetch, step 3: the byte goes into the high half of the Instruction Register (opcode + destination register). In parallel the incrementer adds 1 to PC.',
        s => { s.IR0 = s.MDR; s.PC = (s.PC + 1) & 255; return { mv: [['MDR', 'IR', s.MDR, 'i'], ['PC', 'INC', (s.PC - 1) & 255, 'x'], ['INC', 'PC', s.PC, 'x']], ctrl: ['MDR_out', 'IR_hi_in', 'PC_inc'] }; }),
      mo('FETCH', 'MAR ← PC', 'Fetch, step 4: every SIM-8 instruction is 2 bytes, so the CPU fetches the operand byte the same way.',
        s => { s.MAR = s.PC; return { mv: [['PC', 'MAR', s.PC, 'i']], ctrl: ['PC_out', 'MAR_in'] }; }),
      mo('FETCH', 'MDR ← M[MAR]', 'Fetch, step 5: memory read of the operand byte (address bus → RAM → data bus).',
        s => { const v = memRead(s, s.MAR, 'x'); s.MDR = v; return { mv: [['MAR', 'MEM', s.MAR, 'a'], ['MEM', 'MDR', v, 'd']], ctrl: ['MEMR'], abus: s.MAR, dbus: v }; }),
      mo('FETCH', 'IR.lo ← MDR ; PC ← PC + 1', 'Fetch, step 6: the operand byte goes into the low half of IR, and PC now points to the following instruction.',
        s => { s.IR1 = s.MDR; s.PC = (s.PC + 1) & 255; return { mv: [['MDR', 'IR', s.MDR, 'i'], ['PC', 'INC', (s.PC - 1) & 255, 'x'], ['INC', 'PC', s.PC, 'x']], ctrl: ['MDR_out', 'IR_lo_in', 'PC_inc'] }; }),
      mo('DECODE', 'decode IR', 'Decode: the top 6 bits of IR (the opcode) enter the instruction decoder, which selects the micro-program that the sequencer will play. The low 2 bits pick the register.',
        s => { const op = s.IR0 >> 2; const o = OPS[op]; if (!o) { trap(s, `Illegal instruction: opcode ${op} does not exist.`); return { mv: [] }; } s.uq.unshift(...execOps(s, op, s.IR0 & 3, s.IR1)); return { mv: [['IR', 'DEC', s.IR0, 'x'], ['DEC', 'SEQ', op, 'x']], ctrl: ['DECODE'], decoded: { op, name: o[0], rd: s.IR0 & 3, b1: s.IR1, text: OS.ISA.disasm(s.IR0, s.IR1) } }; })
    ];

    function aluStep(name, setFlags, label) {
      return mo('EXEC', label || `RES ← A ${name} B`, `Execute: the ALU function decoder selects the operation (${name}). ` +
        ({ ADD: 'The 8 full adders add A and B; the carry ripples from bit 0 to bit 7.', SUB: 'Subtraction reuses the adder: B goes through the inverter (~B) and the carry-in is forced to 1, so A + ~B + 1 = A − B (two\'s complement).', CMP: 'CMP is a subtraction whose result is thrown away: only the flags are kept.', INC: 'The adder adds the constant 1.', DEC: 'DEC subtracts 1 using the inverter and carry-in.', AND: 'The logic unit ANDs each bit pair.', OR: 'The logic unit ORs each bit pair.', XOR: 'The logic unit XORs each bit pair.', NOT: 'The logic unit inverts every bit of A.', SHL: 'The shifter moves every bit one place left; bit 7 drops into the carry flag.', SHR: 'The shifter moves every bit one place right; bit 0 drops into the carry flag.', AGU: 'Here the adder computes an address (SP + offset); the flags are not changed.' }[name] || '') +
        (setFlags ? ' The result multiplexer picks the right unit, and the flag logic updates Z (zero), N (negative), C (carry/borrow), V (signed overflow).' : ''),
        s => { const info = alu(s, name, s.A, s.B, setFlags); return { mv: [['A', info.unit, s.A, 'x'], ['B', info.unit === 'ADDER' ? 'BINV' : info.unit, s.B, 'x'], [info.unit, 'RMUX', info.r, 'x']].concat(setFlags ? [['FLAGL', 'FLAGS', s.FL, 'x']] : []), ctrl: ['ALU_' + name], alu: info }; });
    }
    const latchA = (src, get) => mo('EXEC', `A ← ${src}`, `Execute: the first operand (${src}) is placed on the internal bus and latched into ALU input register A.`, s => { s.A = get(s); return { mv: [[src.startsWith('IR') ? 'IR' : src, 'A', s.A, 'i']], ctrl: [src + '_out', 'A_in'] }; });
    const latchB = (src, get) => mo('EXEC', `B ← ${src}`, `Execute: the second operand (${src}) is latched into ALU input register B.`, s => { s.B = get(s); return { mv: [[src.startsWith('IR') ? 'IR' : src, 'B', s.B, 'i']], ctrl: [src + '_out', 'B_in'] }; });
    const writeRes = (dst, set) => mo('EXEC', `${dst} ← RES`, `Write-back: the ALU result leaves the result multiplexer over the internal bus into ${dst}.`, s => { set(s, s.RES); return { mv: [['RMUX', dst, s.RES, 'i']], ctrl: ['ALU_out', dst + '_in'] }; });
    const marFrom = (src, get, why) => mo('EXEC', `MAR ← ${src}`, why || `Execute: the address (${src}) goes into MAR so it can be driven on the address bus.`, s => { s.MAR = get(s); return { mv: [[src.startsWith('IR') ? 'IR' : src, 'MAR', s.MAR, 'i']], ctrl: [src + '_out', 'MAR_in'] }; });
    const memRd = () => mo('EXEC', 'MDR ← M[MAR]', 'Memory read: address bus = MAR, control bus = MEMR, RAM answers on the data bus.', s => { const v = memRead(s, s.MAR, 'r'); s.MDR = v; return { mv: [['MAR', 'MEM', s.MAR, 'a'], ['MEM', 'MDR', v, 'd']], ctrl: ['MEMR'], abus: s.MAR, dbus: v }; });
    const memWr = () => mo('EXEC', 'M[MAR] ← MDR', 'Memory write: address bus = MAR, data bus = MDR, control bus = MEMW. RAM stores the byte in the addressed cell.', s => { memWrite(s, s.MAR, s.MDR); return { mv: [['MAR', 'MEM', s.MAR, 'a'], ['MDR', 'MEM', s.MDR, 'd']], ctrl: ['MEMW'], abus: s.MAR, dbus: s.MDR }; });
    const mdrFrom = (src, get) => mo('EXEC', `MDR ← ${src}`, `Execute: the value to write (${src}) goes into the Memory Data Register, which drives the data bus.`, s => { s.MDR = get(s); return { mv: [[src, 'MDR', s.MDR, 'i']], ctrl: [src + '_out', 'MDR_in'] }; });
    const regFromMdr = (r) => mo('EXEC', `${Rn(r)} ← MDR`, `Execute: the byte that arrived from the data bus is copied into ${Rn(r)} (register file write port).`, s => { s.R[r] = s.MDR; return { mv: [['MDR', Rn(r), s.MDR, 'i']], ctrl: ['MDR_out', Rn(r) + '_in'] }; });
    const spDecOp = () => mo('EXEC', 'SP ← SP − 1', 'The stack grows towards lower addresses: SP is decremented before writing ("full descending" stack).', s => { spDec(s); return { mv: [['SP', 'SP', s.SP, 'x']], ctrl: ['SP_dec'] }; });
    const spIncOp = () => mo('EXEC', 'SP ← SP + 1', 'Popping frees the slot: SP moves back up by one.', s => { s.SP = (s.SP + 1) & 255; return { mv: [['SP', 'SP', s.SP, 'x']], ctrl: ['SP_inc'] }; });

    function execOps(s, op, rd, b1) {
      const n = OPS[op][0], R = Rn(rd), rs = b1 & 3;
      const L = [];
      const setR = r => (st, v) => { st.R[r] = v; };
      switch (n) {
        case 'NOP': L.push(mo('EXEC', '(nothing)', 'NOP: the control unit asserts no signal this cycle.', () => ({ mv: [] }))); break;
        case 'HLT': L.push(mo('EXEC', 'halt', 'HLT: the clock of the CPU is stopped. The program is finished.', st => { st.halted = true; return { mv: [], ctrl: ['HALT'] }; })); break;
        case 'LDI': L.push(mo('EXEC', `${R} ← IR.lo (${b1})`, `Execute: the constant ${b1} was inside the instruction itself (immediate operand). It goes from IR to ${R}.`, st => { st.R[rd] = st.IR1; return { mv: [['IR', R, st.IR1, 'i']], ctrl: ['IR_lo_out', R + '_in'] }; })); break;
        case 'LD': L.push(marFrom('IR.lo', st => st.IR1), memRd(), regFromMdr(rd)); break;
        case 'ST': L.push(marFrom('IR.lo', st => st.IR1), mdrFrom(R, st => st.R[rd]), memWr()); break;
        case 'LDR': L.push(marFrom(Rn(rs), st => st.R[rs], `Execute: ${Rn(rs)} holds a pointer; its value is used as the address.`), memRd(), regFromMdr(rd)); break;
        case 'STR': L.push(marFrom(Rn(rs), st => st.R[rs], `Execute: ${Rn(rs)} holds a pointer; its value is used as the address.`), mdrFrom(R, st => st.R[rd]), memWr()); break;
        case 'MOV': L.push(mo('EXEC', `${R} ← ${Rn(rs)}`, `Execute: register-to-register copy over the internal bus.`, st => { st.R[rd] = st.R[rs]; return { mv: [[Rn(rs), R, st.R[rd], 'i']], ctrl: [Rn(rs) + '_out', R + '_in'] }; })); break;
        case 'ADD': case 'SUB': case 'AND': case 'OR': case 'XOR': case 'CMP':
          L.push(latchA(R, st => st.R[rd]), latchB(Rn(rs), st => st.R[rs]), aluStep(n, true)); if (n !== 'CMP') L.push(writeRes(R, setR(rd))); break;
        case 'ADDI': case 'SUBI': case 'CMPI': {
          const an = { ADDI: 'ADD', SUBI: 'SUB', CMPI: 'CMP' }[n];
          L.push(latchA(R, st => st.R[rd]), latchB('IR.lo', st => st.IR1), aluStep(an, true)); if (n !== 'CMPI') L.push(writeRes(R, setR(rd))); break;
        }
        case 'NOT': case 'SHL': case 'SHR': case 'INC': case 'DEC':
          L.push(latchA(R, st => st.R[rd]), aluStep(n, true, `RES ← ${n} A`), writeRes(R, setR(rd))); break;
        case 'JMP': L.push(mo('EXEC', `PC ← IR.lo (${hx(b1)})`, 'Execute: an unconditional jump simply overwrites the Program Counter. The next fetch will read from the new address.', st => { st.PC = st.IR1; return { mv: [['IR', 'PC', st.IR1, 'i']], ctrl: ['IR_lo_out', 'PC_in'] }; })); break;
        case 'JZ': case 'JNZ': case 'JC': case 'JNC': case 'JN': {
          const cond = { JZ: [F.Z, 1, 'Z = 1'], JNZ: [F.Z, 0, 'Z = 0'], JC: [F.C, 1, 'C = 1'], JNC: [F.C, 0, 'C = 0'], JN: [F.N, 1, 'N = 1'] }[n];
          L.push(mo('EXEC', `if (${cond[2]}) PC ← ${hx(b1)}`, `Execute: the sequencer looks at the FLAGS register. The jump is taken only if ${cond[2]}. This is how if/while are implemented: a compare sets the flags, a conditional jump reads them.`,
            st => { const taken = (!!(st.FL & cond[0])) === !!cond[1]; if (taken) st.PC = st.IR1; return { mv: taken ? [['FLAGS', 'SEQ', st.FL, 'x'], ['IR', 'PC', st.IR1, 'i']] : [['FLAGS', 'SEQ', st.FL, 'x']], ctrl: taken ? ['COND_TRUE', 'PC_in'] : ['COND_FALSE'], note: taken ? 'jump TAKEN' : 'jump NOT taken: execution falls through' }; }));
          break;
        }
        case 'CALL': L.push(spDecOp(), marFrom('SP', st => st.SP, 'CALL: the return address (current PC, already pointing after the CALL) must be saved on the stack.'), mdrFrom('PC', st => st.PC), memWr(),
          mo('EXEC', `PC ← ${hx(b1)}`, 'CALL: now jump to the function. When it executes RET, the saved address will bring us back.', st => { st.PC = st.IR1; return { mv: [['IR', 'PC', st.IR1, 'i']], ctrl: ['PC_in'] }; })); break;
        case 'RET': L.push(marFrom('SP', st => st.SP, 'RET: the return address is on top of the stack.'), memRd(), mo('EXEC', 'PC ← MDR', 'RET: the saved address becomes the new PC.', st => { st.PC = st.MDR; return { mv: [['MDR', 'PC', st.MDR, 'i']], ctrl: ['MDR_out', 'PC_in'] }; }), spIncOp()); break;
        case 'PUSH': L.push(spDecOp(), marFrom('SP', st => st.SP), mdrFrom(R, st => st.R[rd]), memWr()); break;
        case 'POP': L.push(marFrom('SP', st => st.SP), memRd(), regFromMdr(rd), spIncOp()); break;
        case 'IN': {
          const dev = (b1 <= 1) ? 'KBDC' : (b1 === 4 || b1 === 5) ? 'MOUSEC' : b1 === 6 ? 'PIC' : 'SCRC';
          L.push(marFrom('IR.lo', st => st.IR1, `IN: the port number ${b1} (${PORT_NAMES[b1] || '?'}) is an address in the separate I/O address space. It goes to MAR.`),
            mo('EXEC', `MDR ← IO[${PORT_NAMES[b1] || b1}]`, `IN: MAR drives the address bus and the control unit asserts IOR (not MEMR), so RAM ignores the cycle and the device controller whose port matches answers on the data bus.`,
              st => { const v = ioRead(st, b1); st.MDR = v; return { mv: [['MAR', dev, b1, 'a'], [dev, 'MDR', v, 'd']], ctrl: ['IOR'], abus: b1, dbus: v, io: true }; }),
            regFromMdr(rd));
          break;
        }
        case 'OUT': {
          const dev = (b1 === 2 || b1 === 3) ? 'SCRC' : b1 <= 1 ? 'KBDC' : 'MOUSEC';
          L.push(marFrom('IR.lo', st => st.IR1, `OUT: the port number ${b1} (${PORT_NAMES[b1] || '?'}) goes to MAR.`), mdrFrom(R, st => st.R[rd]),
            mo('EXEC', `IO[${PORT_NAMES[b1] || b1}] ← MDR`, `OUT: address bus = port, data bus = value, control bus = IOW. The ${dev === 'SCRC' ? 'screen controller latches the character and draws it at the cursor position in video memory' : 'device latches the value'}.`,
              st => { ioWrite(st, b1, st.MDR); return { mv: [['MAR', dev, b1, 'a'], ['MDR', dev, st.MDR, 'd']].concat(dev === 'SCRC' ? [['SCRC', 'SCREEN', st.MDR, 'x']] : []), ctrl: ['IOW'], abus: b1, dbus: st.MDR, io: true }; }));
          break;
        }
        case 'EI': L.push(mo('EXEC', 'FLAGS.IE ← 1', 'EI: interrupts are now allowed. At the end of each instruction the CPU will check the IRQ line.', st => { st.FL |= F.IE; return { mv: [['SEQ', 'FLAGS', st.FL, 'x']], ctrl: ['IE_set'] }; })); break;
        case 'DI': L.push(mo('EXEC', 'FLAGS.IE ← 0', 'DI: interrupts are masked.', st => { st.FL &= ~F.IE; return { mv: [['SEQ', 'FLAGS', st.FL, 'x']], ctrl: ['IE_clr'] }; })); break;
        case 'IRET': L.push(marFrom('SP', st => st.SP, 'IRET: pop the saved FLAGS first (they were pushed last).'), memRd(),
          mo('EXEC', 'FLAGS ← MDR', 'IRET: restore the flags of the interrupted program (IE comes back to 1).', st => { st.FL = st.MDR; return { mv: [['MDR', 'FLAGS', st.MDR, 'i']], ctrl: ['FLAGS_in'] }; }), spIncOp(),
          marFrom('SP', st => st.SP, 'IRET: then pop the saved PC.'), memRd(),
          mo('EXEC', 'PC ← MDR', 'IRET: the interrupted program resumes exactly where it was, unaware that anything happened.', st => { st.PC = st.MDR; return { mv: [['MDR', 'PC', st.MDR, 'i']], ctrl: ['PC_in'] }; }), spIncOp()); break;
        case 'LDS': case 'STS':
          L.push(latchA('SP', st => st.SP), latchB('IR.lo', st => st.IR1), aluStep('AGU', false, `RES ← SP + ${b1}`),
            mo('EXEC', 'MAR ← RES', 'The computed stack address goes to MAR.', st => { st.MAR = st.RES; return { mv: [['RMUX', 'MAR', st.RES, 'i']], ctrl: ['ALU_out', 'MAR_in'] }; }));
          if (n === 'LDS') L.push(memRd(), regFromMdr(rd)); else L.push(mdrFrom(R, st => st.R[rd]), memWr());
          break;
        case 'ADDSP': L.push(latchA('SP', st => st.SP), latchB('IR.lo', st => st.IR1), aluStep('AGU', false, `RES ← SP + ${b1 > 127 ? b1 - 256 : b1}`),
          mo('EXEC', 'SP ← RES', b1 > 127 ? `Reserving ${256 - b1} byte(s) on the stack for local variables (a new stack frame).` : `Releasing ${b1} byte(s) of the stack frame.`, st => { st.SP = st.RES; if (M.seg && st.SP < M.brk()) trap(st, `Stack overflow: SP ${hx(st.SP)} went below the heap break.`); return { mv: [['RMUX', 'SP', st.RES, 'i']], ctrl: ['ALU_out', 'SP_in'] }; })); break;
      }
      return L;
    }

    function irqOps() {
      return [
        mo('IRQ', 'IRQ line raised → INTA', 'Interrupt! A device controller has data and the interrupt controller raised the IRQ line. Because IE = 1, at the end of the current instruction the CPU does NOT fetch the next instruction: it acknowledges (INTA) and starts the hardware interrupt sequence.', st => ({ mv: [['PIC', 'IRQL', M.pending(st), 'q'], ['IRQL', 'SEQ', 1, 'x']], ctrl: ['INTA'] })),
        spDecOp(), marFrom('SP', st => st.SP, 'Interrupt: save the PC of the interrupted program on the stack.'), mdrFrom('PC', st => st.PC), memWr(),
        spDecOp(), marFrom('SP', st => st.SP, 'Interrupt: save the FLAGS too (the handler will change them).'), mdrFrom('FLAGS', st => st.FL), memWr(),
        mo('IRQ', 'FLAGS.IE ← 0', 'Interrupts are disabled while the handler runs, so it is not interrupted by the same device again.', st => { st.FL &= ~F.IE; return { mv: [['SEQ', 'FLAGS', st.FL, 'x']], ctrl: ['IE_clr'] }; }),
        marFrom('VEC', () => LAYOUT.VECTOR, `Interrupt: read the interrupt vector at ${hx(LAYOUT.VECTOR)}. It contains the address of the interrupt handler (installed by the OS / the program).`),
        memRd(),
        mo('IRQ', 'PC ← MDR', 'Jump to the interrupt handler. From here on it is ordinary instruction fetch again.', st => { st.PC = st.MDR; return { mv: [['MDR', 'PC', st.MDR, 'i']], ctrl: ['PC_in'] }; })
      ];
    }

    // ---------- stepping ----------
    function snapshot(s) {
      return { mem: s.mem.slice(), R: s.R.slice(), PC: s.PC, SP: s.SP, IR0: s.IR0, IR1: s.IR1, MAR: s.MAR, MDR: s.MDR, A: s.A, B: s.B, RES: s.RES, FL: s.FL, halted: s.halted, trap: s.trap, cycle: s.cycle, instrCount: s.instrCount, uq: s.uq.slice(), cur: s.cur, last: s.last, insAddr: s.insAddr, acc: s.acc, writtenBy: Object.assign({}, s.writtenBy), dev: { kq: s.dev.kq.slice(), mouse: Object.assign({}, s.dev.mouse), screen: s.dev.screen.slice(), cur: s.dev.cur, log: s.dev.log.slice(-20) } };
    }
    M.atBoundary = () => M.s.uq.length === 0;
    M.micro = function () {
      const s = M.s;
      if (s.halted) return null;
      M.hist.push(snapshot(s)); if (M.hist.length > 3000) M.hist.shift();
      if (s.uq.length === 0) {
        s.instrCount++;
        if ((s.FL & F.IE) && M.pending(s)) s.uq = irqOps(); else s.uq = fetch();
      }
      const op = s.uq.shift();
      s.acc = null;
      const info = op.run(s) || { mv: [] };
      s.cycle++;
      s.last = { ph: op.ph, rtl: op.rtl, why: op.why, info, trap: s.trap };
      return s.last;
    };
    M.instr = function () { let r = null, guard = 0; do { r = M.micro(); } while (r && M.s.uq.length && !M.s.halted && guard++ < 50); return r; };
    M.back = function () { const h = M.hist.pop(); if (!h) return false; Object.assign(M.s, h); M.s.mem = h.mem; M.s.dev = h.dev; return true; };
    // fast run (used by tests and "run to halt")
    M.runFast = function (maxMicro) { let n = 0; while (!M.s.halted && n++ < (maxMicro || 100000)) M.micro(); return n; };
    M.reset();
    return M;
  };
  OS.FLAGS = F;
})(typeof window !== 'undefined' ? window : globalThis);
