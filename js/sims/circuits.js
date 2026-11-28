/* circuits.js — digital logic: gates, adders, mux/decoder, SR latch, D flip-flop & register, counter */
(function () {
  'use strict';
  const { h, s, clear, bin } = OS;
  const ON = '#38e08a', OFF = '#4a5675';
  // ---------- circuit drawing kit ----------
  const K = OS.Circuit = {};
  K.wire = (pts, v) => s('polyline', { points: pts.map(p => p.join(',')).join(' '), fill: 'none', stroke: v ? ON : OFF, 'stroke-width': v ? 3 : 2.2, 'stroke-linejoin': 'round' });
  K.dot = (x, y, v) => s('circle', { cx: x, cy: y, r: 3.5, fill: v ? ON : OFF });
  K.label = (x, y, t, o) => s('text', Object.assign({ x, y, fill: '#cfd8ee', 'font-size': 13 }, o || {}), t);
  // gate symbol, left inputs at (x, y+h*0.3) & (x, y+h*0.7); output at (x+w, y+h/2)
  K.gate = function (type, x, y, out, w = 64, hh = 44) {
    const g = s('g');
    const st = { fill: '#1d2945', stroke: out ? ON : '#8ea3d4', 'stroke-width': 2 };
    const neg = /^N|XNOR/.test(type) && type !== 'NOT' || type === 'NOT';
    const bw = neg ? w - 9 : w;
    let d;
    const base = type.replace(/^N(?!OT)/, '').replace('XNOR', 'XOR');
    if (base === 'AND') d = `M${x},${y} L${x + bw / 2},${y} A${bw / 2},${hh / 2} 0 0 1 ${x + bw / 2},${y + hh} L${x},${y + hh} Z`;
    else if (base === 'OR' || base === 'XOR') d = `M${x},${y} Q${x + bw * 0.6},${y} ${x + bw},${y + hh / 2} Q${x + bw * 0.6},${y + hh} ${x},${y + hh} Q${x + bw * 0.3},${y + hh / 2} ${x},${y} Z`;
    else if (type === 'NOT' || base === 'BUF') d = `M${x},${y} L${x + bw},${y + hh / 2} L${x},${y + hh} Z`;
    g.append(s('path', Object.assign({ d }, st)));
    if (base === 'XOR') g.append(s('path', { d: `M${x - 7},${y} Q${x + bw * 0.3 - 7},${y + hh / 2} ${x - 7},${y + hh}`, fill: 'none', stroke: st.stroke, 'stroke-width': 2 }));
    if (neg) g.append(s('circle', { cx: x + bw + 4.5, cy: y + hh / 2, r: 4.5, fill: '#1d2945', stroke: st.stroke, 'stroke-width': 2 }));
    g.append(s('text', { x: x + (type === 'NOT' ? bw * 0.32 : bw * 0.42), y: y + hh / 2 + 4, fill: '#9fb2dd', 'font-size': 9.5, 'text-anchor': 'middle', 'font-weight': 700 }, type));
    return g;
  };
  K.gin = (x, y, hh = 44, i = 0, n = 2) => [x - 2, n === 1 ? y + hh / 2 : y + hh * (i ? 0.72 : 0.28)];
  K.gout = (x, y, w = 64, hh = 44) => [x + w, y + hh / 2];
  K.toggle = function (x, y, v, label, onclick) {
    const g = s('g', { class: 'clickable', onclick });
    g.append(s('rect', { x, y, width: 42, height: 24, rx: 12, fill: v ? '#1f6a48' : '#2a3350', stroke: v ? ON : '#5a6890', 'stroke-width': 2 }),
      s('circle', { cx: x + (v ? 30 : 12), cy: y + 12, r: 9, fill: v ? ON : '#8a96b8' }),
      s('text', { x: x - 8, y: y + 17, fill: '#e6ebf5', 'font-size': 14, 'text-anchor': 'end', 'font-weight': 700 }, label),
      s('text', { x: x + 21, y: y + 40, fill: v ? ON : '#8a96b8', 'font-size': 11, 'text-anchor': 'middle', class: 'mono' }, v ? '1' : '0'),
      s('title', null, 'Click to toggle input ' + label));
    return g;
  };
  K.lamp = function (x, y, v, label) {
    return s('g', null, s('circle', { cx: x, cy: y, r: 15, fill: v ? '#ffe066' : '#2a3350', stroke: v ? '#fff3b0' : '#5a6890', 'stroke-width': 2, filter: v ? 'drop-shadow(0 0 8px #ffe066)' : '' }), s('text', { x: x + 24, y: y + 5, fill: '#e6ebf5', 'font-size': 14, 'font-weight': 700 }, label), s('text', { x, y: y + 5, 'text-anchor': 'middle', 'font-size': 12, fill: v ? '#332b00' : '#8a96b8', class: 'mono', 'font-weight': 700 }, v ? 1 : 0));
  };
  K.svg = (w, hh) => s('svg', { viewBox: `0 0 ${w} ${hh}`, style: { width: '100%', maxWidth: w + 'px', background: '#0c111c', borderRadius: '8px', display: 'block' } });
  const G = { AND: (a, b) => a & b, OR: (a, b) => a | b, NOT: a => 1 - a, NAND: (a, b) => 1 - (a & b), NOR: (a, b) => 1 - (a | b), XOR: (a, b) => a ^ b, XNOR: (a, b) => 1 - (a ^ b) };
  K.G = G;

  // ---------- timing diagram ----------
  K.timing = function (signals, hist, w = 820) {
    const rowH = 34, svg = K.svg(w, signals.length * rowH + 16), n = Math.max(hist.length, 1), dx = Math.min(36, (w - 90) / Math.max(n, 12));
    signals.forEach((sg, r) => {
      const y0 = 10 + r * rowH;
      svg.append(s('text', { x: 8, y: y0 + 19, fill: '#cfd8ee', 'font-size': 12, class: 'mono' }, sg));
      let d = '';
      hist.forEach((hs, i) => { const v = hs[sg] ? 1 : 0, x = 80 + i * dx, y = y0 + (v ? 4 : 24); d += (i ? ` L${x},${y}` : `M${x},${y}`) + ` L${x + dx},${y}`; });
      svg.append(s('path', { d, fill: 'none', stroke: sg === 'CLK' ? '#c77dff' : sg.startsWith('Q') ? '#ffe066' : ON, 'stroke-width': 2 }));
    });
    hist.forEach((hs, i) => { if (hs.edge) svg.append(s('line', { x1: 80 + i * dx, y1: 4, x2: 80 + i * dx, y2: signals.length * rowH + 10, stroke: '#ffffff22', 'stroke-dasharray': '3 3' })); });
    return svg;
  };

  // ================= 1. Logic gates =================
  OS.register({ id: 'gates',
    source: 'CS:APP §4.2 "Logic Design and the Hardware Control Language HCL"',
    cat: 'circuits', icon: '∧', title: 'Logic gates', desc: 'AND, OR, NOT, NAND, NOR, XOR, XNOR: flip the inputs, read the truth table, and see how every gate can be built from NAND alone.', tags: 'boolean truth table nand universal transistor cmos',
    theory: '<p>A logic gate is a small circuit of transistors whose output voltage (0 or 1) is a Boolean function of its inputs. In CMOS, a NAND gate uses 4 transistors: two in series pulling down, two in parallel pulling up.</p><p><b>NAND is universal</b>: NOT a = a NAND a; a AND b = NOT(a NAND b); a OR b = (NOT a) NAND (NOT b). A whole CPU can be made of NAND gates only.</p><p>The ALU in "The Computer" uses these gates: the logic unit is 8 copies of each gate, the inverter on B is 8 XOR gates, and each full adder is 2 XOR + 2 AND + 1 OR.</p>',
    mount(el) {
      const L = OS.layout(el, this); let type = 'AND', a = 0, b = 1;
      const types = Object.keys(G);
      const tb = h('div', { class: 'group' }, types.map(t => { const x = OS.btn(t, `Show the ${t} gate`, () => { type = t; draw(); }); x.dataset.t = t; return x; }));
      L.controls.append(tb, h('div', { class: 'group' }, OS.btn('Toggle A', 'Flip input A between 0 and 1', () => { a ^= 1; draw(); }), OS.btn('Toggle B', 'Flip input B', () => { b ^= 1; draw(); })));
      function draw() {
        tb.querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.t === type));
        const one = type === 'NOT', out = one ? G.NOT(a) : G[type](a, b);
        clear(L.stage);
        const sv = K.svg(760, 300);
        const gx = 300, gy = 100;
        sv.append(K.toggle(80, 96, a, 'A', () => { a ^= 1; draw(); }));
        if (!one) sv.append(K.toggle(80, 164, b, 'B', () => { b ^= 1; draw(); }));
        const i0 = K.gin(gx, gy, 88, 0, one ? 1 : 2), i1 = K.gin(gx, gy, 88, 1);
        sv.append(K.wire([[122, 108], [200, 108], [200, i0[1]], i0], a));
        if (!one) sv.append(K.wire([[122, 176], [200, 176], [200, i1[1]], i1], b));
        sv.append(K.gate(type, gx, gy, out, 128, 88));
        sv.append(K.wire([K.gout(gx, gy, 128, 88), [560, gy + 44]], out), K.lamp(580, gy + 44, out, 'OUT'));
        sv.append(K.label(gx + 64, 240, one ? `OUT = NOT A = ${out}` : `OUT = A ${type} B = ${a} ${type} ${b} = ${out}`, { 'text-anchor': 'middle', 'font-size': 16, class: 'mono' }));
        L.stage.append(sv);
        // truth table
        const rows = one ? [[0], [1]] : [[0, 0], [0, 1], [1, 0], [1, 1]];
        const t = OS.table(one ? ['A', 'OUT'] : ['A', 'B', 'OUT'], rows.map(r => r.concat([one ? G.NOT(r[0]) : G[type](r[0], r[1])])), (ri) => (one ? rows[ri][0] === a : rows[ri][0] === a && rows[ri][1] === b) ? 'hi' : '');
        const nand = { NOT: 'A NAND A', AND: '(A NAND B) NAND (A NAND B)', OR: '(A NAND A) NAND (B NAND B)', NAND: 'A NAND B', NOR: 'NOT of the OR construction (4 NANDs)', XOR: 'X = A NAND B;  (A NAND X) NAND (B NAND X)', XNOR: 'XOR followed by a NOT (5 NANDs)' }[type];
        L.stage.append(h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { class: 'box' }, h('h5', null, 'Truth table'), t), h('div', { class: 'box', style: { flex: 1 } }, h('h5', null, 'Built from NAND gates only'), h('p', { class: 'mono' }, nand), h('h5', null, 'Where it is used in a CPU'), h('p', null, { AND: 'Masking bits (x & 0x0F), the carry of a half adder, enabling a signal only when two conditions hold.', OR: 'Combining interrupt requests, setting bits, the carry of a full adder.', NOT: 'Inverting signals, active-low lines, building NAND/NOR.', NAND: 'The universal gate: real chips are mostly NAND/NOR.', NOR: 'The SR latch (memory!) is two cross-coupled NOR gates. The Z flag is a NOR of all result bits.', XOR: 'The sum bit of an adder, the B-inverter for subtraction, parity, comparing two bits.', XNOR: 'Equality comparator: 1 when both bits are equal.' }[type]))));
        OS.msg(L.explain, type + ' gate', one ? `NOT inverts its single input: A = ${a} → OUT = ${out}.` : `With A = ${a} and B = ${b}, ${type} gives <b>${out}</b>. Green wires carry 1, grey wires carry 0. Click the switches.`);
      }
      draw();
    } });

  // ================= 2. Adders =================
  OS.register({ id: 'adder',
    source: 'CS:APP §4.2 "Logic Design and the Hardware Control Language HCL" (combinational circuits)',
    cat: 'circuits', icon: '⊕', title: 'Half adder, full adder & ripple-carry', desc: 'Build addition from gates: a full adder circuit you can toggle, then an 8-bit ripple-carry adder where you watch the carry travel bit by bit.', tags: 'full adder carry ripple sum xor alu two complement subtraction',
    theory: '<p>A <b>half adder</b> adds two bits: sum = A XOR B, carry = A AND B. A <b>full adder</b> also takes a carry-in: sum = A XOR B XOR Cin, Cout = (A AND B) OR (Cin AND (A XOR B)).</p><p>Chaining 8 full adders gives an 8-bit <b>ripple-carry adder</b>: bit i must wait for the carry of bit i−1, so the delay grows with the width. Real CPUs use carry-lookahead adders to compute the carries in parallel.</p><p><b>Subtraction</b>: A − B = A + (NOT B) + 1. The ALU inverts B with XOR gates and sets carry-in to 1. That is two\'s complement.</p>',
    mount(el) {
      const L = OS.layout(el, this); let a = 1, b = 1, c = 0, A = 105, B = 58, sub = false;
      const P = OS.Player(L.controls, { render: rf });
      const inA = OS.input(A, { type: 'number', min: 0, max: 255, style: { width: '70px' } }), inB = OS.input(B, { type: 'number', min: 0, max: 255, style: { width: '70px' } });
      const subB = OS.btn('Mode: A + B', 'Switch between addition and subtraction (A + ~B + 1).', () => { sub = !sub; subB.textContent = sub ? 'Mode: A − B' : 'Mode: A + B'; gen(); });
      L.controls.append(h('div', { class: 'group' }, OS.field('A', inA, '8-bit number 0..255'), OS.field('B', inB), subB, OS.btn('Compute', 'Prepare the step-by-step ripple of the carry for these numbers.', gen, 'primary')));
      const top = h('div'), bottom = h('div');
      L.stage.append(h('h5', null, 'One full adder (click the switches)'), top, h('h5', { style: { marginTop: '14px' } }, '8-bit ripple-carry adder (use the player: one step = the carry advances one bit)'), bottom);
      function drawFA() {
        clear(top);
        const x1 = a ^ b, s1 = x1 ^ c, a1 = a & b, a2 = x1 & c, co = a1 | a2;
        const sv = K.svg(860, 250);
        sv.append(K.toggle(60, 30, a, 'A', () => { a ^= 1; drawFA(); }), K.toggle(60, 90, b, 'B', () => { b ^= 1; drawFA(); }), K.toggle(60, 170, c, 'Cin', () => { c ^= 1; drawFA(); }));
        // XOR1 at 230,30 ; XOR2 at 470,60 ; AND1 at 230,120; AND2 at 470,140 ; OR at 650,140
        sv.append(K.wire([[102, 42], [180, 42], [180, 42], [228, 42]], a), K.wire([[102, 102], [160, 102], [160, 62], [228, 62]], b));
        sv.append(K.dot(180, 42, a), K.wire([[180, 42], [180, 132], [228, 132]], a), K.dot(160, 102, b), K.wire([[160, 102], [160, 152], [228, 152]], b));
        sv.append(K.gate('XOR', 230, 30, x1), K.gate('AND', 230, 120, a1));
        sv.append(K.wire([[294, 52], [400, 52], [400, 72], [468, 72]], x1), K.dot(400, 72, x1), K.wire([[400, 72], [400, 152], [468, 152]], x1));
        sv.append(K.wire([[102, 182], [430, 182], [430, 92], [468, 92]], c), K.dot(430, 182, c), K.wire([[430, 182], [430, 172], [468, 172]], c));
        sv.append(K.gate('XOR', 470, 60, s1), K.gate('AND', 470, 140, a2));
        sv.append(K.wire([[294, 142], [620, 142], [620, 152], [648, 152]], a1), K.wire([[534, 162], [600, 162], [600, 172], [648, 172]], a2));
        sv.append(K.gate('OR', 650, 140, co));
        sv.append(K.wire([[534, 82], [770, 82]], s1), K.lamp(790, 82, s1, 'Sum'), K.wire([[714, 162], [770, 162]], co), K.lamp(790, 162, co, 'Cout'));
        sv.append(K.label(430, 236, `${a} + ${b} + ${c} = ${a + b + c}  →  Sum ${s1}, Cout ${co}  (binary ${co}${s1})`, { 'text-anchor': 'middle', class: 'mono' }));
        top.append(sv);
      }
      function gen() {
        A = (+inA.value) & 255; B = (+inB.value) & 255;
        const bb = sub ? (~B) & 255 : B; let carry = sub ? 1 : 0; const frames = [];
        const sum = [], cs = [];
        frames.push({ i: -1, sum: [], cs: [], bb, cin0: carry, msg: `Start. ${sub ? `Subtraction: B = ${B} is inverted to ~B = ${bb} (${bin(bb)}) and carry-in = 1.` : 'Carry-in of bit 0 is 0.'} Each step lets the carry ripple one bit further.` });
        for (let i = 0; i < 8; i++) { const ai = (A >> i) & 1, bi = (bb >> i) & 1; const si = ai ^ bi ^ carry; const co = (ai & bi) | (carry & (ai ^ bi)); sum[i] = si; cs[i] = co; frames.push({ i, sum: sum.slice(), cs: cs.slice(), bb, cin0: sub ? 1 : 0, msg: `Bit ${i}: ${ai} + ${bi} + carry ${carry} = ${ai + bi + carry} → sum bit ${si}, carry out ${co}${co ? ' (goes to bit ' + (i + 1) + ')' : ''}.` }); carry = co; }
        const r = sum.reduce((acc, v, i) => acc | (v << i), 0);
        frames[frames.length - 1].msg += `<br><br><b>Result: ${r}</b> (${bin(r)}). ${sub ? `${A} − ${B} = ${(A - B)} ${A < B ? `→ negative, so as 8 bits we get ${r} = ${r - 256} in two\'s complement. Carry out = ${carry}: no carry means a borrow happened (C flag = 1 in SIM-8).` : `Carry out = ${carry}: no borrow.`}` : (carry ? `Carry out = 1: ${A}+${B} = ${A + B} does not fit in 8 bits (the C flag).` : 'No carry out: the result fits in 8 bits.')}`;
        P.load(frames);
      }
      function rf(f) {
        clear(bottom); const sv = K.svg(900, 230); const bb = f.bb;
        for (let i = 7; i >= 0; i--) {
          const x = 40 + (7 - i) * 104, done = i <= f.i, active = i === f.i;
          const ai = (A >> i) & 1, bi = (bb >> i) & 1;
          sv.append(s('rect', { x, y: 60, width: 80, height: 80, rx: 8, fill: active ? '#3a3216' : '#1d2945', stroke: active ? '#ffc145' : done ? ON : '#5a6890', 'stroke-width': 2 }));
          sv.append(K.label(x + 40, 54, 'bit ' + i, { 'text-anchor': 'middle', fill: '#8fa3c9', 'font-size': 11 }), K.label(x + 20, 30, 'a=' + ai, { 'text-anchor': 'middle', class: 'mono', fill: ai ? ON : '#8fa3c9' }), K.label(x + 60, 30, 'b=' + bi, { 'text-anchor': 'middle', class: 'mono', fill: bi ? ON : '#8fa3c9' }));
          sv.append(K.wire([[x + 20, 36], [x + 20, 60]], ai), K.wire([[x + 60, 36], [x + 60, 60]], bi));
          sv.append(K.label(x + 40, 106, 'FA', { 'text-anchor': 'middle', 'font-weight': 700 }));
          const cin = i === 0 ? f.cin0 : f.cs[i - 1];
          if (i > 0 || true) { const cv = i === 0 ? f.cin0 : (i - 1 <= f.i ? f.cs[i - 1] : 0); sv.append(K.wire([[x + 80 + 24, 100], [x + 80, 100]], cv && (i === 0 || i - 1 <= f.i))); if (i === 0) sv.append(K.label(x + 92, 92, 'cin ' + f.cin0, { 'font-size': 10, fill: '#8fa3c9' })); }
          if (done) sv.append(K.wire([[x + 40, 140], [x + 40, 170]], f.sum[i]), K.label(x + 40, 190, String(f.sum[i]), { 'text-anchor': 'middle', 'font-size': 20, class: 'mono', fill: f.sum[i] ? '#ffe066' : '#8fa3c9' }));
          if (i === 7 && f.i === 7) sv.append(K.wire([[x, 100], [x - 24, 100]], f.cs[7]), K.label(x - 30, 90, 'Cout ' + f.cs[7], { 'text-anchor': 'end', 'font-size': 11, fill: f.cs[7] ? ON : '#8fa3c9' }));
        }
        sv.append(K.label(40, 222, `A = ${A} (${bin(A)})   ${sub ? '~B' : 'B'} = ${bb} (${bin(bb)})`, { class: 'mono', fill: '#8fa3c9', 'font-size': 12 }));
        bottom.append(sv);
        OS.msg(L.explain, f.i < 0 ? 'Ripple-carry adder' : 'Bit ' + f.i, f.msg);
      }
      drawFA(); gen();
    } });

  // ================= 3. Mux & decoder =================
  OS.register({ id: 'mux',
    source: 'CS:APP §4.2 "Logic Design and the Hardware Control Language HCL" (multiplexors)',
    cat: 'circuits', icon: '⑂', title: 'Multiplexer & decoder', desc: 'The selectors of the CPU: a 4-to-1 multiplexer picks one input with 2 select bits; a 3-to-8 decoder activates exactly one output line (memory rows, opcodes).', tags: 'mux decoder select address decoder instruction decoder',
    theory: '<p>A <b>multiplexer</b> is a switch controlled by bits: with n select lines it chooses 1 of 2<sup>n</sup> inputs. Inside, each input is ANDed with a decoded select line, and all are ORed. The ALU result mux and the register-file read ports are multiplexers.</p><p>A <b>decoder</b> turns an n-bit number into 2<sup>n</sup> lines with exactly one active. The memory address decoder activates one row of RAM; the instruction decoder activates one micro-program per opcode.</p>',
    mount(el) {
      const L = OS.layout(el, this); let ins = [0, 1, 1, 0], sel = 2, dec = 5;
      L.controls.append(h('div', { class: 'group' }, OS.btn('Select +1', 'Change the 2-bit select value of the multiplexer', () => { sel = (sel + 1) & 3; draw(); }), OS.btn('Decoder +1', 'Change the 3-bit input of the decoder', () => { dec = (dec + 1) & 7; draw(); })));
      function draw() {
        clear(L.stage);
        const sv = K.svg(960, 330);
        sv.append(K.label(20, 22, '4-to-1 MULTIPLEXER', { 'font-weight': 700, fill: '#9fc0ff' }));
        ins.forEach((v, i) => { sv.append(K.toggle(70, 40 + i * 56, v, 'D' + i, () => { ins[i] ^= 1; draw(); }), K.wire([[112, 52 + i * 56], [250, 52 + i * 56]], v && i === sel)); });
        sv.append(s('path', { d: 'M250,30 L330,70 L330,230 L250,270 Z', fill: '#1d2945', stroke: '#8ea3d4', 'stroke-width': 2 }), K.label(290, 154, 'MUX', { 'text-anchor': 'middle', 'font-weight': 700 }));
        ins.forEach((v, i) => sv.append(s('circle', { cx: 256, cy: 52 + i * 56, r: 5, fill: i === sel ? '#ffc145' : '#3a4a75' })));
        const out = ins[sel];
        sv.append(K.wire([[330, 150], [390, 150]], out), K.lamp(410, 150, out, 'Y'));
        sv.append(K.toggle(250, 290, sel >> 1, 'S1', () => { sel ^= 2; draw(); }), K.toggle(320, 290, sel & 1, 'S0', () => { sel ^= 1; draw(); }), K.wire([[271, 290], [271, 258]], sel >> 1), K.wire([[310, 290], [310, 245]], sel & 1));
        sv.append(K.label(410, 200, `select = ${sel >> 1}${sel & 1} = ${sel} → Y = D${sel} = ${out}`, { class: 'mono', 'font-size': 12 }));
        // decoder
        const dx = 560;
        sv.append(K.label(dx, 22, '3-to-8 DECODER', { 'font-weight': 700, fill: '#9fc0ff' }));
        [2, 1, 0].forEach((b, k) => { const v = (dec >> b) & 1; sv.append(K.toggle(dx + 30, 70 + k * 70, v, 'A' + b, () => { dec ^= 1 << b; draw(); }), K.wire([[dx + 72, 82 + k * 70], [dx + 120, 82 + k * 70]], v)); });
        sv.append(s('rect', { x: dx + 120, y: 40, width: 80, height: 260, rx: 8, fill: '#1d2945', stroke: '#8ea3d4', 'stroke-width': 2 }), K.label(dx + 160, 174, 'DEC', { 'text-anchor': 'middle', 'font-weight': 700 }));
        for (let i = 0; i < 8; i++) { const v = i === dec ? 1 : 0; sv.append(K.wire([[dx + 200, 56 + i * 32], [dx + 260, 56 + i * 32]], v), s('circle', { cx: dx + 272, cy: 56 + i * 32, r: 9, fill: v ? '#ffe066' : '#2a3350' }), K.label(dx + 290, 61 + i * 32, 'Y' + i + (v ? '  ← active' : ''), { 'font-size': 12, fill: v ? '#ffe066' : '#8fa3c9' })); }
        L.stage.append(sv);
        L.stage.append(h('div', { class: 'row', style: { marginTop: '8px' } }, h('div', { class: 'box' }, h('h5', null, 'Mux as gates'), h('p', { class: 'mono' }, 'Y = D0·S1̅·S0̅ + D1·S1̅·S0 + D2·S1·S0̅ + D3·S1·S0')), h('div', { class: 'box' }, h('h5', null, 'Decoder as gates'), h('p', { class: 'mono' }, `Y${dec} = ${[2, 1, 0].map(b => (dec >> b) & 1 ? 'A' + b : 'A' + b + '̅').join('·')}  (one AND gate per output)`))));
        OS.msg(L.explain, 'Selecting with bits', `The multiplexer forwards input <b>D${sel}</b> because the select lines read ${sel >> 1}${sel & 1}. The decoder input ${(dec >> 2) & 1}${(dec >> 1) & 1}${dec & 1} = ${dec} activates only line <b>Y${dec}</b>. In RAM, an 8-bit address decoder does the same with 256 lines: one per memory cell.`);
      }
      draw();
    } });

  // ================= 4. SR latch =================
  OS.register({ id: 'srlatch',
    source: 'CS:APP §4.2 "Logic Design and the Hardware Control Language HCL" (memory and clocking)',
    cat: 'circuits', icon: '⇄', title: 'SR latch: how a circuit remembers', desc: 'Two NOR gates feeding each other form the simplest memory. Set, reset, and watch the feedback loop settle step by step (and the forbidden state).', tags: 'sr latch nor feedback memory bistable flip flop',
    theory: '<p>The outputs of two NOR gates are fed back into each other\'s input. With S = R = 0 the loop has two stable states (Q = 0 or Q = 1): the circuit <b>remembers</b> the last command. S = 1 forces Q = 1 (set), R = 1 forces Q = 0 (reset).</p><p>S = R = 1 forces both outputs to 0, which breaks the rule Q̅ = NOT Q; releasing both at the same time gives an unpredictable result (a race). The D latch and D flip-flop are built to avoid this state.</p><p>Every bit of every register in "The Computer" is a flip-flop built on this idea. SRAM cache cells use 6 transistors with the same cross-coupled loop.</p>',
    mount(el) {
      const L = OS.layout(el, this); let S = 0, R = 0, Q = 0, Qn = 1, trace = [];
      const settle = () => { trace = [{ Q, Qn, msg: 'Inputs changed: the gates have not reacted yet.' }]; for (let k = 0; k < 6; k++) { const nQ = G.NOR(R, Qn), nQn = G.NOR(S, Q); const changed = nQ !== Q || nQn !== Qn; Q = nQ; Qn = nQn; trace.push({ Q, Qn, msg: changed ? `Gate delay ${k + 1}: Q = NOR(R=${R}, Q̅) = ${Q}, Q̅ = NOR(S=${S}, Q) = ${Qn}.` : `Stable: nothing changes any more. Q = ${Q}.` }); if (!changed) break; } P.load(trace); };
      const P = OS.Player(L.controls, { render: f => draw(f) });
      L.controls.append(h('div', { class: 'group' }, OS.btn('S = 1 (set)', 'Raise S then release it: stores a 1', () => { S = 1; R = 0; settle(); }), OS.btn('R = 1 (reset)', 'Raise R: stores a 0', () => { S = 0; R = 1; settle(); }), OS.btn('S = R = 0 (hold)', 'Release both inputs: the latch keeps its value', () => { S = 0; R = 0; settle(); }), OS.btn('S = R = 1 (forbidden)', 'Both inputs high: both outputs become 0', () => { S = 1; R = 1; settle(); }, 'danger')));
      function draw(f) {
        clear(L.stage); const q = f.Q, qn = f.Qn;
        const sv = K.svg(760, 300);
        sv.append(K.toggle(70, 50, R, 'R', () => { R ^= 1; settle(); }), K.toggle(70, 226, S, 'S', () => { S ^= 1; settle(); }));
        sv.append(K.gate('NOR', 330, 50, q, 90, 60), K.gate('NOR', 330, 196, qn, 90, 60));
        sv.append(K.wire([[112, 62], [328, 62]], R), K.wire([[112, 238], [328, 244]], S));
        sv.append(K.wire([[420, 80], [560, 80]], q), K.lamp(590, 80, q, 'Q'), K.wire([[420, 226], [560, 226]], qn), K.lamp(590, 226, qn, 'Q̅'));
        sv.append(K.dot(480, 80, q), K.wire([[480, 80], [480, 140], [280, 170], [280, 210], [328, 210]], q));
        sv.append(K.dot(480, 226, qn), K.wire([[480, 226], [480, 166], [300, 136], [300, 96], [328, 96]], qn));
        sv.append(K.label(380, 290, S && R ? '⚠ forbidden: Q and Q̅ are both 0' : S ? 'SET' : R ? 'RESET' : 'HOLD (memory)', { 'text-anchor': 'middle', 'font-weight': 700, fill: S && R ? '#ff5d6c' : '#ffc145' }));
        L.stage.append(sv, h('div', { class: 'box', style: { marginTop: '8px' } }, OS.table(['S', 'R', 'Q next', 'meaning'], [[0, 0, 'Q', 'hold: remember'], [1, 0, 1, 'set'], [0, 1, 0, 'reset'], [1, 1, '0 (Q̅ = 0 too)', 'forbidden']], ri => ([[0, 0], [1, 0], [0, 1], [1, 1]][ri][0] === S && [[0, 0], [1, 0], [0, 1], [1, 1]][ri][1] === R) ? 'hi' : '')));
        OS.msg(L.explain, 'Feedback loop', f.msg + '<br><br>The crossed wires are the secret: each gate\'s output is an input of the other, so the circuit holds its value with no input at all.');
      }
      settle();
    } });

  // ================= 5. D flip-flop & register =================
  OS.register({ id: 'register',
    source: 'CS:APP §4.2 "Logic Design and the Hardware Control Language HCL" (memory and clocking)',
    cat: 'circuits', icon: '⧉', title: 'D flip-flop & 8-bit register', desc: 'A D flip-flop copies D to Q only on the rising edge of the clock. Eight of them sharing a clock and a LOAD signal make a CPU register. Timing diagram included.', tags: 'd flip flop latch clock edge register load timing diagram',
    theory: '<p>A <b>D latch</b> is an SR latch with S = D·EN and R = D̅·EN: while EN = 1, Q follows D (transparent). A <b>D flip-flop</b> chains two latches (master/slave) with opposite enables, so Q only changes at the <b>rising edge</b> of the clock.</p><p>Edge triggering is what makes a synchronous CPU work: all registers sample their inputs at the same instant, then the combinational logic (ALU, muxes) has a whole clock period to compute the next values. The clock frequency is limited by the slowest path between two registers.</p><p>A register = n flip-flops + a LOAD enable (a mux that feeds back Q when LOAD = 0). In "The Computer", a control signal like <code>R0_in</code> is exactly that LOAD.</p>',
    mount(el) {
      const L = OS.layout(el, this); let D = 0, clk = 0, Q = 0, latchQ = 0, hist = [], dbits = [1, 0, 1, 0, 1, 0, 1, 0], reg = 0, load = 1;
      const rec = (edge) => { hist.push({ CLK: clk, D, 'Q (flip-flop)': Q, 'Q (latch)': latchQ, edge }); if (hist.length > 40) hist.shift(); };
      const setD = v => { D = v; if (clk) latchQ = D; rec(false); draw(); };
      const tick = () => { clk = 1; Q = D; latchQ = D; if (load) reg = dbits.reduce((a, b, i) => a | (b << (7 - i)), 0); rec(true); draw(); setTimeout(() => { clk = 0; rec(false); draw(); }, 350); };
      L.controls.append(h('div', { class: 'group' }, OS.btn('Toggle D', 'Change the data input. The flip-flop ignores it until the next rising clock edge; the latch follows it while CLK = 1.', () => setD(D ^ 1)), OS.btn('⏱ Clock tick', 'Send one clock pulse (rising edge then falling edge).', tick, 'primary'), OS.btn('Clear diagram', 'Erase the timing diagram', () => { hist = []; draw(); })));
      function draw() {
        clear(L.stage);
        const sv = K.svg(900, 220);
        sv.append(K.toggle(70, 40, D, 'D', () => setD(D ^ 1)), K.toggle(70, 130, clk, 'CLK', tick));
        sv.append(s('rect', { x: 240, y: 20, width: 150, height: 160, rx: 8, fill: '#1d2945', stroke: '#8ea3d4', 'stroke-width': 2 }), K.label(315, 44, 'D FLIP-FLOP', { 'text-anchor': 'middle', 'font-weight': 700, 'font-size': 12 }), K.label(250, 57, 'D', { 'font-size': 12 }), s('path', { d: 'M240,132 L254,142 L240,152', fill: 'none', stroke: '#8ea3d4', 'stroke-width': 2 }), K.label(258, 146, 'clk ↑', { 'font-size': 11, fill: '#8fa3c9' }));
        sv.append(s('rect', { x: 270, y: 70, width: 50, height: 50, rx: 4, fill: '#24304c', stroke: '#5a6890' }), K.label(295, 99, 'master', { 'text-anchor': 'middle', 'font-size': 9, fill: '#8fa3c9' }), s('rect', { x: 330, y: 70, width: 50, height: 50, rx: 4, fill: '#24304c', stroke: '#5a6890' }), K.label(355, 99, 'slave', { 'text-anchor': 'middle', 'font-size': 9, fill: '#8fa3c9' }));
        sv.append(K.wire([[112, 52], [240, 52]], D), K.wire([[112, 142], [240, 142]], clk), K.wire([[390, 100], [450, 100]], Q), K.lamp(470, 100, Q, 'Q'));
        sv.append(s('rect', { x: 600, y: 20, width: 150, height: 160, rx: 8, fill: '#1d2945', stroke: '#8ea3d4', 'stroke-width': 2, 'stroke-dasharray': '5 4' }), K.label(675, 44, 'D LATCH (EN = CLK)', { 'text-anchor': 'middle', 'font-weight': 700, 'font-size': 11 }), K.label(675, 100, clk ? 'transparent' : 'holding', { 'text-anchor': 'middle', fill: clk ? '#ffc145' : '#8fa3c9' }), K.wire([[560, 52], [600, 52]], D), K.wire([[750, 100], [800, 100]], latchQ), K.lamp(820, 100, latchQ, 'Q'));
        L.stage.append(sv, h('h5', null, 'Timing diagram (each column = one event)'), K.timing(['CLK', 'D', 'Q (flip-flop)', 'Q (latch)'], hist));
        // register
        const rs = K.svg(900, 170);
        rs.append(K.label(20, 20, '8-BIT REGISTER = 8 D flip-flops sharing CLK and LOAD', { 'font-weight': 700, fill: '#9fc0ff', 'font-size': 12 }));
        dbits.forEach((v, i) => { const x = 40 + i * 100; rs.append(K.toggle(x + 20, 30, v, 'D' + (7 - i), () => { dbits[i] ^= 1; draw(); }), K.wire([[x + 41, 70], [x + 41, 90]], v), s('rect', { x: x + 10, y: 90, width: 62, height: 40, rx: 5, fill: '#1d2945', stroke: '#8ea3d4' }), K.label(x + 41, 115, 'DFF', { 'text-anchor': 'middle', 'font-size': 11 }), K.wire([[x + 41, 130], [x + 41, 145]], (reg >> (7 - i)) & 1), K.label(x + 41, 162, String((reg >> (7 - i)) & 1), { 'text-anchor': 'middle', class: 'mono', fill: (reg >> (7 - i)) & 1 ? '#ffe066' : '#8fa3c9', 'font-size': 15 })); });
        L.stage.append(h('div', { class: 'row', style: { alignItems: 'center', marginTop: '10px' } }, OS.btn('LOAD = ' + load, 'When LOAD = 0 the register ignores the clock and keeps its value (this is how R0_in works in the CPU).', () => { load ^= 1; draw(); }, load ? 'on' : ''), h('span', { class: 'mono' }, `D inputs = ${bin(dbits.reduce((a, b, i) => a | (b << (7 - i)), 0))}   stored Q = ${bin(reg)} = ${reg} = 0x${OS.hex(reg)}`)), rs);
        OS.msg(L.explain, 'Edge-triggered memory', `D = ${D}, CLK = ${clk}, flip-flop Q = ${Q}, latch Q = ${latchQ}.<br>Toggle D several times without clocking: the flip-flop does not move. The latch follows D only while CLK is high. Press <b>Clock tick</b> to copy D into Q.`);
      }
      rec(false); draw();
    } });

  // ================= 6. Counter =================
  OS.register({ id: 'counter',
    source: 'CS:APP §4.2 "Logic Design and the Hardware Control Language HCL" (memory and clocking)',
    cat: 'circuits', icon: '⏱', title: 'Binary counter & clock', desc: 'A 4-bit counter made of T flip-flops: each one toggles when all lower bits are 1. The same idea makes the CPU\'s program counter and step sequencer.', tags: 'counter toggle t flip flop clock program counter sequencer frequency divider',
    theory: '<p>A <b>T flip-flop</b> toggles its output on each clock edge when T = 1. In a synchronous binary counter, bit i toggles when all the lower bits are 1 (T<sub>i</sub> = Q<sub>0</sub>·Q<sub>1</sub>·…·Q<sub>i−1</sub>). Bit 0 toggles every tick, bit 1 every 2 ticks, bit 2 every 4: each bit divides the frequency by 2.</p><p>The <b>program counter</b> is a register with a counter (the "+1" incrementer) and a load input (for jumps). The <b>sequencer</b> of the control unit is a small counter that steps T1, T2, T3… through the micro-operations.</p>',
    mount(el) {
      const L = OS.layout(el, this); let q = 0, hist = [], timer = null;
      const tick = () => { const t = [1, q & 1, (q & 3) === 3 ? 1 : 0, (q & 7) === 7 ? 1 : 0]; q = (q + 1) & 15; hist.push({ CLK: 1, Q0: q & 1, Q1: (q >> 1) & 1, Q2: (q >> 2) & 1, Q3: (q >> 3) & 1, edge: true, t }); hist.push({ CLK: 0, Q0: q & 1, Q1: (q >> 1) & 1, Q2: (q >> 2) & 1, Q3: (q >> 3) & 1 }); if (hist.length > 48) hist.splice(0, 2); draw(t); };
      const runB = OS.btn('▶ Run clock', 'Let the clock tick automatically', () => { if (timer) { clearInterval(timer); timer = null; runB.textContent = '▶ Run clock'; } else { timer = setInterval(tick, 500); runB.textContent = '⏸ Stop clock'; } }, 'primary');
      L.controls.append(h('div', { class: 'group' }, OS.btn('⏱ Tick', 'One clock edge: the counter adds 1', () => tick()), runB, OS.btn('Reset', 'Clear all flip-flops to 0', () => { q = 0; hist = []; draw([1, 0, 0, 0]); })));
      function draw(t) {
        clear(L.stage); const sv = K.svg(900, 210);
        for (let i = 0; i < 4; i++) {
          const x = 640 - i * 190, v = (q >> i) & 1;
          sv.append(s('rect', { x, y: 50, width: 110, height: 80, rx: 8, fill: '#1d2945', stroke: t && t[i] ? '#ffc145' : '#8ea3d4', 'stroke-width': 2 }), K.label(x + 55, 72, 'T flip-flop ' + i, { 'text-anchor': 'middle', 'font-size': 11 }), K.label(x + 55, 92, 'T = ' + (t ? t[i] : '?'), { 'text-anchor': 'middle', class: 'mono', 'font-size': 11, fill: t && t[i] ? '#ffc145' : '#8fa3c9' }));
          sv.append(K.wire([[x + 55, 130], [x + 55, 160]], v), K.lamp(x + 55, 176, v, 'Q' + i));
          if (i < 3) sv.append(K.wire([[x - 10, 90], [x - 80, 90]], (q & ((1 << (i + 1)) - 1)) === (1 << (i + 1)) - 1), K.label(x - 45, 82, 'AND', { 'text-anchor': 'middle', 'font-size': 9, fill: '#8fa3c9' }));
        }
        sv.append(K.label(20, 30, `count = ${bin(q, 4)} = ${q}`, { class: 'mono', 'font-size': 18, fill: '#ffe066' }));
        L.stage.append(sv, h('h5', null, 'Timing diagram: each bit runs at half the frequency of the previous one'), K.timing(['CLK', 'Q0', 'Q1', 'Q2', 'Q3'], hist));
        OS.msg(L.explain, 'Counting', `The counter holds ${q}. On the next tick, bit 0 always toggles; bit i toggles only if all lower bits are 1 (highlighted flip-flops had T = 1 at the last edge). After 15 it wraps to 0: an overflow.`);
      }
      draw(null);
      return { destroy() { clearInterval(timer); } };
    } });
})();
