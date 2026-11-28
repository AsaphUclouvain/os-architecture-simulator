/* machine2.js — data representation, ALU lab, call stack, pipeline, cache, struct layout */
(function () {
  'use strict';
  const { h, s, clear, hex, bin } = OS;
  const K = OS.Circuit;

  // ================= Number representation =================
  OS.register({ id: 'numbers',
    source: 'CS:APP chapter 2 "Representing and Manipulating Information" (§2.1–2.4)',
    cat: 'machine', icon: '🔢', title: 'Bits & numbers: binary, hex, two\'s complement, floats', desc: 'Click bits to flip them and see the same pattern as unsigned, signed (two\'s complement), hex, ASCII, and as an IEEE-754 float.', tags: 'binary hexadecimal two complement signed unsigned float ieee 754 ascii overflow endianness',
    theory: '<p>Memory only stores bits. <b>What they mean depends on the instruction that reads them</b>: the same byte 0xC8 is 200 unsigned, −56 signed, and the character È in Latin-1.</p><p><b>Two\'s complement</b>: the top bit weighs −2<sup>n−1</sup> instead of +2<sup>n−1</sup>. To negate: invert all bits and add 1. Addition works the same for signed and unsigned, which is why CPUs use it.</p><p><b>IEEE-754 single</b>: 1 sign bit, 8 exponent bits (bias 127), 23 fraction bits: value = (−1)<sup>s</sup> × 1.f × 2<sup>e−127</sup>. 0.1 cannot be represented exactly, which is why 0.1 + 0.2 != 0.3.</p>',
    mount(el) {
      const L = OS.layout(el, this); let width = 8, v = 200, fl = 0.1;
      const wSel = OS.select([['8', '8 bits (char)'], ['16', '16 bits (short)'], ['32', '32 bits (int)']], '8', () => { width = +wSel.value; v &= width === 32 ? 0xFFFFFFFF : (1 << width) - 1; draw(); });
      const inV = OS.input('200', { style: { width: '120px' } });
      const inF = OS.input('0.1', { style: { width: '100px' } });
      L.controls.append(h('div', { class: 'group' }, OS.field('width', wSel, 'Number of bits'), OS.field('value', inV, 'Decimal (negative allowed), 0x.. hex or 0b.. binary'), OS.btn('Set', 'Load this value into the bits', () => { let t = inV.value.trim(), n = /^-?0x/i.test(t) ? parseInt(t, 16) : /^0b/i.test(t) ? parseInt(t.slice(2), 2) : parseInt(t, 10); if (!isNaN(n)) { v = width === 32 ? n >>> 0 : n & ((1 << width) - 1); draw(); } }, 'primary'), OS.btn('Negate (−x)', 'Two\'s complement negation: invert all bits, then add 1', () => { const m = width === 32 ? 0xFFFFFFFF : (1 << width) - 1; v = ((~v) + 1) & m; v >>>= 0; draw(); }), OS.btn('+1', 'Add one (watch the wrap-around at the maximum)', () => { const m = width === 32 ? 0xFFFFFFFF : (1 << width) - 1; v = ((v + 1) & m) >>> 0; draw(); })), h('div', { class: 'group' }, OS.field('float', inF, 'A decimal number to encode as IEEE-754 single precision'), OS.btn('Encode float', 'Show the 32 bits of this float', () => { fl = parseFloat(inF.value) || 0; draw(); })));
      function draw() {
        clear(L.stage);
        const row = h('div', { class: 'row', style: { gap: '4px', flexWrap: 'wrap' } });
        for (let i = width - 1; i >= 0; i--) { const b = (v >>> i) & 1; row.append(h('button', { class: 'btn' + (b ? ' on' : ''), style: { width: '44px', padding: '6px 0', fontFamily: 'var(--mono)' }, title: `bit ${i}, weight ${i === width - 1 ? '−' : ''}${2 ** i}`, 'data-help': `Bit ${i}: worth ${2 ** i} unsigned${i === width - 1 ? `, or −${2 ** i} in two's complement (sign bit)` : ''}. Click to flip.`, onclick: () => { v = (v ^ (2 ** i)) >>> 0; draw(); } }, h('div', { style: { fontSize: '16px' } }, String(b)), h('div', { style: { fontSize: '9px', color: '#8fa3c9' } }, (i === width - 1 ? '−' : '') + (2 ** i)))); if (i % 4 === 0 && i) row.append(h('span', { style: { width: '8px' } })); }
        const signed = v >= 2 ** (width - 1) ? v - 2 ** width : v;
        const bytes = []; for (let i = width / 8 - 1; i >= 0; i--) bytes.push((v >>> (i * 8)) & 255);
        const ascii = bytes.map(b => b >= 32 && b < 127 ? String.fromCharCode(b) : '·').join('');
        L.stage.append(h('h5', null, 'Click the bits'), row, OS.table(['interpretation', 'value'], [['unsigned', String(v)], ['signed (two\'s complement)', String(signed)], ['hexadecimal', '0x' + v.toString(16).toUpperCase().padStart(width / 4, '0')], ['octal', '0' + v.toString(8)], ['as characters (ASCII)', ascii], ['bytes in memory, little-endian (x86, ARM)', bytes.slice().reverse().map(b => hex(b)).join(' ')], ['bytes in memory, big-endian (network order)', bytes.map(b => hex(b)).join(' ')], ['range unsigned', `0 .. ${2 ** width - 1}`], ['range signed', `${-(2 ** (width - 1))} .. ${2 ** (width - 1) - 1}`]]));
        // float
        const buf = new DataView(new ArrayBuffer(4)); buf.setFloat32(0, fl); const fb = buf.getUint32(0); const sgn = fb >>> 31, ex = (fb >>> 23) & 255, fr = fb & 0x7FFFFF;
        const fr2 = h('div', { class: 'row', style: { gap: '2px', marginTop: '6px' } });
        for (let i = 31; i >= 0; i--) fr2.append(h('span', { class: 'mono', style: { width: '20px', textAlign: 'center', padding: '4px 0', borderRadius: '3px', background: i === 31 ? '#6a2633' : i >= 23 ? '#22465c' : '#3b2a5c', fontSize: '12px' } }, String((fb >>> i) & 1)));
        const stored = buf.getFloat32(0);
        L.stage.append(h('h5', { style: { marginTop: '16px' } }, `IEEE-754 float: ${fl}`), fr2, h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: '#6a2633' } }), 'sign'), h('span', null, h('i', { style: { background: '#22465c' } }), 'exponent (8)'), h('span', null, h('i', { style: { background: '#3b2a5c' } }), 'fraction (23)')),
          h('p', { class: 'mono' }, `(-1)^${sgn} × ${ex ? '1' : '0'}.${fr.toString(2).padStart(23, '0').replace(/0+$/, '') || '0'}₂ × 2^(${ex} − 127 = ${ex - 127})`), h('p', { class: 'mono' }, `stored value = ${stored.toPrecision(12)}  ${stored !== fl ? '≠ ' + fl + '  (rounding error: ' + (stored - fl).toExponential(3) + ')' : '(exact)'}`));
        OS.msg(L.explain, 'Same bits, many meanings', `Pattern <code>${bin(v, width)}</code> is <b>${v}</b> unsigned and <b>${signed}</b> signed. The CPU does not know which one you meant: <code>JC</code> (unsigned) and <code>JN</code>/<code>V</code> (signed) just read different flags after the same subtraction.`);
      }
      draw();
    } });

  // ================= ALU lab =================
  OS.register({ id: 'alu',
    source: 'CS:APP §3.5 "Arithmetic and Logical Operations" and §3.6 "Control" (condition codes)',
    cat: 'machine', icon: '🧮', title: 'ALU lab & status flags', desc: 'Feed two bytes to the ALU, pick an operation, and see every unit, the result multiplexer, and how Z, N, C and V are computed. Includes the comparisons used by if/while.', tags: 'alu flags zero negative carry overflow compare jump condition',
    theory: '<p>The ALU computes all its operations in parallel; the result multiplexer selects one. The flags describe the result: <b>Z</b> = all bits 0, <b>N</b> = bit 7, <b>C</b> = carry out of bit 7 (for SUB/CMP: borrow, i.e. A < B unsigned), <b>V</b> = signed overflow (two positives give a negative or vice versa).</p><p><code>if (a < b)</code> compiles to <code>CMP a, b</code> then a conditional jump: unsigned uses C, signed uses N XOR V.</p>',
    mount(el) {
      const L = OS.layout(el, this); let A = 100, B = 100, op = 'ADD';
      const m = OS.Machine(null);
      const inA = OS.input(A, { type: 'number', style: { width: '70px' } }), inB = OS.input(B, { type: 'number', style: { width: '70px' } });
      const ops = ['ADD', 'SUB', 'CMP', 'AND', 'OR', 'XOR', 'NOT', 'SHL', 'SHR', 'INC', 'DEC'];
      const g = h('div', { class: 'group' }, ops.map(o => { const b = OS.btn(o, OS.ISA.OPS[OS.ISA.OP[o]][2], () => { op = o; draw(); }); b.dataset.o = o; return b; }));
      L.controls.append(h('div', { class: 'group' }, OS.field('A', inA), OS.field('B', inB), OS.btn('Apply', 'Use these operands', () => { A = (+inA.value) & 255; B = (+inB.value) & 255; draw(); }, 'primary'), OS.btn('Random', 'Random operands', () => { A = Math.random() * 256 | 0; B = Math.random() * 256 | 0; inA.value = A; inB.value = B; draw(); })), g);
      function draw() {
        g.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.o === op));
        m.s.FL = 0; const r = m.alu(m.s, op, A, B, true); const F = OS.FLAGS, fl = r.flagsAfter;
        clear(L.stage);
        const sv = K.svg(900, 300);
        const box = (x, y, w, hh, t, val, hl) => { sv.append(s('rect', { x, y, width: w, height: hh, rx: 8, fill: hl ? '#2c3a1c' : '#1d2945', stroke: hl ? '#ffc145' : '#5a6890', 'stroke-width': 2 }), K.label(x + w / 2, y + 18, t, { 'text-anchor': 'middle', 'font-size': 11, fill: '#8fa3c9', 'font-weight': 700 })); if (val != null) sv.append(K.label(x + w / 2, y + 40, val, { 'text-anchor': 'middle', class: 'mono', 'font-size': 13 })); };
        box(60, 10, 200, 50, 'A', `${bin(A)} = ${A}`); box(400, 10, 200, 50, r.binv ? 'B → inverted (~B)' : 'B', `${bin(r.unit === 'ADDER' ? r.bb : B)} = ${r.unit === 'ADDER' ? r.bb : B}`, r.binv);
        box(40, 110, 260, 70, 'ADDER  carry-in = ' + r.cin, r.unit === 'ADDER' ? `${bin(r.r)}` : '', r.unit === 'ADDER'); box(320, 110, 160, 70, 'LOGIC', r.unit === 'LOGIC' ? bin(r.r) : '', r.unit === 'LOGIC'); box(500, 110, 160, 70, 'SHIFTER', r.unit === 'SHIFT' ? bin(r.r) : '', r.unit === 'SHIFT');
        sv.append(s('path', { d: 'M60,210 L640,210 L600,250 L100,250 Z', fill: '#1a2540', stroke: '#8ea3d4', 'stroke-width': 2 }), K.label(350, 236, `RESULT MUX ← ${r.unit}  :  ${bin(r.r)} = ${r.r} (signed ${r.r > 127 ? r.r - 256 : r.r})${op === 'CMP' ? '  (discarded by CMP)' : ''}`, { 'text-anchor': 'middle', class: 'mono', 'font-size': 12 }));
        [[160, 60, 160, 110], [500, 60, 500, 70, 170, 70, 170, 110], [160, 60, 160, 85, 400, 85, 400, 110], [160, 85, 580, 85, 580, 110], [170, 180, 170, 210], [400, 180, 400, 210], [580, 180, 580, 210]].forEach(p => { const pts = []; for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]); sv.append(K.wire(pts, 0)); });
        ['Z', 'N', 'C', 'V'].forEach((f, i) => { const on = fl & F[f]; sv.append(s('rect', { x: 700, y: 20 + i * 64, width: 160, height: 52, rx: 8, fill: on ? '#1f6a48' : '#222c45', stroke: on ? '#38e08a' : '#5a6890', 'stroke-width': 2 }), K.label(718, 52 + i * 64, f + ' = ' + (on ? 1 : 0), { 'font-size': 18, 'font-weight': 800, fill: on ? '#c9ffe0' : '#8fa3c9' }), K.label(790, 40 + i * 64, { Z: 'zero', N: 'negative', C: op === 'SUB' || op === 'CMP' || op === 'DEC' ? 'borrow' : 'carry', V: 'overflow' }[f], { 'font-size': 10, fill: '#8fa3c9' })); });
        L.stage.append(sv);
        const sA = A > 127 ? A - 256 : A, sB = B > 127 ? B - 256 : B;
        const why = { Z: r.r === 0 ? 'the result is 0' : 'the result is not 0', N: (r.r & 128) ? 'bit 7 of the result is 1' : 'bit 7 is 0', C: r.unit === 'SHIFT' ? `the bit shifted out was ${r.c}` : r.binv ? (r.c ? `${A} < ${op === 'DEC' ? 1 : B} unsigned, a borrow was needed` : `no borrow: ${A} ≥ ${op === 'DEC' ? 1 : B}`) : r.unit === 'ADDER' ? (r.c ? `${A}+${r.bb} = ${A + r.bb} > 255` : 'the sum fits in 8 bits') : 'logic ops clear C', V: r.v ? `signed overflow: ${sA} ${r.binv ? '−' : '+'} ${sB} = ${r.binv ? sA - sB : sA + sB} does not fit in −128..127` : 'no signed overflow' };
        L.stage.append(h('div', { class: 'row', style: { marginTop: '8px' } }, h('div', { class: 'box', style: { flex: 1 } }, h('h5', null, 'Why each flag'), h('ul', null, ['Z', 'N', 'C', 'V'].map(f => h('li', null, h('b', null, f + ': '), why[f])))), h('div', { class: 'box', style: { flex: 1 } }, h('h5', null, 'After CMP A, B the jumps would…'), (() => { const t = m.alu({ FL: 0 }, 'CMP', A, B, true).flagsAfter; return OS.table(['C condition', 'jump', 'taken?'], [['a == b', 'JZ', t & F.Z ? 'yes' : 'no'], ['a != b', 'JNZ', t & F.Z ? 'no' : 'yes'], ['a < b (unsigned)', 'JC', t & F.C ? 'yes' : 'no'], ['a >= b (unsigned)', 'JNC', t & F.C ? 'no' : 'yes'], ['a < b (signed)', 'N XOR V', ((t & F.N) ? 1 : 0) ^ ((t & F.V) ? 1 : 0) ? 'yes' : 'no']]); })())));
        OS.msg(L.explain, op, OS.ISA.OPS[OS.ISA.OP[op]][2] + `<br><br>A = ${A} (${sA} signed), B = ${B} (${sB} signed) → result ${r.r}.`);
      }
      draw();
    } });

  // ================= Call stack =================
  OS.register({ id: 'callstack',
    source: 'CS:APP §3.7 "Procedures"',
    cat: 'machine', icon: '📚', title: 'Function calls & the stack frame', desc: 'Watch fact(3) run: arguments pushed, return addresses saved, frames created and destroyed, values returned in a register. The classic recursion picture, step by step.', tags: 'stack frame recursion call return address local variables arguments ebp rsp calling convention',
    theory: '<p>Each call creates a <b>stack frame</b>: arguments, the return address (pushed by <code>call</code>), the saved frame pointer and local variables. On x86-64 Linux the first 6 integer arguments go in registers (rdi, rsi, rdx, rcx, r8, r9), the return value in rax, and the stack grows down.</p><p>When a function returns, its frame is popped but the bytes stay in memory: a pointer to a local variable becomes a <b>dangling pointer</b> (the "char * already invalid" case from the course).</p><p>Infinite recursion keeps pushing frames until the stack hits its limit: <b>stack overflow</b> (SIGSEGV, 8 MB default on Linux: <code>ulimit -s</code>).</p>',
    mount(el) {
      const L = OS.layout(el, this); let N = 3;
      const P = OS.Player(L.controls, { render: rf });
      const inN = OS.input(N, { type: 'number', min: 0, max: 6, style: { width: '60px' } });
      L.controls.append(h('div', { class: 'group' }, OS.field('fact(n), n =', inN), OS.btn('Generate', 'Prepare the call trace for this n', () => { N = Math.max(0, Math.min(6, +inN.value)); gen(); }, 'primary')));
      const code = ['int fact(int n) {', '    int r;', '    if (n <= 1) return 1;', '    r = n * fact(n - 1);', '    return r;', '}', '', 'int main() {', '    int x = fact(' + N + ');', '    printf("%d", x);', '}'];
      function gen() {
        code[8] = '    int x = fact(' + N + ');';
        const fr = [], stack = [{ fn: 'main', vars: { x: '?' }, ret: 'crt0 (after call main)' }]; let rax = '?', sp = 0x7ffc;
        const snap = (line, msg, hl) => fr.push({ stack: JSON.parse(JSON.stringify(stack)), line, msg, rax, hl });
        snap(8, 'main is running. Its frame holds the local x. RSP points to the top of main\'s frame.');
        function call(n, retLine, caller) {
          stack.push({ fn: 'fact', vars: { n, r: '?' }, ret: caller, arg: n });
          snap(0, `<b>call fact(${n})</b>: the argument ${n} is passed (rdi = ${n}), <code>call</code> pushes the return address (back to ${caller}), and fact sets up a new frame with room for its local r.`, 'new');
          snap(2, `fact(${n}): test n <= 1 → ${n <= 1 ? 'true' : 'false'}.`);
          let v;
          if (n <= 1) { v = 1; rax = 1; snap(2, `Base case: return 1. The return value is placed in register <b>rax</b> = 1.`); }
          else { snap(3, `fact(${n}) needs fact(${n - 1}) first: a new call, the current frame waits.`); const sub = call(n - 1, 3, `fact(${n}) line 4`); v = n * sub; stack[stack.length - 1].vars.r = v; rax = v; snap(3, `Back in fact(${n}): rax = ${sub} came back from fact(${n - 1}). r = ${n} × ${sub} = ${v}.`); snap(4, `return r: rax = ${v}.`); }
          stack.pop();
          snap(retLine, `<b>ret</b>: fact(${n})\'s frame is popped (RSP moves up) and execution continues at the return address. The old bytes are still in memory, but they are garbage now: never return a pointer to a local!`, 'pop');
          return v;
        }
        const v = call(N, 8, 'main line 9');
        stack[0].vars.x = v; snap(8, `x = rax = ${v}.`); snap(9, 'printf prints ' + v + '. Maximum stack depth was ' + (Math.max(N, 1) + 1) + ' frames.');
        P.load(fr);
      }
      function rf(f) {
        clear(L.stage);
        const src = h('div', { class: 'asm', style: { minWidth: '280px' } }, code.map((l, i) => h('div', { class: i === f.line ? 'cur' : '' }, l || ' ')));
        const st = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '340px' } });
        st.append(h('div', { class: 'mono', style: { color: '#8fa3c9', fontSize: '12px' } }, 'high addresses (stack bottom)'));
        f.stack.forEach((fr, i) => { const top = i === f.stack.length - 1; st.append(h('div', { class: 'box', style: { borderColor: top ? '#ffc145' : 'var(--line)', background: top && f.hl === 'new' ? '#2c3a1c' : '#121a2b' } }, h('div', { style: { fontWeight: 700, color: top ? '#ffd98a' : '#9fc0ff' } }, `frame #${i}: ${fr.fn}${fr.arg != null ? '(' + fr.arg + ')' : '()'}`, top ? '   ← RSP' : ''), fr.arg != null ? h('div', { class: 'mono' }, `argument n = ${fr.vars.n}`) : null, h('div', { class: 'mono', style: { color: '#ff9f43' } }, `return address → ${fr.ret}`), h('div', { class: 'mono' }, 'locals: ' + Object.entries(fr.vars).filter(([k]) => k !== 'n').map(([k, v]) => `${k} = ${v}`).join(', ')))); });
        st.append(h('div', { class: 'mono', style: { color: '#8fa3c9', fontSize: '12px' } }, '↓ stack grows towards low addresses'));
        L.stage.append(h('div', { class: 'row' }, src, st, h('div', { class: 'box' }, h('h5', null, 'Registers'), h('div', { class: 'mono', style: { fontSize: '18px' } }, 'rax = ' + f.rax), h('div', { class: 'mono' }, 'depth = ' + f.stack.length))));
        OS.msg(L.explain, 'Line ' + (f.line + 1), f.msg);
      }
      gen();
    } });

  // ================= Pipeline =================
  OS.register({ id: 'pipeline',
    source: 'CS:APP §4.4 "General Principles of Pipelining" and §4.5 "Pipelined Y86-64 Implementations"',
    cat: 'machine', icon: '🏭', title: '5-stage pipeline & hazards', desc: 'IF → ID → EX → MEM → WB like an assembly line. Toggle forwarding and see data hazards cause stalls, and branches flush instructions.', tags: 'pipeline risc mips hazard stall forwarding bypass branch flush cpi',
    theory: '<p>A pipelined CPU overlaps instructions: while one is executing, the next is decoded and the one after is fetched. Ideally one instruction finishes per cycle (CPI = 1).</p><p><b>Data hazard</b>: an instruction needs a result that is not written back yet. Without forwarding it must <b>stall</b> until WB; with <b>forwarding</b> the ALU result is sent directly to the next EX stage. A load followed immediately by a use still needs 1 stall (load-use hazard).</p><p><b>Control hazard</b>: a taken branch is only known in EX, so the 2 instructions fetched after it are <b>flushed</b>. Real CPUs predict branches to avoid this.</p><p>The SIM-8 machine is <i>not</i> pipelined: it does one micro-step at a time.</p>',
    mount(el) {
      const L = OS.layout(el, this); let fwd = true;
      const progs = {
        'Data hazards': ['ADD R1, R2, R3', 'SUB R4, R1, R5', 'AND R6, R1, R7', 'OR  R8, R2, R9', 'XOR R3, R8, R4'],
        'Load-use': ['LW  R1, 0(R2)', 'ADD R3, R1, R4', 'SW  R3, 4(R2)', 'ADD R5, R6, R7'],
        'Branch taken': ['ADD R1, R2, R3', 'BEQ R1, R1, L1', 'SUB R4, R5, R6', 'AND R7, R8, R9', 'L1: OR R2, R3, R4', 'ADD R5, R2, R2'],
        'Independent': ['ADD R1, R2, R3', 'SUB R4, R5, R6', 'AND R7, R8, R9', 'OR  R10, R11, R12', 'XOR R13, R14, R15']
      };
      let pk = 'Data hazards';
      const pSel = OS.select(Object.keys(progs), pk, () => { pk = pSel.value; gen(); });
      const fB = OS.btn('Forwarding: ON', 'Forwarding (bypassing) sends a result from EX/MEM straight to the next instruction\'s EX input, avoiding most stalls.', () => { fwd = !fwd; fB.textContent = 'Forwarding: ' + (fwd ? 'ON' : 'OFF'); fB.classList.toggle('on', fwd); gen(); }, 'on');
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' }, OS.field('program', pSel), fB));
      let sched = [];
      function parse(t) { const m = t.replace(/^\w+:\s*/, '').match(/^(\w+)\s+(.*)$/); const op = m[1], a = m[2].split(',').map(x => x.trim()); if (op === 'LW') return { op, dst: a[0], src: [a[1].match(/\((R\d+)\)/)[1]] }; if (op === 'SW') return { op, dst: null, src: [a[0], a[1].match(/\((R\d+)\)/)[1]] }; if (op === 'BEQ') return { op, dst: null, src: [a[0], a[1]], br: a[2] }; return { op, dst: a[0], src: [a[1], a[2]] }; }
      function gen() {
        const prog = progs[pk]; sched = []; let ifc = 0; const ready = {}; let i = 0; const labels = {}; prog.forEach((t, k) => { const m = t.match(/^(\w+):/); if (m) labels[m[1]] = k; });
        let guard = 0;
        while (i < prog.length && guard++ < 30) {
          const ins = parse(prog[i]); let id = ifc + 1, ex = id + 1, stall = 0, why = '';
          for (const r of ins.src) { if (ready[r] && ready[r].exNeed > ex) { const need = ready[r].exNeed; if (need - ex > stall) { stall = need - ex; why = `${r} from "${ready[r].t}" not ready${fwd ? (ready[r].load ? ' (load-use: data only after MEM)' : '') : ' (no forwarding: wait for WB)'}`; } } }
          ex += stall;
          const e = { t: prog[i], IF: ifc, ID: id, stall, EX: ex, MEM: ex + 1, WB: ex + 2, why };
          sched.push(e);
          if (ins.dst) ready[ins.dst] = { exNeed: fwd ? (ins.op === 'LW' ? ex + 2 : ex + 1) : ex + 3, t: prog[i], load: ins.op === 'LW' };
          if (ins.br) { // resolved in EX: flush the 2 following
            const fl1 = prog[i + 1], fl2 = prog[i + 2];
            if (fl1) sched.push({ t: fl1, IF: ifc + 1 + stall, ID: id + 1 + stall, flush: true, EX: null });
            if (fl2) sched.push({ t: fl2, IF: ifc + 2 + stall, flush: true, EX: null });
            ifc = ex + 1; i = labels[ins.br]; continue;
          }
          ifc = ifc + 1 + stall; i++;
        }
        const end = Math.max(...sched.filter(e => e.WB).map(e => e.WB)) + 1;
        const frames = []; for (let c = 0; c < end; c++) frames.push({ c, end });
        P.load(frames);
      }
      function rf(f) {
        clear(L.stage); const cols = f.end;
        const t = h('table', { class: 'tbl', style: { fontSize: '14px' } }); t.append(h('tr', null, h('th', null, 'instruction'), Array.from({ length: cols }, (_, c) => h('th', { class: c === f.c ? 'hi' : '' }, 'c' + (c + 1)))));
        const col = { IF: '#2a4c99', ID: '#6a3fa0', EX: '#a0522d', MEM: '#1f6a48', WB: '#7a6a1c' };
        sched.forEach(e => {
          const tr = h('tr', null, h('td', { style: { textAlign: 'left' } }, e.t));
          for (let c = 0; c < cols; c++) {
            let st = ''; if (c > f.c) { tr.append(h('td', null, '')); continue; }
            if (e.IF === c) st = 'IF'; else if (e.ID === c) st = 'ID'; else if (e.EX != null && c > e.ID && c < e.EX) st = 'stall'; else if (e.EX === c) st = 'EX'; else if (e.MEM === c) st = 'MEM'; else if (e.WB === c) st = 'WB';
            if (e.flush && st) st = 'flush';
            tr.append(h('td', { style: { background: st === 'stall' ? '#5a2330' : st === 'flush' ? '#333' : col[st] || '', color: '#fff', textDecoration: st === 'flush' ? 'line-through' : '' } }, st === 'stall' ? 'bubble' : st));
          }
          t.append(tr);
        });
        const done = sched.filter(e => e.WB != null && e.WB <= f.c).length, total = sched.filter(e => !e.flush).length;
        const stalls = sched.reduce((a, e) => a + (e.stall || 0), 0), flushes = sched.filter(e => e.flush).length;
        L.stage.append(t, h('div', { class: 'row', style: { marginTop: '10px' } }, h('span', { class: 'pill' }, `cycle ${f.c + 1}`), h('span', { class: 'pill' }, `finished ${done}/${total}`), h('span', { class: 'pill' }, `stall cycles ${stalls}`), h('span', { class: 'pill' }, `flushed ${flushes}`), h('span', { class: 'pill' }, `CPI = ${(f.end - 4) / total > 0 ? ((f.end - 4) / total).toFixed(2) : '-'} (after filling)`)));
        const now = sched.filter(e => [e.IF, e.ID, e.EX, e.MEM, e.WB].includes(f.c) || (e.EX != null && f.c > e.ID && f.c < e.EX));
        const st = sched.find(e => e.stall && f.c > e.ID && f.c < e.EX);
        OS.msg(L.explain, 'Cycle ' + (f.c + 1), now.map(e => { const s2 = e.IF === f.c ? 'fetched' : e.ID === f.c ? 'decoded, registers read' : e.EX === f.c ? 'in the ALU' : e.MEM === f.c ? 'memory access' : e.WB === f.c ? 'result written back' : 'stalled'; return `<code>${e.t}</code>: ${e.flush ? 'flushed (wrong path after the branch)' : s2}`; }).join('<br>') + (st ? `<br><br><b>Stall:</b> ${st.why}.` : ''));
      }
      gen();
    } });

  // ================= Cache =================
  OS.register({ id: 'cache',
    source: 'CS:APP §6.4 "Cache Memories"; LINFO1252 Leçon 4 "structure des ordinateurs"',
    cat: 'machine', icon: '⚡', title: 'CPU cache: hits, misses & mapping', desc: 'Split each address into tag | index | offset, find the set, and see hits, misses and LRU evictions. Compare direct-mapped and set-associative caches on real access patterns.', tags: 'cache line block tag index offset direct mapped set associative lru hit miss locality',
    theory: '<p>RAM is ~100× slower than the CPU, so recently used <b>lines</b> (blocks, e.g. 64 bytes) are kept in a small fast SRAM cache. An address is split into <b>tag | index | offset</b>: the index selects a set, the tag identifies which block is there, the offset selects the byte in the line.</p><p><b>Direct-mapped</b>: 1 line per set, conflicts when two blocks share an index. <b>N-way set-associative</b>: N lines per set, with a replacement policy (LRU).</p><p>Programs are fast thanks to <b>locality</b>: temporal (reuse the same data) and spatial (use neighbours, e.g. iterating an array row by row, not column by column).</p>',
    mount(el) {
      const L = OS.layout(el, this); let lineB = 4, sets = 4, ways = 1;
      const pats = { 'Array scan (spatial locality)': '0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15', 'Loop reuse (temporal)': '0 4 8 0 4 8 0 4 8', 'Conflict (same index)': '0 16 0 16 0 16 32 0', 'Matrix column order': '0 16 32 48 1 17 33 49 2 18 34 50', 'Mixed': '3 7 19 3 35 7 51 19 4 3' };
      const seq = OS.input(pats['Conflict (same index)'], { style: { width: '320px' } });
      const pSel = OS.select(Object.keys(pats), 'Conflict (same index)', () => { seq.value = pats[pSel.value]; gen(); });
      const cfg = OS.select([['4,4,1', 'direct-mapped, 4 sets × 1 way'], ['4,2,2', '2-way, 2 sets'], ['4,1,4', 'fully associative, 4 ways'], ['4,8,1', 'direct-mapped, 8 sets'], ['4,4,2', '2-way, 4 sets (8 lines)']], '4,4,1', () => { [lineB, sets, ways] = cfg.value.split(',').map(Number); gen(); });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' }, OS.field('pattern', pSel), OS.field('addresses', seq, 'Byte addresses accessed, separated by spaces'), OS.field('cache', cfg), OS.btn('Simulate', 'Replay these accesses', () => gen(), 'primary')));
      function gen() {
        const addrs = seq.value.trim().split(/[\s,]+/).map(Number).filter(n => !isNaN(n));
        const ob = Math.log2(lineB), ib = Math.log2(sets);
        const C = Array.from({ length: sets }, () => Array.from({ length: ways }, () => ({ v: 0, tag: 0, lru: 0 })));
        const frames = [{ C: JSON.parse(JSON.stringify(C)), msg: 'Empty (cold) cache: every line is invalid.', hits: 0, miss: 0 }]; let hits = 0, miss = 0;
        addrs.forEach((a, t) => {
          const off = a & (lineB - 1), idx = (a >> ob) & (sets - 1), tag = a >> (ob + ib);
          const set = C[idx]; let w = set.findIndex(l => l.v && l.tag === tag), hit = w >= 0, ev = null;
          if (hit) hits++; else { miss++; w = set.findIndex(l => !l.v); if (w < 0) { w = set.reduce((bi, l, i) => l.lru < set[bi].lru ? i : bi, 0); ev = set[w].tag; } set[w].v = 1; set[w].tag = tag; }
          set[w].lru = t + 1;
          frames.push({ C: JSON.parse(JSON.stringify(C)), a, off, idx, tag, w, hit, ev, hits, miss, ob, ib, msg: `Address ${a} = <code>${bin(tag, 8 - ob - ib)}|${ib ? bin(idx, ib) : ''}|${bin(off, ob)}</code> → tag ${tag}, set ${idx}, offset ${off}. ` + (hit ? '<b style="color:#38e08a">HIT</b>: the tag matches a valid line in the set.' : `<b style="color:#ff5d6c">MISS</b>: block ${a >> ob} (bytes ${(a >> ob) * lineB}–${(a >> ob) * lineB + lineB - 1}) is loaded from RAM` + (ev != null ? `, <b>evicting</b> tag ${ev} (least recently used).` : ' into an empty line.')) });
        });
        P.load(frames);
      }
      function rf(f) {
        clear(L.stage);
        if (f.a != null) { const tb = 8 - f.ob - f.ib; L.stage.append(h('div', { class: 'row', style: { gap: '2px', marginBottom: '10px' } }, [...bin(f.a, 8)].map((b, i) => h('span', { class: 'mono', style: { width: '30px', textAlign: 'center', padding: '6px 0', borderRadius: '4px', fontSize: '15px', background: i < tb ? '#6a3fa0' : i < tb + f.ib ? '#2a4c99' : '#1f6a48' } }, b)), h('span', { style: { marginLeft: '10px' } }, h('span', { class: 'pill', style: { background: '#6a3fa0' } }, 'tag ' + f.tag), h('span', { class: 'pill', style: { background: '#2a4c99' } }, 'index ' + f.idx), h('span', { class: 'pill', style: { background: '#1f6a48' } }, 'offset ' + f.off)))); }
        const t = h('table', { class: 'tbl' }); t.append(h('tr', null, h('th', null, 'set'), Array.from({ length: ways }, (_, w) => h('th', { colspan: 3 }, 'way ' + w))));
        t.append(h('tr', null, h('th', null, ''), Array.from({ length: ways }, () => [h('th', null, 'V'), h('th', null, 'tag'), h('th', null, 'data (block)')])));
        f.C.forEach((set, i) => t.append(h('tr', null, h('td', { class: i === f.idx ? 'hi' : '' }, i), set.map((l, w) => { const cur = i === f.idx && w === f.w; const cls = cur ? (f.hit ? 'hit' : 'miss') : ''; return [h('td', { class: cls }, l.v), h('td', { class: cls }, l.v ? l.tag : '-'), h('td', { class: cls }, l.v ? `bytes ${(l.tag * sets + i) * lineB}–${(l.tag * sets + i) * lineB + lineB - 1}` : '')]; }))));
        const total = f.hits + f.miss;
        L.stage.append(t, h('div', { class: 'row', style: { marginTop: '10px' } }, h('span', { class: 'pill hit' }, 'hits ' + f.hits), h('span', { class: 'pill miss' }, 'misses ' + f.miss), h('span', { class: 'pill' }, 'hit rate ' + (total ? Math.round(100 * f.hits / total) : 0) + '%'), h('span', { class: 'pill' }, `${sets} sets × ${ways} way(s) × ${lineB}-byte lines = ${sets * ways * lineB} bytes`)));
        OS.msg(L.explain, f.a == null ? 'Cold cache' : (f.hit ? 'Hit' : 'Miss') + ' on address ' + f.a, f.msg);
      }
      gen();
    } });

  // ================= Struct layout & alignment =================
  OS.register({ id: 'struct',
    source: 'CS:APP §3.9 "Heterogeneous Data Structures" (structures, data alignment); LINFO1252 Leçon 3 "Gestion de la mémoire"',
    cat: 'machine', icon: '🧱', title: 'Structs, alignment, padding & endianness', desc: 'Type a C struct and see how the compiler lays it out byte by byte on x86-64: alignment rules, padding holes, sizeof, and little-endian byte order.', tags: 'struct sizeof alignment padding endianness little endian pointer 64 bit',
    theory: '<p>On x86-64 Linux (System V ABI), each type must start at an address multiple of its alignment: char 1, short 2, int 4, long/pointer/double 8. The compiler inserts <b>padding</b> between fields, and at the end so that arrays of the struct stay aligned. sizeof includes the padding.</p><p>Reordering fields from largest to smallest alignment usually removes holes. The course\'s malloc rounds sizes to 8 or 16 for the same reason.</p><p><b>Little-endian</b>: the least significant byte is stored at the lowest address.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const TY = { char: 1, bool: 1, short: 2, int: 4, float: 4, long: 8, double: 8, 'char*': 8, 'int*': 8, 'void*': 8, 'long long': 8 };
      const ta = h('textarea', { class: 'code', style: { minHeight: '150px', maxWidth: '360px' } }); ta.value = 'struct student {\n    char  initial;\n    int   id;\n    char  grade;\n    double average;\n    short year;\n    char *name;\n};';
      L.controls.append(h('div', { class: 'group' }, OS.btn('Lay out', 'Compute offsets, padding and sizeof', draw, 'primary'), OS.btn('Sort fields by size', 'Reorder the fields from largest to smallest alignment to remove padding', () => { const f = parse(); f.sort((a, b) => TY[b.t] - TY[a.t]); ta.value = 'struct student {\n' + f.map(x => `    ${x.t.padEnd(6)} ${x.n};`).join('\n') + '\n};'; draw(); })));
      function parse() { return ta.value.split('\n').map(l => l.trim().match(/^(unsigned\s+)?(long long|char|bool|short|int|float|long|double|void)\s*(\*?)\s*(\w+)\s*(\[(\d+)\])?;/)).filter(Boolean).map(m => ({ t: m[3] ? (m[2] === 'char' || m[2] === 'int' ? m[2] + '*' : 'void*') : m[2], n: m[4], cnt: m[6] ? +m[6] : 1 })); }
      function draw() {
        const f = parse(); let off = 0, maxA = 1; const cells = [];
        f.forEach((x, k) => { const a = TY[x.t], sz = a * x.cnt; maxA = Math.max(maxA, a); const pad = (a - off % a) % a; for (let i = 0; i < pad; i++) cells.push({ pad: true }); x.off = off + pad; for (let i = 0; i < sz; i++) cells.push({ k, i, x }); off = x.off + sz; });
        const tail = (maxA - off % maxA) % maxA; for (let i = 0; i < tail; i++) cells.push({ pad: true, tail: true });
        const size = cells.length, padN = cells.filter(c => c.pad).length;
        clear(L.stage);
        const grid = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(8, 64px)', gap: '3px' } });
        cells.forEach((c, i) => grid.append(h('div', { class: 'mono', title: c.pad ? 'padding byte (wasted)' : `${c.x.t} ${c.x.n}, byte ${c.i}`, style: { height: '46px', borderRadius: '5px', fontSize: '11px', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', background: c.pad ? 'repeating-linear-gradient(45deg,#2a2f3d,#2a2f3d 4px,#1d212c 4px,#1d212c 8px)' : OS.palette[c.k % 12] + (c.i ? '99' : ''), color: c.pad ? '#777' : '#fff', border: '1px solid #0006' } }, h('span', { style: { fontSize: '9px', opacity: .7 } }, '+' + i), c.pad ? 'pad' : (c.i === 0 ? c.x.n : '·'))));
        L.stage.append(h('div', { class: 'row' }, ta, h('div', null, h('h5', null, 'Memory, 8 bytes per row (one row = one 64-bit word)'), grid)), h('div', { style: { marginTop: '10px' } }, OS.table(['field', 'type', 'align', 'size', 'offset'], f.map(x => [x.n, x.t, TY[x.t], TY[x.t] * x.cnt, x.off]))));
        const ex = 0x12345678;
        L.stage.append(h('div', { class: 'box', style: { marginTop: '10px' } }, h('h5', null, 'Endianness: int x = 0x12345678 at address 0x1000'), OS.table(['address', '0x1000', '0x1001', '0x1002', '0x1003'], [['little-endian (x86, ARM)', '78', '56', '34', '12'], ['big-endian (network)', '12', '34', '56', '78']])));
        OS.msg(L.explain, `sizeof = ${size} bytes`, `Fields use ${size - padN} bytes, <b>${padN} bytes are padding</b> (${Math.round(100 * padN / size)}%). The struct is aligned on ${maxA} bytes (its largest member), so its size is rounded up to a multiple of ${maxA}${tail ? ` (${tail} byte(s) of tail padding)` : ''}. Try "Sort fields by size".`);
      }
      draw();
    } });
})();
