/* logic/peterson.js — Peterson's algorithm for two threads, run under a memory model, with no drawing code.
   Memory models:
     'sc'  sequential consistency: every store reaches memory at once (what the textbook proof assumes);
     'tso' total store order (x86): each core puts its stores in a FIFO store buffer; its own loads see
           its buffer first, the other core only sees a store once it is drained to memory.
   Options: fence (an mfence after the two stores; it drains the thread's buffer) and order
   ('flag-first' as in the course, or 'turn-first', the classic broken variant). */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};
  const NAME = ['A', 'B'];

  // Program, one entry per program counter value. Each thread runs it once.
  LG.petersonProgram = function (opts, me) {
    const o = 1 - me, M = NAME[me], O = NAME[o];
    const st = [
      { op: 'store', v: 'flag' + M, val: 1, text: `flag[${M}] = true;` },
      { op: 'store', v: 'turn', val: o, text: `turn = ${O};` }
    ];
    if (opts.order === 'turn-first') st.reverse();
    const prog = st.slice();
    if (opts.fence) prog.push({ op: 'fence', text: 'mfence();   // wait until my stores are in memory' });
    const loop = prog.length;
    prog.push({ op: 'load', v: 'flag' + O, reg: 'f', text: `while (flag[${O}] &&` });
    prog.push({ op: 'test', v: 'turn', reg: 't', other: o, back: loop, text: `       turn == ${O}) { }   // spin` });
    prog.push({ op: 'cs', text: 'critical_section();' });
    prog.push({ op: 'store', v: 'flag' + M, val: 0, text: `flag[${M}] = false;` });
    prog.push({ op: 'done', text: '// done' });
    return prog;
  };

  LG.petersonInit = function (opts) {
    return {
      opts,
      progs: [LG.petersonProgram(opts, 0), LG.petersonProgram(opts, 1)],
      pc: [0, 0], mem: { flagA: 0, flagB: 0, turn: 0 }, buf: [[], []], reg: [{}, {}], inCS: [false, false]
    };
  };
  const clone = s => ({ opts: s.opts, progs: s.progs, pc: s.pc.slice(), mem: Object.assign({}, s.mem),
    buf: s.buf.map(b => b.map(e => Object.assign({}, e))), reg: s.reg.map(r => Object.assign({}, r)), inCS: s.inCS.slice() });

  function load(s, me, v) {
    if (s.opts.model === 'tso') {
      for (let i = s.buf[me].length - 1; i >= 0; i--) if (s.buf[me][i].v === v) return { val: s.buf[me][i].val, from: 'its own store buffer' };
    }
    return { val: s.mem[v], from: 'memory' };
  }

  // Which actions are possible now: 'A', 'B' (execute one instruction) and, under TSO, 'drainA'/'drainB'.
  LG.petersonActions = function (s) {
    const acts = [];
    [0, 1].forEach(me => {
      const ins = s.progs[me][s.pc[me]];
      if (ins.op !== 'done') acts.push(NAME[me]);
      if (s.buf[me].length) acts.push('drain' + NAME[me]);
    });
    return acts;
  };

  // Apply one action; returns {state, msg}. Does not modify the input.
  LG.petersonStep = function (s0, act) {
    const s = clone(s0);
    if (act.startsWith('drain')) {
      const me = NAME.indexOf(act.slice(5));
      const e = s.buf[me].shift();
      if (!e) return { state: s, msg: 'Nothing to drain.' };
      s.mem[e.v] = e.val;
      return { state: s, msg: `Core ${NAME[me]}'s store buffer writes <b>${e.v} = ${e.val}</b> to memory. Only now can the other core see it.` };
    }
    const me = NAME.indexOf(act), M = act;
    const ins = s.progs[me][s.pc[me]];
    let msg = '';
    if (ins.op === 'store') {
      if (s.opts.model === 'tso') {
        s.buf[me].push({ v: ins.v, val: ins.val });
        msg = `${M} executes <code>${ins.text}</code> The store goes into ${M}'s <b>store buffer</b>, not memory yet.`;
      } else {
        s.mem[ins.v] = ins.val;
        msg = `${M} executes <code>${ins.text}</code> The value is in memory at once.`;
      }
      if (ins.val === 0) s.inCS[me] = false;
      s.pc[me]++;
    } else if (ins.op === 'fence') {
      const n = s.buf[me].length;
      s.buf[me].forEach(e => { s.mem[e.v] = e.val; });
      s.buf[me] = [];
      msg = `${M} executes <b>mfence</b>: ${n ? `its ${n} buffered store(s) are written to memory before it may load anything.` : 'its buffer is already empty.'}`;
      s.pc[me]++;
    } else if (ins.op === 'load') {
      const r = load(s, me, ins.v);
      s.reg[me][ins.reg] = r.val;
      msg = `${M} reads <b>${ins.v} = ${r.val}</b> from ${r.from}.`;
      s.pc[me]++;
    } else if (ins.op === 'test') {
      const r = load(s, me, ins.v);
      s.reg[me].t = r.val;
      const spin = s.reg[me].f === 1 && r.val === ins.other;
      msg = `${M} reads <b>turn = ${NAME[r.val]}</b> from ${r.from}. flag of the other thread was ${s.reg[me].f ? 'true' : 'false'}, ` +
        (spin ? `and turn is ${NAME[ins.other]}: the condition is true, ${M} <b>spins</b> and reads again.`
          : `so the condition is false: ${M} <b>enters</b> its critical section.`);
      s.pc[me] = spin ? ins.back : s.pc[me] + 1;
      if (!spin) s.inCS[me] = true;
    } else if (ins.op === 'cs') {
      msg = `${M} is inside its critical section.`;
      s.pc[me]++;
    }
    return { state: s, msg };
  };

  LG.petersonBoth = s => s.inCS[0] && s.inCS[1];

  // Explore every interleaving (and every drain timing under TSO). Returns {violation, trace, states}.
  LG.petersonExplore = function (opts) {
    const key = s => JSON.stringify([s.pc, s.mem, s.buf, s.reg, s.inCS]);
    const start = LG.petersonInit(opts);
    const seen = new Map([[key(start), null]]);
    const queue = [start];
    while (queue.length) {
      const s = queue.shift();
      if (LG.petersonBoth(s)) {
        const trace = [];
        let k = key(s);
        while (seen.get(k)) { const [pk, act] = seen.get(k); trace.unshift(act); k = pk; }
        return { violation: true, trace, states: seen.size };
      }
      for (const act of LG.petersonActions(s)) {
        const n = LG.petersonStep(s, act).state, k = key(n);
        if (!seen.has(k)) { seen.set(k, [key(s), act]); queue.push(n); }
      }
    }
    return { violation: false, trace: null, states: seen.size };
  };
})(typeof window !== 'undefined' ? window : globalThis);
