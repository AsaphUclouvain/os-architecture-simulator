/* view.js — "The Computer": interactive von Neumann machine with micro-step data flow,
   memory map, compile & load, devices (keyboard, screen, mouse) and interrupts. */
(function () {
  'use strict';
  const { h, s, clear, hex, bin, chr } = OS;
  const { OPS, LAYOUT, PORT_NAMES } = OS.ISA;
  const F = OS.FLAGS;
  const IBUS = 360, AX = 930, DX = 958, CX = 986;

  // ---------------- component geometry & descriptions ----------------
  const C = {
    R0: { x: 30, y: 66, w: 72, h: 60, t: 'R0', d: 'General-purpose register 0. A register is 8 D flip-flops sharing one clock: it remembers one byte between clock ticks. The compiler uses R0 as the "accumulator" for expression results and return values.', link: 'register' },
    R1: { x: 110, y: 66, w: 72, h: 60, t: 'R1', d: 'General-purpose register 1 (temporary values, pointers).', link: 'register' },
    R2: { x: 190, y: 66, w: 72, h: 60, t: 'R2', d: 'General-purpose register 2.', link: 'register' },
    R3: { x: 270, y: 66, w: 72, h: 60, t: 'R3', d: 'General-purpose register 3.', link: 'register' },
    FLAGS: { x: 364, y: 66, w: 124, h: 60, t: 'FLAGS', d: 'Status register. Z = result was zero, N = bit 7 set (negative in two\'s complement), C = carry out (or borrow for SUB/CMP), V = signed overflow, IE = interrupts enabled. Conditional jumps read these bits.' },
    PC: { x: 500, y: 66, w: 80, h: 60, t: 'PC', d: 'Program Counter: the address of the NEXT instruction to fetch. It is incremented after each byte fetched and overwritten by jumps, calls and returns.' },
    INC: { x: 596, y: 74, w: 48, h: 44, t: '+1', d: 'Incrementer: a small dedicated adder that computes PC + 1 without using the ALU, so fetching can overlap with other work.' },
    SP: { x: 660, y: 66, w: 90, h: 60, t: 'SP', d: 'Stack Pointer: the address of the top of the stack. The stack grows DOWN from 0xF0: PUSH decrements SP then writes; POP reads then increments.' },
    MAR: { x: 784, y: 46, w: 108, h: 54, t: 'MAR', d: 'Memory Address Register: the only register connected to the address bus. Whatever is in MAR selects the memory cell or I/O port for the next read/write.' },
    MDR: { x: 784, y: 112, w: 108, h: 54, t: 'MDR', d: 'Memory Data Register: the buffer between the internal bus and the external data bus. Data read from memory lands here; data to write is placed here first.' },
    IR: { x: 30, y: 196, w: 210, h: 104, t: 'IR  instruction register', d: 'Instruction Register: holds the 2-byte instruction being executed. Byte 0 = opcode (6 bits) + destination register (2 bits); byte 1 = operand (constant, address, port or source register).' },
    DEC: { x: 256, y: 196, w: 150, h: 104, t: 'DECODER', d: 'Instruction decoder: turns the 6-bit opcode into "which micro-program to run" (one output line per instruction, like a 6-to-64 decoder).', link: 'mux' },
    SEQ: { x: 420, y: 196, w: 150, h: 104, t: 'SEQUENCER', d: 'Sequencer (step counter): counts the micro-steps T1, T2, … of the current instruction. Together with the decoder output it decides which control signals are active at each clock tick. It also evaluates the condition of conditional jumps.', link: 'counter' },
    CTRL: { x: 584, y: 210, w: 186, h: 90, t: 'CONTROL SIGNALS', d: 'Control signal generator: the wires that open tri-state buffers ("X_out": X drives the bus), enable register loads ("X_in"), choose the ALU function and send MEMR/MEMW/IOR/IOW on the control bus.' },
    IRQL: { x: 784, y: 210, w: 108, h: 90, t: 'INTERRUPT LOGIC', d: 'Interrupt logic: at the end of every instruction, if IE = 1 and the IRQ line is high, the sequencer runs the interrupt micro-program instead of a fetch.' },
    A: { x: 40, y: 418, w: 120, h: 50, t: 'A latch', d: 'ALU operand register A: holds the first operand stable while the ALU computes.' },
    B: { x: 250, y: 418, w: 120, h: 50, t: 'B latch', d: 'ALU operand register B: holds the second operand.' },
    FUNC: { x: 410, y: 418, w: 150, h: 50, t: 'ALU OP DECODER', d: 'ALU function decoder: from the opcode it sets the inverter, the carry-in and which unit the result multiplexer selects.' },
    FLAGL: { x: 576, y: 418, w: 140, h: 50, t: 'FLAG LOGIC', d: 'Flag logic: Z = NOR of all 8 result bits; N = bit 7; C = carry out of the adder (inverted for subtraction = borrow) or bit shifted out; V = carry into bit 7 XOR carry out of bit 7.' },
    BINV: { x: 250, y: 486, w: 120, h: 44, t: 'B / ~B', d: 'Conditional inverter (8 XOR gates): passes B unchanged for ADD, or inverts every bit for SUB/CMP. Together with carry-in = 1 this computes A + ~B + 1 = A − B.', link: 'adder' },
    CIN: { x: 386, y: 486, w: 84, h: 44, t: 'carry in', d: 'Carry-in of bit 0: 0 for ADD, 1 for SUB/CMP (the "+1" of two\'s complement).' },
    ADDER: { x: 30, y: 548, w: 400, h: 108, t: '8-bit ripple-carry adder (8 full adders)', d: 'Eight full adders chained by their carries. Each one adds a_i + b_i + carry_in and produces sum_i and carry_out → next bit. Click a full adder cell to open its circuit.', link: 'adder' },
    LOGIC: { x: 444, y: 548, w: 130, h: 108, t: 'LOGIC UNIT', d: 'Logic unit: 8 AND, 8 OR, 8 XOR and 8 NOT gates working on all bits in parallel.', link: 'gates' },
    SHIFT: { x: 586, y: 548, w: 130, h: 108, t: 'SHIFTER', d: 'Shifter: just wires! Each output bit takes its neighbour\'s value; the bit falling off the end goes to the carry flag.' },
    RMUX: { x: 160, y: 676, w: 440, h: 44, t: 'RESULT MUX', d: 'Result multiplexer: all units compute at the same time; the mux selects which unit\'s output becomes RES.', link: 'mux' },
    MEM: { x: 1010, y: 18, w: 456, h: 240, t: 'RAM  256 × 8 bits', d: 'Main memory: 256 cells of one byte. The address decoder activates exactly one row; MEMR copies the cell to the data bus, MEMW copies the data bus into the cell. Click to open the full memory map.' },
    KBDC: { x: 1010, y: 282, w: 230, h: 100, t: 'KEYBOARD CONTROLLER', d: 'Keyboard controller: when you press a key, the keyboard sends a scan code; the controller stores the character in its buffer, sets STATUS = 1 and raises its IRQ request. The CPU reads port KBD_DATA (1) to get the key. A key is DATA, never an instruction: instructions always come from memory.' },
    KBD: { x: 1258, y: 292, w: 208, h: 80, t: 'keyboard', d: 'The keyboard device. Click it (or type while the machine view is focused) to press a key.' },
    SCRC: { x: 1010, y: 400, w: 230, h: 100, t: 'SCREEN CONTROLLER', d: 'Screen (display) controller: writing a byte to port SCREEN (2) stores the character in video memory at the cursor and advances it. Port CURSOR (3) moves the cursor. The controller continuously redraws the screen from video memory.' },
    SCREEN: { x: 1258, y: 396, w: 208, h: 116, t: 'screen', d: 'The monitor: a 32×8 text display.' },
    MOUSEC: { x: 1010, y: 524, w: 230, h: 96, t: 'MOUSE CONTROLLER', d: 'Mouse controller: a click latches the column (MOUSE_X, port 4) and row (MOUSE_Y, port 5) and raises an interrupt request. Reading MOUSE_Y acknowledges it.' },
    MOUSE: { x: 1300, y: 530, w: 70, h: 90, t: 'mouse', d: 'The mouse. Click on the big screen below the diagram to click at that position.' },
    PIC: { x: 1010, y: 644, w: 230, h: 110, t: 'INTERRUPT CONTROLLER', d: 'Interrupt controller (PIC): collects requests from devices (bit 0 keyboard, bit 1 mouse) into one IRQ line to the CPU, and tells the CPU who interrupted via port IRQ_CAUSE (6).' }
  };
  const DEV = { MEM: 1, KBDC: 1, SCRC: 1, MOUSEC: 1, PIC: 1 };
  const ctr = id => { const c = C[id]; return [c.x + c.w / 2, c.y + c.h / 2]; };
  const devY = id => C[id].y + C[id].h / 2;
  function stubPoint(id) { // where a component meets the internal bus
    const c = C[id];
    if (id === 'RMUX') return [[c.x + c.w, c.y + c.h / 2], [744, c.y + c.h / 2], [744, IBUS]];
    if (id === 'IR') return [[c.x + c.w / 2, c.y + c.h], [c.x + c.w / 2, IBUS]];
    const x = c.x + c.w / 2;
    return c.y > IBUS ? [[x, c.y], [x, IBUS]] : [[x, c.y + c.h], [x, IBUS]];
  }
  function route(from, to, lane) {
    if (from === 'VEC') from = 'IRQL';
    if (lane === 'i') { const a = stubPoint(from), b = stubPoint(to).slice().reverse(); return a.concat(b); }
    if (lane === 'q') return [[C.PIC.x, devY('PIC') + 30], [1000, devY('PIC') + 30], [1000, 268], [C.IRQL.x + C.IRQL.w, 268]];
    if (lane === 'a' || lane === 'd') {
      const toDev = !!DEV[to], dev = toDev ? to : from, cpu = toDev ? from : to;
      const busX = lane === 'a' ? AX : DX, dy = devY(dev) + (lane === 'a' ? -14 : 0);
      const cy = lane === 'a' ? C.MAR.y + C.MAR.h / 2 : C.MDR.y + C.MDR.h / 2;
      const p = [ctr(cpu), [892, cy], [busX, cy], [busX, dy], [1010, dy], ctr(dev)];
      return toDev ? p : p.reverse();
    }
    return [ctr(from), ctr(to)];
  }

  // ---------------- view ----------------
  function mount(host) {
    let M = null, img = null, timer = null, speed = 450, runMode = 'micro', anims = [], selected = null, tab = 'machine', inspected = null, kbdFocus = true;
    let progKey = 'C: All the segments (data, bss, heap, stack, recursion)';
    let srcText = OS.EXAMPLES[progKey].src, lang = 'c', lastAsm = '';

    // ---- controls ----
    const controls = h('div', { class: 'controls' });
    const help = OS.helpBar(host);
    const progSel = OS.select(Object.keys(OS.EXAMPLES), progKey, () => { progKey = progSel.value; srcText = OS.EXAMPLES[progKey].src; lang = OS.EXAMPLES[progKey].lang; editor.value = srcText; langSel.value = lang; build(true); });
    const runB = OS.btn('▶ Run', 'Run continuously at the chosen speed (animated). Click again to pause.', () => toggleRun(), 'primary');
    const modeSel = OS.select([['micro', 'run by micro-step'], ['instr', 'run by instruction'], ['fast', 'run fast (no animation)']], 'micro', () => { runMode = modeSel.value; if (timer) { pause(); play(); } });
    modeSel.title = 'What one tick of Run does: one micro-step (slowest, shows every bus transfer), one whole instruction, or many instructions per frame.';
    modeSel.setAttribute('data-help', modeSel.title);
    const spd = h('input', { type: 'range', min: 40, max: 1500, value: 1540 - speed, title: 'Speed', 'data-help': 'Animation speed: right = faster.' });
    spd.addEventListener('input', () => { speed = 1540 - (+spd.value); if (timer) { pause(); play(); } });
    const statusEl = h('span', { class: 'pill mono' });
    controls.append(
      h('div', { class: 'group' }, h('span', null, 'Program'), progSel),
      h('div', { class: 'group' },
        OS.btn('↺ Reset', 'Reload the program into memory and reset the CPU (PC = 0x08, SP = 0xF0, registers = 0).', () => { pause(); build(false); }),
        OS.btn('◀ Back', 'Undo the last micro-step (time travel: the whole machine state is restored).', () => { pause(); if (M.back()) render(true); }),
        OS.btn('Micro-step', 'Execute ONE micro-step (one clock tick): a single register transfer such as MAR ← PC, with the data moving on the buses.', () => { pause(); step('micro'); }),
        OS.btn('Instruction', 'Execute the rest of the current instruction (fetch + decode + execute).', () => { pause(); step('instr'); }),
        runB, modeSel, h('span', { class: 'speedlbl' }, 'speed', spd)),
      h('div', { class: 'group' },
        OS.btn('⌨ Key', 'Press a key on the virtual keyboard (you can also just type on your keyboard while this page is open).', () => { const k = prompt('Key to press:', 'a'); if (k) { for (const c of k) M.key(c.charCodeAt(0)); render(false); } }),
        OS.btn('⏎ Enter', 'Press Enter (newline, code 10).', () => { M.key(10); render(false); }),
        statusEl));

    // ---- tabs ----
    const tabs = h('div', { class: 'mtabs' });
    const panes = {};
    [['machine', '1 · Machine & data flow', 'The whole computer: CPU internals, buses, memory and devices. Watch each micro-step move data.'],
     ['memory', '2 · Memory map', 'All 256 bytes as a table, coloured by segment: text, rodata, data, bss, heap, stack, OS area.'],
     ['code', '3 · Code → compile → load', 'Write C or assembly, compile it, see the machine code and how the loader places each segment in memory.'],
     ['isa', '4 · Instruction set', 'Every instruction of the SIM-8 CPU with its binary encoding.']].forEach(([id, label, hp]) => {
      const b = OS.btn(label, hp, () => showTab(id)); b.dataset.tab = id; tabs.append(b);
      panes[id] = h('div', { class: 'stage', style: { display: 'none', borderTopLeftRadius: '0' } });
    });
    host.append(controls, help, tabs, ...Object.values(panes));
    function showTab(id) { tab = id; Object.entries(panes).forEach(([k, p]) => p.style.display = k === id ? '' : 'none'); tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === id)); render(false); }

    // ================= MACHINE PANE =================
    const svg = s('svg', { viewBox: '0 0 1480 780', style: { width: '100%', minWidth: '980px', display: 'block', background: '#0c111c', borderRadius: '8px' } });
    const defs = s('defs', null,
      s('marker', { id: 'arrA', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' }, s('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#ffc145' })),
      s('filter', { id: 'glow' }, s('feGaussianBlur', { stdDeviation: 3, result: 'b' }), s('feMerge', null, s('feMergeNode', { in: 'b' }), s('feMergeNode', { in: 'SourceGraphic' }))));
    svg.append(defs);
    const gWires = s('g'), gComps = s('g'), gAnim = s('g');
    svg.append(gWires, gComps, gAnim);
    const V = {}; // value text nodes
    const boxes = {};
    // frames
    const frame = (x, y, w, hh, label, col) => { gWires.append(s('rect', { x, y, width: w, height: hh, rx: 12, fill: col || '#111a2b', stroke: '#2f3d5f', 'stroke-dasharray': '6 4' }), s('text', { x: x + 10, y: y + 18, fill: '#7f8fb3', 'font-size': 13, 'font-weight': 700, 'letter-spacing': 1 }, label)); };
    frame(8, 8, 900, 764, '', '#0f1726');
    gWires.append(s('text', { x: 18, y: 28, fill: '#9fc0ff', 'font-size': 15, 'font-weight': 800, 'letter-spacing': 2 }, 'CPU  ·  SIM-8'));
    frame(20, 40, 336, 96, '');
    gWires.append(s('text', { x: 30, y: 58, fill: '#7f8fb3', 'font-size': 11, 'font-weight': 700 }, 'REGISTER FILE (4 × 8 flip-flops)'));
    frame(20, 176, 882, 134, '');
    gWires.append(s('text', { x: 30, y: 192, fill: '#7f8fb3', 'font-size': 11, 'font-weight': 700 }, 'CONTROL UNIT'));
    frame(20, 396, 708, 370, '');
    gWires.append(s('text', { x: 30, y: 412, fill: '#7f8fb3', 'font-size': 11, 'font-weight': 700 }, 'ALU — ARITHMETIC & LOGIC UNIT'));
    // internal bus
    const ibus = s('line', { x1: 22, y1: IBUS, x2: 896, y2: IBUS, stroke: '#3c4c74', 'stroke-width': 9, 'stroke-linecap': 'round' });
    gWires.append(ibus, s('text', { x: 360, y: IBUS - 9, fill: '#7f8fb3', 'font-size': 11 }, 'INTERNAL DATA BUS (8 bits)'));
    const ibusVal = s('text', { x: 560, y: IBUS + 20, fill: '#ffc145', 'font-size': 12, class: 'mono' }, '');
    gWires.append(ibusVal);
    const stubs = {};
    ['R0', 'R1', 'R2', 'R3', 'FLAGS', 'PC', 'SP', 'MAR', 'MDR', 'IR', 'A', 'B', 'RMUX'].forEach(id => {
      const p = stubPoint(id);
      stubs[id] = s('polyline', { points: p.map(q => q.join(',')).join(' '), fill: 'none', stroke: '#33416a', 'stroke-width': 4 });
      gWires.append(stubs[id]);
    });
    // internal direct wires
    const wire = (pts, col, w) => { const e = s('polyline', { points: pts.map(q => q.join(',')).join(' '), fill: 'none', stroke: col || '#2a3658', 'stroke-width': w || 2 }); gWires.append(e); return e; };
    wire([[580, 96], [596, 96]]); wire([[644, 96], [660, 96]]);
    wire([[100, 468], [100, 548]]); wire([[310, 468], [310, 486]]); wire([[310, 530], [310, 548]]); wire([[428, 530], [428, 548]]);
    wire([[160, 443], [200, 443], [200, 520], [509, 520], [509, 548]]); wire([[200, 520], [651, 520], [651, 548]]);
    wire([[310, 530], [370, 540], [470, 540], [509, 548]]);
    wire([[230, 656], [230, 676]]); wire([[509, 656], [509, 676]]); wire([[651, 656], [651, 676]]);
    wire([[485, 468], [485, 486], [470, 500]], '#4a3a66'); wire([[646, 468], [646, 520]], '#4a3a66');
    wire([[240, 248], [256, 248]]); wire([[406, 248], [420, 248]]); wire([[570, 248], [584, 248]]); wire([[770, 255], [784, 255]]);
    wire([[485, 300], [485, 418]], '#4a3a66', 2); // ALU function select from decoder
    // system buses
    const busLine = (x, col, label) => { const l = s('line', { x1: x, y1: 20, x2: x, y2: 768, stroke: col, 'stroke-width': 7, opacity: .45, 'stroke-linecap': 'round' }); gWires.append(l, s('text', { x: x + 4, y: 776, fill: col, 'font-size': 10, transform: `rotate(-90 ${x + 4} 776)` }, label)); return l; };
    const abus = busLine(AX, '#ff9f43', 'ADDRESS BUS (8)'), dbus = busLine(DX, '#4f8cff', 'DATA BUS (8)'), cbus = busLine(CX, '#c77dff', 'CONTROL BUS (MEMR MEMW IOR IOW INTA)');
    wire([[892, 73], [AX, 73]], '#ff9f43', 4); wire([[892, 139], [DX, 139]], '#4f8cff', 4); wire([[770, 214], [CX, 214]], '#c77dff', 3);
    const busVals = { a: s('text', { x: AX - 8, y: 14, fill: '#ff9f43', 'font-size': 11, class: 'mono', 'text-anchor': 'end' }), d: s('text', { x: DX + 2, y: 14, fill: '#4f8cff', 'font-size': 11, class: 'mono' }), c: s('text', { x: CX + 10, y: 278, fill: '#c77dff', 'font-size': 11, class: 'mono' }) };
    Object.values(busVals).forEach(t => gWires.append(t));
    Object.keys(DEV).forEach(id => { const y = devY(id); wire([[AX, y - 14], [1010, y - 14]], '#ff9f43', 2.5); wire([[DX, y], [1010, y]], '#4f8cff', 2.5); wire([[CX, y + 14], [1010, y + 14]], '#c77dff', 2.5); });
    const irqWire = s('polyline', { points: route('PIC', 'IRQL', 'q').map(q => q.join(',')).join(' '), fill: 'none', stroke: '#ff5d6c', 'stroke-width': 2, 'stroke-dasharray': '5 4' });
    gWires.append(irqWire, s('text', { x: 1002, y: 262, fill: '#ff5d6c', 'font-size': 10, 'text-anchor': 'end' }, 'IRQ'));
    wire([[1240, 332], [1258, 332]], '#556', 3); wire([[1240, 450], [1258, 450]], '#556', 3); wire([[1240, 572], [1300, 572]], '#556', 3);
    wire([[1125, 382], [1125, 398]], '#ff5d6c55', 1); // decorative

    // components
    function comp(id, kind) {
      const c = C[id];
      const g = s('g', { class: 'clickable', onclick: (e) => { selected = id; showInfo(id, e); render(false); } });
      const r = kind === 'trap' ? s('path', { d: `M${c.x},${c.y} L${c.x + c.w},${c.y} L${c.x + c.w - 30},${c.y + c.h} L${c.x + 30},${c.y + c.h} Z`, fill: '#1a2540', stroke: '#3a4a75', 'stroke-width': 1.5 })
        : kind === 'circle' ? s('ellipse', { cx: c.x + c.w / 2, cy: c.y + c.h / 2, rx: c.w / 2, ry: c.h / 2, fill: '#1a2540', stroke: '#3a4a75', 'stroke-width': 1.5 })
          : s('rect', { x: c.x, y: c.y, width: c.w, height: c.h, rx: 7, fill: DEV[id] ? '#16233a' : '#1a2540', stroke: '#3a4a75', 'stroke-width': 1.5 });
      g.append(r);
      if (kind !== 'circle') g.append(s('text', { x: c.x + 7, y: c.y + 14, fill: '#8da2cf', 'font-size': 10.5, 'font-weight': 700 }, c.t));
      else g.append(s('text', { x: c.x + c.w / 2, y: c.y + c.h / 2 + 5, fill: '#cfe0ff', 'font-size': 15, 'font-weight': 800, 'text-anchor': 'middle' }, c.t));
      const v = s('g'); g.append(v); V[id] = v; boxes[id] = r;
      g.append(s('title', null, c.d));
      gComps.append(g);
    }
    Object.keys(C).forEach(id => comp(id, id === 'RMUX' ? 'trap' : id === 'INC' ? 'circle' : null));
    const T = (x, y, txt, o) => s('text', Object.assign({ x, y, fill: '#e6ebf5', 'font-size': 12 }, o || {}), txt);
    const M_ = (x, y, txt, o) => T(x, y, txt, Object.assign({ class: 'mono' }, o || {}));

    // value renderers
    function regView(id, val, opt) {
      const c = C[id], g = clear(V[id]);
      g.append(M_(c.x + c.w / 2, c.y + 36, '0x' + hex(val, 2), { 'font-size': 17, 'font-weight': 700, 'text-anchor': 'middle', fill: '#fff' }));
      g.append(M_(c.x + c.w / 2, c.y + 52, bin(val, 8), { 'font-size': 9.5, 'text-anchor': 'middle', fill: '#8fa3c9' }));
      if (opt) g.append(T(c.x + c.w - 6, c.y + 14, opt, { 'font-size': 10, 'text-anchor': 'end', fill: '#ffc145' }));
    }
    // pictograms
    (function pictos() {
      const k = C.KBD; const g = V.KBD;
      const rows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
      rows.forEach((r, ri) => [...r].forEach((ch, ci) => {
        const x = k.x + 10 + ri * 8 + ci * 19, y = k.y + 20 + ri * 18;
        const kk = s('g', { class: 'clickable', onclick: (e) => { e.stopPropagation(); M.key(ch.toLowerCase().charCodeAt(0)); render(false); } }, s('rect', { x, y, width: 16, height: 15, rx: 3, fill: '#24304c', stroke: '#4a5a85' }), T(x + 8, y + 11, ch, { 'font-size': 9, 'text-anchor': 'middle', fill: '#cdd8f0' }));
        gComps.append(kk);
      }));
      const mm = C.MOUSE; gComps.append(s('rect', { x: mm.x + 12, y: mm.y + 20, width: 46, height: 64, rx: 23, fill: '#24304c', stroke: '#4a5a85' }), s('line', { x1: mm.x + 35, y1: mm.y + 20, x2: mm.x + 35, y2: mm.y + 44, stroke: '#4a5a85' }), s('line', { x1: mm.x + 12, y1: mm.y + 44, x2: mm.x + 58, y2: mm.y + 44, stroke: '#4a5a85' }));
    })();

    function renderSVG(st, last) {
      const info = last ? last.info : { mv: [] };
      const act = new Set(); (info.mv || []).forEach(m => { act.add(m[0]); act.add(m[1]); });
      Object.entries(boxes).forEach(([id, r]) => { const on = act.has(id); r.setAttribute('stroke', on ? '#ffc145' : (selected === id ? '#7fb0ff' : '#3a4a75')); r.setAttribute('stroke-width', on ? 3 : (selected === id ? 2.5 : 1.5)); r.setAttribute('filter', on ? 'url(#glow)' : ''); });
      const iMoves = (info.mv || []).filter(m => m[2] != null && m[3] === 'i');
      ibus.setAttribute('stroke', iMoves.length ? '#c9a23a' : '#3c4c74');
      ibusVal.textContent = iMoves.length ? iMoves.map(m => `${m[0] === 'RMUX' ? 'RES' : m[0]} → ${m[1]} : 0x${hex(m[2])}`).join('   ') : '';
      Object.entries(stubs).forEach(([id, p]) => { const on = iMoves.some(m => m[0] === id || m[1] === id); p.setAttribute('stroke', on ? '#ffc145' : '#33416a'); });
      abus.setAttribute('opacity', info.abus != null ? 1 : .35); dbus.setAttribute('opacity', info.dbus != null ? 1 : .35); cbus.setAttribute('opacity', info.ctrl && info.ctrl.some(c => /MEM|IO|INTA/.test(c)) ? 1 : .35);
      busVals.a.textContent = info.abus != null ? `A = 0x${hex(info.abus)}${info.io ? ' (port ' + (PORT_NAMES[info.abus] || info.abus) + ')' : ''}` : '';
      busVals.d.textContent = info.dbus != null ? `D = 0x${hex(info.dbus)} ${bin(info.dbus)}` : '';
      busVals.c.textContent = (info.ctrl || []).filter(c => /MEM|IO|INTA/.test(c)).join(' ');
      const pend = M.pending(st);
      irqWire.setAttribute('stroke-width', pend ? 4 : 2); irqWire.setAttribute('opacity', pend ? 1 : .5);
      ['R0', 'R1', 'R2', 'R3'].forEach((id, i) => regView(id, st.R[i], String(st.R[i])));
      regView('PC', st.PC); regView('SP', st.SP); regView('MAR', st.MAR); regView('MDR', st.MDR, chr(st.MDR));
      regView('A', st.A, String(st.A)); regView('B', st.B, String(st.B));
      clear(V.INC);
      // flags
      { const c = C.FLAGS, g = clear(V.FLAGS); ['Z', 'N', 'C', 'V', 'IE'].forEach((f, i) => { const on = st.FL & F[f]; g.append(s('rect', { x: c.x + 6 + i * 23, y: c.y + 22, width: 20, height: 30, rx: 4, fill: on ? '#38c793' : '#222c45', stroke: '#3a4a75' }), T(c.x + 16 + i * 23, c.y + 42, f, { 'font-size': f === 'IE' ? 9 : 12, 'text-anchor': 'middle', 'font-weight': 700, fill: on ? '#062' : '#6f7ea3' })); }); }
      // IR
      { const c = C.IR, g = clear(V.IR); const op = st.IR0 >> 2;
        const fx = c.x + 8; const bits = bin(st.IR0, 8);
        g.append(T(fx, c.y + 32, 'opcode', { 'font-size': 9, fill: '#8fa3c9' }), T(fx + 86, c.y + 32, 'rd', { 'font-size': 9, fill: '#8fa3c9' }), T(fx + 116, c.y + 32, 'operand', { 'font-size': 9, fill: '#8fa3c9' }));
        g.append(s('rect', { x: fx, y: c.y + 36, width: 82, height: 22, rx: 3, fill: '#3b2a5c' }), M_(fx + 41, c.y + 52, bits.slice(0, 6), { 'text-anchor': 'middle', 'font-size': 12 }));
        g.append(s('rect', { x: fx + 84, y: c.y + 36, width: 28, height: 22, rx: 3, fill: '#22465c' }), M_(fx + 98, c.y + 52, bits.slice(6), { 'text-anchor': 'middle', 'font-size': 12 }));
        g.append(s('rect', { x: fx + 114, y: c.y + 36, width: 80, height: 22, rx: 3, fill: '#4a3a1c' }), M_(fx + 154, c.y + 52, bin(st.IR1, 8), { 'text-anchor': 'middle', 'font-size': 12 }));
        g.append(M_(fx, c.y + 80, '0x' + hex(st.IR0) + ' 0x' + hex(st.IR1), { 'font-size': 11, fill: '#8fa3c9' }), M_(fx, c.y + 96, OS.ISA.disasm(st.IR0, st.IR1, img && img.symAt), { 'font-size': 12.5, fill: '#ffd98a', 'font-weight': 700 }));
        const dg = clear(V.DEC), d = C.DEC, o = OPS[op];
        dg.append(M_(d.x + 8, d.y + 36, 'op ' + op + ' = ' + bin(op, 6), { 'font-size': 11, fill: '#8fa3c9' }), T(d.x + d.w / 2, d.y + 66, o ? o[0] : '???', { 'font-size': 22, 'font-weight': 800, 'text-anchor': 'middle', fill: '#c9b6ff' }), T(d.x + d.w / 2, d.y + 88, o ? 'format: ' + o[1] : '', { 'font-size': 10, 'text-anchor': 'middle', fill: '#8fa3c9' }));
      }
      // sequencer
      { const c = C.SEQ, g = clear(V.SEQ); const ph = last ? last.ph : '—';
        const col = { FETCH: '#4f8cff', DECODE: '#c77dff', EXEC: '#38c793', IRQ: '#ff5d6c' }[ph] || '#8fa3c9';
        g.append(T(c.x + c.w / 2, c.y + 46, ph, { 'font-size': 18, 'font-weight': 800, 'text-anchor': 'middle', fill: col }));
        g.append(M_(c.x + c.w / 2, c.y + 68, 'clock ' + st.cycle, { 'font-size': 11, 'text-anchor': 'middle', fill: '#8fa3c9' }), M_(c.x + c.w / 2, c.y + 86, 'remaining µops: ' + st.uq.length, { 'font-size': 10, 'text-anchor': 'middle', fill: '#8fa3c9' }));
        if (info.note) g.append(T(c.x + c.w / 2, c.y + 100, info.note, { 'font-size': 9, 'text-anchor': 'middle', fill: '#ffc145' }));
      }
      { const c = C.CTRL, g = clear(V.CTRL); (info.ctrl || []).slice(0, 6).forEach((sig, i) => g.append(s('rect', { x: c.x + 8 + (i % 2) * 88, y: c.y + 22 + Math.floor(i / 2) * 21, width: 84, height: 18, rx: 9, fill: /MEM|IO|INTA/.test(sig) ? '#4b2e66' : '#26385e' }), M_(c.x + 50 + (i % 2) * 88, c.y + 35 + Math.floor(i / 2) * 21, sig, { 'font-size': 9.5, 'text-anchor': 'middle' }))); }
      { const c = C.IRQL, g = clear(V.IRQL); g.append(T(c.x + 8, c.y + 36, 'IE = ' + (st.FL & F.IE ? 1 : 0), { 'font-size': 12, fill: st.FL & F.IE ? '#38c793' : '#8fa3c9' }), T(c.x + 8, c.y + 56, 'IRQ = ' + (pend ? 1 : 0), { 'font-size': 12, fill: pend ? '#ff5d6c' : '#8fa3c9' }), T(c.x + 8, c.y + 76, pend && (st.FL & F.IE) ? 'will interrupt!' : pend ? 'masked (IE=0)' : 'idle', { 'font-size': 10, fill: '#ffc145' })); }
      // ALU parts
      const a = info.alu;
      { const c = C.FUNC, g = clear(V.FUNC); g.append(T(c.x + c.w / 2, c.y + 38, a ? a.op : '—', { 'font-size': 16, 'font-weight': 800, 'text-anchor': 'middle', fill: '#ffd98a' })); }
      { const c = C.FLAGL, g = clear(V.FLAGL); if (a && a.setFlags) { const fl = a.flagsAfter; g.append(M_(c.x + 8, c.y + 38, `Z${fl & F.Z ? 1 : 0} N${fl & F.N ? 1 : 0} C${fl & F.C ? 1 : 0} V${fl & F.V ? 1 : 0}`, { 'font-size': 13, fill: '#38c793' })); } else g.append(T(c.x + 8, c.y + 38, a ? 'flags unchanged' : '', { 'font-size': 11, fill: '#8fa3c9' })); }
      { const c = C.BINV, g = clear(V.BINV); g.append(M_(c.x + c.w / 2, c.y + 34, a && a.unit === 'ADDER' ? (a.binv ? '~B ' : 'B ') + bin(a.bb) : '', { 'font-size': 11, 'text-anchor': 'middle', fill: a && a.binv ? '#ff9f43' : '#cfe0ff' })); }
      { const c = C.CIN, g = clear(V.CIN); g.append(M_(c.x + c.w / 2, c.y + 36, a && a.unit === 'ADDER' ? String(a.cin) : '', { 'font-size': 16, 'text-anchor': 'middle', fill: '#ffd98a' })); }
      { const c = C.ADDER, g = clear(V.ADDER); const on = a && a.unit === 'ADDER';
        for (let i = 7; i >= 0; i--) {
          const x = c.x + 10 + (7 - i) * 48, y = c.y + 22;
          const ai = on ? (a.a >> i) & 1 : '', bi = on ? (a.bb >> i) & 1 : '', si = on ? (a.r >> i) & 1 : '', co = on ? a.carries[i] : '';
          const cell = s('g', { class: 'clickable', onclick: (e) => { e.stopPropagation(); location.hash = '#/adder'; } });
          cell.append(s('rect', { x, y, width: 42, height: 56, rx: 5, fill: on && co ? '#3a3216' : '#202c48', stroke: on ? '#c9a23a' : '#3a4a75' }), T(x + 21, y + 12, 'FA' + i, { 'font-size': 9, 'text-anchor': 'middle', fill: '#8fa3c9' }), M_(x + 4, y + 28, 'a' + ai, { 'font-size': 10 }), M_(x + 23, y + 28, 'b' + bi, { 'font-size': 10 }), M_(x + 21, y + 48, 's=' + si, { 'font-size': 11, 'text-anchor': 'middle', fill: '#ffd98a', 'font-weight': 700 }), s('title', null, 'Full adder for bit ' + i + ': sum = a XOR b XOR cin, cout = majority(a, b, cin). Click to open the full-adder circuit.'));
          if (i > 0) cell.append(s('path', { d: `M${x + 42},${y + 64} L${x + 48},${y + 64}`, stroke: on && co ? '#ffc145' : '#3a4a75', 'stroke-width': 2 }));
          g.append(cell);
          g.append(M_(x + 21, y + 74, on ? 'c' + co : '', { 'font-size': 9, 'text-anchor': 'middle', fill: on && co ? '#ffc145' : '#6f7ea3' }));
        }
        g.append(T(c.x + c.w - 6, c.y + 14, on ? `${a.a} + ${a.bb} + ${a.cin} = ${a.r}${a.carries[7] ? ' (carry out)' : ''}` : '', { 'font-size': 10, 'text-anchor': 'end', fill: '#ffc145' }));
      }
      { const c = C.LOGIC, g = clear(V.LOGIC); const on = a && a.unit === 'LOGIC'; ['AND', 'OR', 'XOR', 'NOT'].forEach((n, i) => g.append(s('rect', { x: c.x + 8 + (i % 2) * 58, y: c.y + 22 + Math.floor(i / 2) * 24, width: 54, height: 20, rx: 10, fill: on && a.op === n ? '#c9a23a' : '#26385e' }), T(c.x + 35 + (i % 2) * 58, c.y + 36 + Math.floor(i / 2) * 24, n, { 'font-size': 10, 'text-anchor': 'middle', 'font-weight': 700 }))); if (on) g.append(M_(c.x + c.w / 2, c.y + 94, bin(a.r), { 'font-size': 11, 'text-anchor': 'middle', fill: '#ffd98a' })); }
      { const c = C.SHIFT, g = clear(V.SHIFT); const on = a && a.unit === 'SHIFT'; g.append(T(c.x + c.w / 2, c.y + 44, on ? (a.op === 'SHL' ? '← << 1' : '>> 1 →') : '⇆', { 'font-size': 16, 'text-anchor': 'middle', fill: on ? '#ffd98a' : '#6f7ea3' })); if (on) g.append(M_(c.x + c.w / 2, c.y + 70, bin(a.a), { 'font-size': 10, 'text-anchor': 'middle', fill: '#8fa3c9' }), M_(c.x + c.w / 2, c.y + 88, bin(a.r) + ' C' + a.c, { 'font-size': 10, 'text-anchor': 'middle', fill: '#ffd98a' })); }
      { const c = C.RMUX, g = clear(V.RMUX); g.append(M_(c.x + c.w / 2, c.y + 30, 'RES = 0x' + hex(st.RES) + '  ' + bin(st.RES) + (a ? '   ← ' + a.unit : ''), { 'font-size': 12, 'text-anchor': 'middle', fill: a ? '#ffd98a' : '#cfe0ff' })); }
      // memory mini grid
      { const c = C.MEM, g = clear(V.MEM);
        g.append(s('rect', { x: c.x + 10, y: c.y + 26, width: 70, height: 200, rx: 5, fill: '#1f2b47', stroke: '#3a4a75' }), T(c.x + 45, c.y + 44, 'ADDRESS', { 'font-size': 9, 'text-anchor': 'middle', fill: '#8fa3c9' }), T(c.x + 45, c.y + 56, 'DECODER', { 'font-size': 9, 'text-anchor': 'middle', fill: '#8fa3c9' }));
        const acc = st.acc; if (acc) g.append(M_(c.x + 45, c.y + 90, '0x' + hex(acc.addr), { 'font-size': 13, 'text-anchor': 'middle', fill: '#ffc145' }), T(c.x + 45, c.y + 108, acc.kind === 'w' ? 'WRITE' : acc.kind === 'x' ? 'FETCH' : 'READ', { 'font-size': 10, 'text-anchor': 'middle', fill: '#ffc145' }), T(c.x + 45, c.y + 124, 'row ' + hex(acc.addr >> 4, 1) + ' col ' + hex(acc.addr & 15, 1), { 'font-size': 9, 'text-anchor': 'middle', fill: '#8fa3c9' }));
        const gx = c.x + 92, gy = c.y + 24, cw = 22, ch = 12.8;
        for (let i = 0; i < 256; i++) {
          const x = gx + (i & 15) * cw, y = gy + (i >> 4) * ch, rg = M.region(i);
          const col = { reserved: '#3a3f4b', text: '#1d4a85', rodata: '#1d6070', data: '#1f6a48', bss: '#5a6a22', heap: '#8a5520', free: '#141b2b', stack: '#6b2a6b', env: '#5a3f4c', vec: '#7a2633' }[rg];
          const hl = acc && acc.addr === i;
          g.append(s('rect', { x, y, width: cw - 1.5, height: ch - 1.5, fill: hl ? '#ffc145' : col, stroke: i === st.PC ? '#fff' : (i === st.SP ? '#ff7ad9' : 'none'), 'stroke-width': 1.2 }));
          if (hl) g.append(M_(x + cw / 2 - 1, y + 9.5, hex(st.mem[i]), { 'font-size': 8.5, 'text-anchor': 'middle', fill: '#000' }));
        }
      }
      { const c = C.KBDC, g = clear(V.KBDC); const q = st.dev.kq; g.append(M_(c.x + 8, c.y + 34, 'STATUS (port 0) = ' + (q.length ? 1 : 0), { 'font-size': 11, fill: q.length ? '#38c793' : '#8fa3c9' }), M_(c.x + 8, c.y + 52, 'DATA   (port 1) = ' + (q.length ? "'" + chr(q[0]) + "' " + q[0] : '—'), { 'font-size': 11 }), T(c.x + 8, c.y + 72, 'buffer:', { 'font-size': 10, fill: '#8fa3c9' })); q.slice(0, 8).forEach((k, i) => g.append(s('rect', { x: c.x + 52 + i * 21, y: c.y + 62, width: 19, height: 16, rx: 3, fill: '#2c4a7a' }), M_(c.x + 61 + i * 21, c.y + 74, chr(k), { 'font-size': 10, 'text-anchor': 'middle' }))); if (q.length) g.append(T(c.x + 8, c.y + 92, 'IRQ request bit 0 = 1', { 'font-size': 10, fill: '#ff5d6c' })); }
      { const c = C.SCRC, g = clear(V.SCRC); const d = st.dev; g.append(M_(c.x + 8, c.y + 34, 'cursor (port 3) = ' + d.cur + '  (row ' + (d.cur >> 5) + ', col ' + (d.cur & 31) + ')', { 'font-size': 10.5 }), T(c.x + 8, c.y + 54, 'video memory: 32 × 8 characters', { 'font-size': 10, fill: '#8fa3c9' })); const ws = (info.mv || []).find(m => m[1] === 'SCREEN'); if (ws) g.append(M_(c.x + 8, c.y + 76, "draw '" + chr(ws[2]) + "' (" + ws[2] + ')', { 'font-size': 12, fill: '#5dff8b' })); }
      { const c = C.SCREEN, g = clear(V.SCREEN); g.append(s('rect', { x: c.x + 6, y: c.y + 18, width: c.w - 12, height: 86, rx: 6, fill: '#071a0c', stroke: '#224b2e', 'stroke-width': 2 })); for (let r = 0; r < 8; r++) g.append(M_(c.x + 12, c.y + 29 + r * 10, String.fromCharCode(...st.dev.screen.slice(r * 32, r * 32 + 32)), { 'font-size': 8.5, fill: '#5dff8b', 'xml:space': 'preserve' })); g.append(s('rect', { x: c.x + 80, y: c.y + 104, width: 48, height: 8, fill: '#2a3658' })); }
      { const c = C.MOUSEC, g = clear(V.MOUSEC); const m = st.dev.mouse; g.append(M_(c.x + 8, c.y + 34, 'MOUSE_X (4) = ' + m.x, { 'font-size': 11 }), M_(c.x + 8, c.y + 52, 'MOUSE_Y (5) = ' + m.y, { 'font-size': 11 }), T(c.x + 8, c.y + 74, m.pend ? 'click pending → IRQ bit 1' : 'no click', { 'font-size': 10, fill: m.pend ? '#ff5d6c' : '#8fa3c9' })); }
      { const c = C.PIC, g = clear(V.PIC); g.append(M_(c.x + 8, c.y + 34, 'pending: kbd=' + (pend & 1) + ' mouse=' + ((pend >> 1) & 1), { 'font-size': 11 }), M_(c.x + 8, c.y + 52, 'IRQ_CAUSE (port 6) = ' + pend, { 'font-size': 11 }), T(c.x + 8, c.y + 72, pend ? 'IRQ line HIGH → CPU' : 'IRQ line low', { 'font-size': 11, fill: pend ? '#ff5d6c' : '#8fa3c9', 'font-weight': 700 }), T(c.x + 8, c.y + 92, 'vector @0xFF → handler 0x' + hex(st.mem[LAYOUT.VECTOR]), { 'font-size': 10, fill: '#8fa3c9' })); }
    }

    function animate(last, dur) {
      anims.forEach(a => a.cancel = true); anims = []; clear(gAnim);
      if (!last || !last.info.mv) return;
      last.info.mv.forEach((m, k) => {
        if (m[2] == null || m[0] === m[1]) return;
        const pts = route(m[0], m[1], m[3] || 'x');
        const col = m[3] === 'a' ? '#ff9f43' : m[3] === 'd' ? '#4f8cff' : m[3] === 'q' ? '#ff5d6c' : '#ffc145';
        const trail = s('polyline', { points: pts.map(q => q.join(',')).join(' '), fill: 'none', stroke: col, 'stroke-width': 3, opacity: .55, 'stroke-dasharray': '6 5', 'marker-end': 'url(#arrA)' });
        const pkt = s('g', null, s('rect', { x: -22, y: -10, width: 44, height: 20, rx: 10, fill: col, stroke: '#000', 'stroke-width': .5 }), M_(0, 4, '0x' + hex(m[2]), { 'font-size': 11, 'text-anchor': 'middle', fill: '#08101f', 'font-weight': 700 }));
        gAnim.append(trail, pkt);
        const lens = []; let total = 0; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); lens.push(l); total += l; }
        const a = { cancel: false }; anims.push(a);
        const t0 = performance.now();
        const place = (f) => { let d = f * total, i = 0; while (i < lens.length - 1 && d > lens[i]) { d -= lens[i]; i++; } const p = pts[i], q = pts[i + 1] || p, r = lens[i] ? d / lens[i] : 0; pkt.setAttribute('transform', `translate(${p[0] + (q[0] - p[0]) * r},${p[1] + (q[1] - p[1]) * r})`); };
        place(dur ? 0 : 1);
        if (!dur) return;
        (function frame(now) { if (a.cancel) return; const f = Math.min(1, (now - t0) / dur); place(1 - Math.pow(1 - f, 2)); if (f < 1) requestAnimationFrame(frame); })(t0);
      });
    }

    // under-diagram panels
    const explainBox = h('div', { class: 'explain', style: { flex: '1 1 380px' } });
    const screenEl = h('div', { class: 'screen', title: 'Click a character cell to click the mouse there', 'data-help': 'The screen. Clicking a position sends a mouse click (column, row) to the mouse controller, which raises an interrupt.' });
    screenEl.addEventListener('click', e => { const r = screenEl.getBoundingClientRect(); const cw = (r.width - 20) / 32, chh = (r.height - 16) / 8; const col = Math.max(0, Math.min(31, Math.floor((e.clientX - r.left - 10) / cw))), row = Math.max(0, Math.min(7, Math.floor((e.clientY - r.top - 8) / chh))); M.click(col, row); render(false); });
    const kbd = h('div', { class: 'kbd' });
    '1234567890qwertyuiopasdfghjklzxcvbnm'.split('').forEach(c => kbd.append(OS.btn(c, `Press '${c}': the keyboard controller buffers code ${c.charCodeAt(0)} and requests an interrupt.`, () => { M.key(c.charCodeAt(0)); render(false); })));
    kbd.append(OS.btn('␣', 'Space (32)', () => { M.key(32); render(false); }), OS.btn('⏎', 'Enter (10)', () => { M.key(10); render(false); }));
    const listing = h('div', { class: 'asm', style: { maxHeight: '300px' } });
    const logEl = h('div', { class: 'log' });
    const devPanel = h('div', { class: 'col', style: { flex: '0 1 440px' } }, h('div', { class: 'box' }, h('h5', null, 'Screen (click = mouse click)'), screenEl), h('div', { class: 'box' }, h('h5', null, 'Keyboard (or type on your own keyboard)'), kbd));
    const progPanel = h('div', { class: 'col', style: { flex: '1 1 300px' } }, h('div', { class: 'box' }, h('h5', null, 'Program in memory (current instruction highlighted)'), listing), h('div', { class: 'box' }, h('h5', null, 'Micro-step trace (newest first)'), logEl));
    panes.machine.append(h('div', { style: { overflowX: 'auto' } }, svg), h('div', { class: 'legend' },
      h('span', null, h('i', { style: { background: '#ffc145' } }), 'internal bus transfer'), h('span', null, h('i', { style: { background: '#ff9f43' } }), 'address bus'), h('span', null, h('i', { style: { background: '#4f8cff' } }), 'data bus'), h('span', null, h('i', { style: { background: '#c77dff' } }), 'control bus'), h('span', null, h('i', { style: { background: '#ff5d6c' } }), 'interrupt request'), h('span', null, 'Click any component to learn what it is. White outline in RAM = PC, pink = SP.')),
      h('div', { class: 'row', style: { marginTop: '8px' } }, explainBox, devPanel, progPanel));

    function showInfo(id) {
      const c = C[id]; const st = M.s;
      const val = { R0: st.R[0], R1: st.R[1], R2: st.R[2], R3: st.R[3], PC: st.PC, SP: st.SP, MAR: st.MAR, MDR: st.MDR, A: st.A, B: st.B, FLAGS: st.FL, RMUX: st.RES }[id];
      const actions = h('div', { class: 'row', style: { marginTop: '8px' } });
      if (val != null) actions.append(h('div', { class: 'mono' }, `value = ${val}  = 0x${hex(val)}  = 0b${bin(val)}  '${chr(val)}'`));
      if (/^R[0-3]$/.test(id)) actions.append(OS.btn('Edit value', 'Change the register by hand (like a debugger).', () => { const v = prompt('New value for ' + id + ' (0-255, 0x.. or \'c\')', String(st.R[+id[1]])); if (v != null) { const n = /^'.'$/.test(v) ? v.charCodeAt(1) : Number(v); if (!isNaN(n)) { st.R[+id[1]] = n & 255; render(false); } } }));
      if (id === 'KBD' || id === 'KBDC') actions.append(OS.btn('Press a key', 'Send a key to the keyboard controller.', () => { const k = prompt('Key:', 'x'); if (k) { M.key(k.charCodeAt(0)); render(false); } }));
      if (id === 'MOUSE' || id === 'MOUSEC') actions.append(OS.btn('Click at (5,3)', 'Simulate a mouse click at column 5, row 3.', () => { M.click(5, 3); render(false); }));
      if (id === 'MEM') actions.append(OS.btn('Open memory map', 'Go to the memory table.', () => showTab('memory')));
      if (c.link) actions.append(h('a', { class: 'btn', href: '#/' + c.link, 'data-help': 'Open the circuit-level simulation of this part.' }, 'Open the circuit inside →'));
      OS.msg(explainBox, c.t.split('  ')[0], c.d, actions);
      explainBox.dataset.mode = 'info';
    }

    // ================= MEMORY PANE =================
    const memTable = h('table', { class: 'memgrid' });
    const memSide = h('div', { class: 'col', style: { flex: '1 1 320px' } });
    const inspector = h('div', { class: 'explain' }, h('h4', null, 'Click a memory cell'), h('p', null, 'Each cell is one byte. The colour tells which segment it belongs to.'));
    const layoutPic = h('div');
    const segTable = h('div');
    memSide.append(inspector, h('div', { class: 'box' }, h('h5', null, 'Process layout (high addresses on top, as in the course)'), layoutPic), h('div', { class: 'box' }, h('h5', null, 'Segments'), segTable));
    const SEGINFO = {
      reserved: ['Reserved (null page)', '---', 'Never mapped: any access traps. That is why *NULL crashes.'],
      text: ['.text  — code', 'r-x', 'The machine instructions produced by the compiler. Read-only + executable.'],
      rodata: ['.rodata — constants', 'r--', 'String literals and const globals. Read-only.'],
      data: ['.data — initialised globals', 'rw-', 'Globals and statics with an initial value, copied from the program file.'],
      bss: ['.bss — uninitialised globals', 'rw-', 'Globals without initial value. Not stored in the file: the loader just zero-fills them.'],
      heap: ['heap ↑', 'rw-', 'malloc() memory. Starts right after .bss and grows UP by moving the program break (brk/sbrk).'],
      free: ['free (unmapped gap)', '', 'Space between the heap and the stack that both can grow into.'],
      stack: ['stack ↓', 'rw-', 'Return addresses, parameters and local variables. Starts at 0xF0 and grows DOWN.'],
      env: ['environment / args', 'r--', 'Prepared by the OS: environment strings like USER=swampi (argv/envp in Linux).'],
      vec: ['interrupt vector', 'r--', 'Address of the interrupt handler (Linux keeps an interrupt descriptor table in kernel memory).']
    };
    panes.memory.append(h('div', { class: 'row' }, h('div', { class: 'col' }, memTable, h('div', { class: 'legend' }, Object.keys(SEGINFO).map(k => h('span', null, h('i', { class: 'seg-' + k }), SEGINFO[k][0].split(' ')[0])))), memSide));
    function renderMemory() {
      const st = M.s; clear(memTable);
      memTable.append(h('tr', null, h('th', null, ''), Array.from({ length: 16 }, (_, i) => h('th', null, '_' + hex(i, 1)))));
      for (let r = 0; r < 16; r++) {
        const tr = h('tr', null, h('th', null, hex(r, 1) + '_'));
        for (let c = 0; c < 16; c++) {
          const a = r * 16 + c, rg = M.region(a), v = st.mem[a];
          const td = h('td', { class: 'seg-' + rg + (a === st.PC ? ' cur' : '') + (st.acc && st.acc.addr === a ? ' acc' : ''), title: `0x${hex(a)}  ${rg}  value ${v} (0x${hex(v)}) '${chr(v)}'` }, hex(v));
          if (a === st.SP) td.style.boxShadow = 'inset 0 -3px 0 #ff7ad9';
          if (a === M.brk()) td.style.boxShadow = 'inset 0 -3px 0 #ffc145';
          td.addEventListener('click', () => { inspected = a; renderMemory(); });
          tr.append(td);
        }
        memTable.append(tr);
      }
      if (inspected != null) {
        const a = inspected, v = st.mem[a], rg = M.region(a);
        const sym = img && img.symAt[a];
        const insL = img && img.listing.find(l => a >= l.addr && a < l.addr + l.bytes.length);
        OS.msg(inspector, `Address 0x${hex(a)} (${a})`, `<b>Segment:</b> ${SEGINFO[rg][0]} ${SEGINFO[rg][1] ? '(' + SEGINFO[rg][1] + ')' : ''}<br><b>Value:</b> ${v} = 0x${hex(v)} = <code>${bin(v)}</code> = '${chr(v)}'${sym ? '<br><b>Label:</b> ' + sym : ''}${insL ? '<br><b>From source:</b> <code>' + insL.src.replace(/</g, '&lt;') + '</code>' : ''}${rg === 'text' ? '<br><b>As instruction:</b> <code>' + OS.ISA.disasm(st.mem[a & ~1], st.mem[(a & ~1) + 1], img.symAt) + '</code>' : ''}${st.writtenBy[a] != null ? '<br><b>Last written by</b> the instruction at 0x' + hex(st.writtenBy[a]) : ''}<br><i>${SEGINFO[rg][2]}</i>`);
      }
      // layout picture
      clear(layoutPic);
      const sg = img.seg, brk = M.brk();
      const parts = [['vec', 0xFF, 0x100], ['env', 0xF0, 0xFF], ['stack', st.SP, 0xF0], ['free', brk, st.SP], ['heap', sg.heap[0], brk], ['bss', sg.bss[0], sg.bss[1]], ['data', sg.data[0], sg.data[1]], ['rodata', sg.rodata[0], sg.rodata[1]], ['text', sg.text[0], sg.text[1]], ['reserved', 0, 8]];
      parts.forEach(([k, a0, a1]) => { const n = Math.max(0, a1 - a0); layoutPic.append(h('div', { class: 'seg-' + k, style: { height: Math.max(n ? 16 : 6, n * 1.3) + 'px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 8px', fontSize: '11.5px', borderBottom: '1px solid #0008', borderRadius: '3px', margin: '1px 0' } }, h('span', null, SEGINFO[k][0] + (k === 'stack' ? '   ← SP 0x' + hex(st.SP) : k === 'heap' ? '   ← brk 0x' + hex(brk) : '')), h('span', { class: 'mono' }, n ? `0x${hex(a0)}–0x${hex(a1 - 1)} · ${n} B` : 'empty'))); });
      clear(segTable);
      segTable.append(OS.table(['segment', 'start', 'end', 'size', 'perm'], ['text', 'rodata', 'data', 'bss', 'heap', 'stack'].map(k => { const r = k === 'heap' ? [sg.heap[0], brk] : k === 'stack' ? [st.SP, 0xF0] : sg[k]; return [k, '0x' + hex(r[0]), '0x' + hex(Math.max(r[0], r[1] - 1)), (r[1] - r[0]) + ' B', SEGINFO[k][1]]; }), (ri, ci) => ci === 0 ? 'seg-' + ['text', 'rodata', 'data', 'bss', 'heap', 'stack'][ri] : ''));
    }

    // ================= CODE PANE =================
    const editor = h('textarea', { class: 'code', spellcheck: 'false' }); editor.value = srcText;
    const langSel = OS.select([['c', 'mini-C'], ['asm', 'SIM-8 assembly']], lang, () => { lang = langSel.value; });
    const compileOut = h('div', { class: 'col' });
    const asmOut = h('div', { class: 'asm', style: { maxHeight: '460px' } });
    const binOut = h('div', { class: 'asm', style: { maxHeight: '460px' } });
    const loadGrid = h('table', { class: 'memgrid' });
    const pipeline = h('div', { class: 'box' });
    panes.code.append(
      h('div', { class: 'row' },
        h('div', { class: 'col', style: { flex: '1 1 380px' } }, h('div', { class: 'row' }, langSel,
          OS.btn('⚙ Compile', 'Run the whole tool chain: lexer → parser → code generator (C only) → assembler. Shows the assembly and the machine code.', () => build(true, true), 'primary'),
          OS.btn('⬇ Load & watch the loader', 'Compile, then animate how the loader copies each segment into memory (text, rodata, data, zero-filled bss), sets SP and the interrupt vector.', () => { build(true, true); loaderAnim(); }),
          OS.btn('▶ Load & run on the machine', 'Compile, load, and switch to the machine view.', () => { build(true); showTab('machine'); })), editor, compileOut, pipeline),
        h('div', { class: 'col', style: { flex: '1 1 330px' } }, h('h5', null, 'Generated assembly'), asmOut),
        h('div', { class: 'col', style: { flex: '1 1 330px' } }, h('h5', null, 'Machine code (address: bytes — source)'), binOut, h('h5', null, 'Loader view'), loadGrid)));

    function loaderAnim() {
      if (!img || !img.ok) return;
      const order = [];
      for (const k of ['text', 'rodata', 'data', 'bss']) for (let a = img.seg[k][0]; a < img.seg[k][1]; a++) order.push([a, k]);
      order.push([LAYOUT.VECTOR, 'vec']); for (let a = 0xF0; a < 0xFF; a++) order.push([a, 'env']);
      clear(loadGrid); const cells = [];
      for (let r = 0; r < 16; r++) { const tr = h('tr', null, h('th', null, hex(r, 1) + '_')); for (let c = 0; c < 16; c++) { const td = h('td', { class: 'seg-free' }, '..'); cells.push(td); tr.append(td); } loadGrid.append(tr); }
      for (let a = 0; a < 8; a++) { cells[a].className = 'seg-reserved'; cells[a].textContent = '--'; }
      let i = 0; clearInterval(loaderAnim.t);
      loaderAnim.t = setInterval(() => { for (let k = 0; k < 3 && i < order.length; k++, i++) { const [a, sg] = order[i]; cells[a].className = 'seg-' + sg + ' acc'; cells[a].textContent = sg === 'bss' ? '00' : hex(img.mem[a]); if (i > 0) cells[order[i - 1][0]].classList.remove('acc'); } if (i >= order.length) { clearInterval(loaderAnim.t); cells[0xEF].style.boxShadow = 'inset 0 -3px 0 #ff7ad9'; cells[0xEF].title = 'SP starts at 0xF0: the first PUSH writes 0xEF'; } }, 40);
    }

    function build(recompile, stay) {
      pause();
      srcText = editor.value;
      clear(compileOut); clear(pipeline);
      let asm = srcText, t0 = performance.now(), cres = null;
      try {
        if (lang === 'c') { cres = OS.compileC(srcText); asm = cres.asm; }
        const im = OS.assemble(asm);
        if (!im.ok) throw new Error(im.errors.join('\n'));
        img = im; lastAsm = asm;
        M = OS.Machine(img);
        compileOut.append(h('div', { class: 'pill', style: { background: '#1f5c45' } }, `✔ compiled in ${(performance.now() - t0).toFixed(1)} ms — ${img.seg.bss[1] - 8} bytes of program, ${0xF0 - img.seg.heap[0]} bytes left for heap + stack`));
      } catch (e) {
        compileOut.append(h('pre', { class: 'err' }, '✖ ' + e.message));
        if (!M) { img = OS.assemble('.text\nHLT'); M = OS.Machine(img); }
        if (stay) { render(false); return; }
      }
      // pipeline explanation
      const nTok = (srcText.match(/[A-Za-z_]\w*|\d+|"[^"]*"|\S/g) || []).length;
      pipeline.append(h('h5', null, 'What the tool chain did'), h('ol', { style: { margin: '0', paddingLeft: '18px', fontSize: '12.5px' } },
        lang === 'c' ? [h('li', null, `Preprocessor: comments and #lines removed.`), h('li', null, `Lexer: ~${nTok} tokens (keywords, names, numbers, operators).`), h('li', null, `Parser: built a syntax tree of ${cres ? cres.funcs.length : 0} function(s): ${cres ? cres.funcs.join(', ') : ''}; ${cres ? Object.keys(cres.globals).length : 0} global(s).`), h('li', null, `Code generator: ${lastAsm.split('\n').filter(l => /^\s+[A-Z]/.test(l)).length} assembly instructions. Locals/params become stack offsets (LDS/STS), globals become fixed addresses.`)] : [],
        h('li', null, `Assembler: pass 1 assigns an address to every label, pass 2 encodes each instruction in 2 bytes.`),
        h('li', null, `Linker/loader layout: .text 0x${hex(img.seg.text[0])}, .rodata 0x${hex(img.seg.rodata[0])}, .data 0x${hex(img.seg.data[0])}, .bss 0x${hex(img.seg.bss[0])}, heap 0x${hex(img.seg.heap[0])}, stack top 0xF0.`)));
      clear(asmOut); lastAsm.split('\n').forEach(l => asmOut.append(h('div', { style: { color: /^\s*;/.test(l) ? '#6f7ea3' : /:\s*(;.*)?$/.test(l) ? '#ffd98a' : /^\./.test(l.trim()) ? '#c77dff' : '' } }, l || ' ')));
      clear(binOut); img.listing.forEach(l => binOut.append(h('div', { class: 'seg-' + l.sec, title: l.bytes.map(b => bin(b)).join(' ') }, `0x${hex(l.addr)}: ${l.bytes.slice(0, 6).map(b => hex(b)).join(' ').padEnd(18)} ${l.src}`)));
      render(true);
    }

    // ================= ISA PANE =================
    panes.isa.append(h('div', { class: 'row' },
      h('div', null, OS.table(['op', 'byte 0 bits', 'mnemonic', 'operands', 'what it does'], OPS.map((o, i) => [i, bin(i, 6) + ' rr', o[0], { '-': '—', ri: 'Rd, imm', ra: 'Rd, [addr]', rm: 'Rd, [Rs]', rr: 'Rd, Rs', r: 'Rd', a: 'addr', rp: 'Rd, port', rs: 'Rd, SP+off', i: 'imm' }[o[1]], h('span', { style: { textAlign: 'left', display: 'block', fontFamily: 'var(--font)' } }, o[2])]))),
      h('div', { class: 'col' }, h('div', { class: 'box' }, h('h5', null, 'Encoding'), h('p', { html: 'Every instruction is <b>2 bytes</b>: <code>oooooo rr</code> then <code>operand</code>.<br>o = opcode (0–63), rr = destination register, operand = constant / address / port / source register.' })),
        h('div', { class: 'box' }, h('h5', null, 'I/O ports'), OS.table(['port', 'name', 'read', 'write'], [[0, 'KBD_STATUS', '1 if a key is waiting', '—'], [1, 'KBD_DATA', 'next key (removes it)', '—'], [2, 'SCREEN', '—', 'print char (10 = newline, 8 = backspace, 12 = clear)'], [3, 'CURSOR', '—', 'cursor = row*32 + col'], [4, 'MOUSE_X', 'column of last click', '—'], [5, 'MOUSE_Y', 'row (acknowledges)', '—'], [6, 'IRQ_CAUSE', 'bit0 kbd, bit1 mouse', '—']])),
        h('div', { class: 'box' }, h('h5', null, 'Memory map'), OS.table(['range', 'use'], [['0x00–0x07', 'reserved null page (traps)'], ['0x08–…', '.text → .rodata → .data → .bss'], ['after .bss', 'heap, grows up (brk)'], ['…–0xEF', 'stack, grows down from 0xF0'], ['0xF0–0xFE', 'environment (USER=swampi)'], ['0xFF', 'interrupt vector']])),
        h('div', { class: 'box' }, h('h5', null, 'Honest simplifications'), h('p', { style: { fontSize: '12.5px', margin: 0 } }, 'SIM-8 is a teaching machine: 8-bit, 256 bytes, one internal bus, no cache, no pipeline, no MMU (protection is checked by the simulator by segment, the way an MMU would with page permissions). Real x86-64/ARM CPUs have many buses, out-of-order pipelines and virtual memory, but the fetch → decode → execute cycle, the register transfers, the ALU, the flags, the stack discipline and interrupts work on the same principles. The pipeline, cache, paging and TLB simulations on the board cover what SIM-8 leaves out.')))));

    // ================= stepping & rendering =================
    function pushLog(last) {
      if (!last) return;
      const d = h('div', null, h('span', { style: { color: { FETCH: '#4f8cff', DECODE: '#c77dff', EXEC: '#38c793', IRQ: '#ff5d6c' }[last.ph] } }, last.ph.padEnd(7)), ' ', last.rtl, last.info.note ? '  (' + last.info.note + ')' : '');
      logEl.prepend(d); while (logEl.children.length > 120) logEl.lastChild.remove();
    }
    function step(kind) {
      if (M.s.halted) return render(false);
      if (kind === 'micro') { const l = M.micro(); pushLog(l); render(true); }
      else if (kind === 'instr') { let l; do { l = M.micro(); pushLog(l); } while (l && M.s.uq.length && !M.s.halted); render(true); }
      else { for (let i = 0; i < 400 && !M.s.halted; i++) M.micro(); render(false, true); }
    }
    function play() { runB.textContent = '⏸ Pause'; const tick = () => { if (M.s.halted) return pause(); step(runMode); }; timer = setInterval(tick, runMode === 'fast' ? 60 : speed); }
    function pause() { clearInterval(timer); timer = null; runB.textContent = '▶ Run'; }
    function toggleRun() { timer ? pause() : play(); }

    function render(anim, fast) {
      const st = M.s, last = st.last;
      statusEl.textContent = st.trap ? 'TRAPPED' : st.halted ? 'HALTED' : `PC=0x${hex(st.PC)} · instr #${st.instrCount} · clock ${st.cycle}`;
      statusEl.style.background = st.trap ? '#6a2633' : st.halted ? '#5a4a1c' : '';
      if (tab === 'machine') {
        renderSVG(st, last);
        animate(fast ? null : last, anim ? Math.min(speed * 0.85, 700) : 0);
        if (explainBox.dataset.mode !== 'info' || anim) {
          explainBox.dataset.mode = 'step';
          if (st.trap) OS.msg(explainBox, '⚠ Trap — the process is killed', st.trap + '<br><br>In Linux the MMU raises a page fault, the kernel sees the access is illegal and sends <code>SIGSEGV</code> to the process.');
          else if (!last) OS.msg(explainBox, 'Ready', 'The program is loaded in memory. PC = 0x08 (start of .text), SP = 0xF0 (top of the stack).<br><br>Press <b>Micro-step</b> to see one clock tick, <b>Instruction</b> for a whole fetch–decode–execute cycle, or <b>Run</b>. Click any component to see what it is.<br><br><b>Remember:</b> the keyboard and mouse send <i>data</i> and <i>interrupt requests</i>. Instructions always come from memory.');
          else OS.msg(explainBox, `${last.ph} · ${last.rtl}`, last.why + (st.halted ? '<br><br><b>The CPU is halted.</b> Press Reset to start again.' : '') + (last.info.decoded ? `<br><br><code>${last.info.decoded.text}</code> — ${OPS[last.info.decoded.op][2]}` : ''));
        }
        // listing
        clear(listing);
        const cur = st.uq.length ? st.insAddr : st.PC;
        img.listing.filter(l => l.ins).forEach(l => { const d = h('div', { class: l.addr === cur ? 'cur' : '' }, `0x${hex(l.addr)}  ${hex(l.bytes[0])} ${hex(l.bytes[1])}   ${l.src}`); listing.append(d); if (l.addr === cur) setTimeout(() => d.scrollIntoView({ block: 'nearest' }), 0); });
        screenEl.textContent = Array.from({ length: 8 }, (_, r) => String.fromCharCode(...st.dev.screen.slice(r * 32, r * 32 + 32))).join('\n');
      }
      if (tab === 'memory') renderMemory();
    }

    // physical keyboard
    const onKey = e => {
      if (tab !== 'machine' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
      let c = null; if (e.key.length === 1) c = e.key.charCodeAt(0); else if (e.key === 'Enter') c = 10; else if (e.key === 'Backspace') c = 8;
      if (c != null) { e.preventDefault(); M.key(c); render(false); }
    };
    document.addEventListener('keydown', onKey);

    build(true);
    showTab('machine');
    return { destroy() { pause(); clearInterval(loaderAnim.t); document.removeEventListener('keydown', onKey); } };
  }

  OS.register({ id: 'computer', cat: 'machine', featured: true, icon: '🖥️', title: 'The Computer: CPU, buses, memory & devices', desc: 'The flagship: a complete von Neumann machine. Compile C, load it into memory segments, and watch every micro-step: fetch, decode, ALU, buses, keyboard, screen, mouse and interrupts.', tags: 'von neumann cpu alu register bus fetch decode execute compile memory segments text data bss heap stack interrupt keyboard screen mouse', mount });
})();
