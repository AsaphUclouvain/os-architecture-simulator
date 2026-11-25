/* compiler.js — a tiny C compiler ("mini-C") targeting SIM-8 assembly.
   Supports: global int/char variables and arrays (initialised -> .data, const -> .rodata, uninitialised -> .bss),
   functions with parameters and locals (stack frames), if/else, while, return, expressions with + - & | ^ ~ << >>,
   comparisons, && || !, pointers/arrays (p[i], *p, &g), builtins putc getc malloc putn in out ei halt,
   and an interrupt handler: void isr() { ... }. All values are 8-bit unsigned. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};

  function lex(src) {
    const toks = []; let i = 0, line = 1;
    const two = ['==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '++', '--', '+=', '-='];
    while (i < src.length) {
      const c = src[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (src.startsWith('/*', i)) { const j = src.indexOf('*/', i + 2); for (let k = i; k < (j < 0 ? src.length : j); k++) if (src[k] === '\n') line++; i = j < 0 ? src.length : j + 2; continue; }
      if (c === '#') { while (i < src.length && src[i] !== '\n') i++; continue; } // ignore #include etc.
      let m;
      const rest = src.slice(i);
      if ((m = rest.match(/^0x[0-9a-fA-F]+|^\d+/))) { toks.push({ t: 'num', v: Number(m[0]) & 255, line }); i += m[0].length; continue; }
      if ((m = rest.match(/^'(\\.|[^'\\])'/))) { const ch = m[1].length === 2 ? ({ n: 10, t: 9, '0': 0, '\\': 92, "'": 39 }[m[1][1]] ?? m[1].charCodeAt(1)) : m[1].charCodeAt(0); toks.push({ t: 'num', v: ch, line }); i += m[0].length; continue; }
      if ((m = rest.match(/^"((?:\\.|[^"\\])*)"/))) { toks.push({ t: 'str', v: m[1].replace(/\\(.)/g, (_, x) => ({ n: '\n', t: '\t', '0': '\0' }[x] ?? x)), line }); i += m[0].length; continue; }
      if ((m = rest.match(/^[A-Za-z_]\w*/))) { toks.push({ t: 'id', v: m[0], line }); i += m[0].length; continue; }
      const t2 = src.substr(i, 2);
      if (two.includes(t2)) { toks.push({ t: 'op', v: t2, line }); i += 2; continue; }
      if ('+-*/%&|^~!<>=(){}[];,'.includes(c)) { toks.push({ t: 'op', v: c, line }); i++; continue; }
      throw new Error(`line ${line}: unexpected character '${c}'`);
    }
    toks.push({ t: 'eof', v: '', line });
    return toks;
  }

  function parse(toks) {
    let p = 0;
    const peek = (o = 0) => toks[p + o], next = () => toks[p++];
    const is = (v, o = 0) => toks[p + o].v === v && toks[p + o].t !== 'str';
    const expect = v => { const t = next(); if (t.v !== v) throw new Error(`line ${t.line}: expected '${v}' but found '${t.v || t.t}'`); return t; };
    const PREC = [['||'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
    const TYPES = ['int', 'char', 'void', 'unsigned', 'const', 'static'];
    function type() { let constQ = false, any = false; while (peek().t === 'id' && TYPES.includes(peek().v)) { if (peek().v === 'const') constQ = true; next(); any = true; } let ptr = 0; while (is('*')) { next(); ptr++; } return any ? { constQ, ptr } : null; }
    const prog = { globals: [], funcs: [] };
    while (peek().t !== 'eof') {
      const line = peek().line;
      const ty = type(); if (!ty) throw new Error(`line ${line}: expected a type (int, char, void)`);
      const name = next(); if (name.t !== 'id') throw new Error(`line ${name.line}: expected a name`);
      if (is('(')) {
        next(); const params = [];
        while (!is(')')) { const pt = type(); if (!pt) { if (is('void') ) { next(); continue; } throw new Error(`line ${peek().line}: expected parameter type`); } params.push(next().v); if (is(',')) next(); }
        expect(')');
        if (is(';')) { next(); continue; } // prototype
        const body = block();
        prog.funcs.push({ name: name.v, params, body, line });
      } else {
        // global declaration list
        let cur = name;
        for (;;) {
          const g = { name: cur.v, constQ: ty.constQ, line: cur.line, size: 1, init: null, array: false };
          if (is('[')) { next(); g.array = true; if (peek().t === 'num') g.size = next().v; else g.size = null; expect(']'); }
          if (is('=')) {
            next();
            if (peek().t === 'str') { const s = next().v; g.init = [...s].map(c => c.charCodeAt(0) & 255).concat([0]); g.array = true; }
            else if (is('{')) { next(); g.init = []; while (!is('}')) { const t = next(); g.init.push(t.t === 'op' && t.v === '-' ? (-next().v) & 255 : t.v); if (is(',')) next(); } next(); }
            else { const neg = is('-') ? (next(), true) : false; const t = next(); if (t.t !== 'num') throw new Error(`line ${t.line}: global initialiser must be a constant`); g.init = [neg ? (-t.v) & 255 : t.v]; }
            if (g.size == null || (g.array && g.size < g.init.length)) g.size = g.init.length;
          }
          if (g.size == null) throw new Error(`line ${g.line}: array ${g.name} needs a size`);
          prog.globals.push(g);
          if (is(',')) { next(); while (is('*')) next(); cur = next(); continue; }
          break;
        }
        expect(';');
      }
    }
    function block() { expect('{'); const list = []; while (!is('}')) list.push(stmt()); expect('}'); return { k: 'block', list }; }
    function stmt() {
      const t = peek();
      if (is('{')) return block();
      if (t.t === 'id' && TYPES.includes(t.v)) {
        type(); const decls = [];
        for (;;) { const n = next(); if (is('[')) throw new Error(`line ${n.line}: local arrays are not supported by this mini-C (the stack is tiny). Use a global array or malloc().`); let init = null; if (is('=')) { next(); init = expr(); } decls.push({ k: 'decl', name: n.v, init, line: n.line }); if (is(',')) { next(); while (is('*')) next(); continue; } break; }
        expect(';'); return { k: 'decls', list: decls };
      }
      if (is('if')) { next(); expect('('); const c = expr(); expect(')'); const a = stmt(); let b = null; if (is('else')) { next(); b = stmt(); } return { k: 'if', c, a, b, line: t.line }; }
      if (is('while')) { next(); expect('('); const c = expr(); expect(')'); return { k: 'while', c, body: stmt(), line: t.line }; }
      if (is('for')) { next(); expect('('); const init = is(';') ? null : simple(); expect(';'); const c = is(';') ? { k: 'num', v: 1 } : expr(); expect(';'); const step = is(')') ? null : simple(); expect(')'); return { k: 'for', init, c, step, body: stmt(), line: t.line }; }
      if (is('return')) { next(); const e = is(';') ? null : expr(); expect(';'); return { k: 'return', e, line: t.line }; }
      if (is(';')) { next(); return { k: 'block', list: [] }; }
      const s = simple(); expect(';'); return s;
    }
    function simple() {
      const line = peek().line;
      const e = expr();
      if (is('=') || is('+=') || is('-=')) { const op = next().v; let r = expr(); if (op !== '=') r = { k: 'bin', op: op[0], a: e, b: r }; return { k: 'assign', lhs: e, rhs: r, line }; }
      if (is('++') || is('--')) { const op = next().v; return { k: 'assign', lhs: e, rhs: { k: 'bin', op: op[0], a: e, b: { k: 'num', v: 1 } }, line }; }
      return { k: 'expr', e, line };
    }
    function expr(level = 0) {
      if (level === PREC.length) return unary();
      let a = expr(level + 1);
      while (peek().t === 'op' && PREC[level].includes(peek().v)) { const op = next(); const b = expr(level + 1); if ('*/%'.includes(op.v)) throw new Error(`line ${op.line}: the SIM-8 CPU has no multiply/divide instruction. Use + in a loop, or << / >> by a constant.`); a = { k: 'bin', op: op.v, a, b, line: op.line }; }
      return a;
    }
    function unary() {
      const t = peek();
      if (t.t === 'op' && ['-', '!', '~', '*', '&'].includes(t.v)) { next(); return { k: 'un', op: t.v, e: unary(), line: t.line }; }
      return postfix();
    }
    function postfix() {
      let e = primary();
      while (is('[')) { next(); const i = expr(); expect(']'); e = { k: 'index', base: e, i, line: peek().line }; }
      return e;
    }
    function primary() {
      const t = next();
      if (t.t === 'num') return { k: 'num', v: t.v };
      if (t.t === 'str') return { k: 'str', v: t.v, line: t.line };
      if (t.t === 'id') {
        if (is('(')) { next(); const args = []; while (!is(')')) { args.push(expr()); if (is(',')) next(); } expect(')'); return { k: 'call', name: t.v, args, line: t.line }; }
        return { k: 'var', name: t.v, line: t.line };
      }
      if (t.v === '(') { const e = expr(); expect(')'); return e; }
      throw new Error(`line ${t.line}: unexpected '${t.v}'`);
    }
    return prog;
  }

  // ---------------- code generation ----------------
  OS.compileC = function (src) {
    const prog = parse(lex(src));
    const out = { text: [], rodata: [], data: [], bss: [] };
    const globals = {}; let lab = 0, strN = 0;
    const used = new Set();
    const L = () => '__L' + (lab++);
    const emit = (s, c) => out.text.push('    ' + s + (c ? '  ; ' + c : ''));
    const label = n => out.text.push(n + ':');
    prog.globals.forEach(g => {
      if (globals[g.name]) throw new Error(`line ${g.line}: ${g.name} declared twice`);
      globals[g.name] = g;
      const sec = g.init ? (g.constQ ? 'rodata' : 'data') : 'bss';
      g.sec = sec;
      const why = sec === 'rodata' ? 'const → read-only data' : sec === 'data' ? 'initialised global → .data' : 'uninitialised global → .bss (zeroed)';
      out[sec].push(`${g.name}:  ; ${why}`);
      if (g.init) { const bytes = g.init.slice(); while (bytes.length < g.size) bytes.push(0); out[sec].push('    .byte ' + bytes.join(', ')); }
      else out[sec].push('    .space ' + g.size);
    });
    const funcs = {}; prog.funcs.forEach(f => funcs[f.name] = f);
    if (!funcs.main) throw new Error('no main() function');
    // startup code
    out.text.push('; ---- startup (crt0): set up and call main ----');
    label('_start');
    if (funcs.isr) out.text.push('.isr isr');
    emit('CALL main'); emit('HLT', 'main returned: stop');

    prog.funcs.forEach(f => {
      // collect locals
      const locals = [];
      (function walk(n) { if (!n || typeof n !== 'object') return; if (n.k === 'decl') { if (locals.includes(n.name) || f.params.includes(n.name)) throw new Error(`line ${n.line}: ${n.name} declared twice`); locals.push(n.name); } for (const k in n) if (k !== 'init') { const v = n[k]; if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') walk(v); } })(f.body);
      const isISR = f.name === 'isr';
      const nL = locals.length, nP = f.params.length;
      let depth = 0; // extra bytes pushed during expression evaluation
      const saveRegs = isISR ? 4 : 0;
      const off = name => {
        let i = locals.indexOf(name); if (i >= 0) return depth + i;
        i = f.params.indexOf(name); if (i >= 0) return depth + nL + saveRegs + 1 + (nP - 1 - i) + (isISR ? 1 : 0);
        return null;
      };
      const ret = L();
      out.text.push('');
      out.text.push(`; ---- function ${f.name}(${f.params.join(', ')})${nL ? '  locals: ' + locals.join(', ') : ''} ----`);
      label(f.name);
      if (isISR) { [0, 1, 2, 3].forEach(r => emit('PUSH R' + r, r === 0 ? 'interrupt handler: save every register of the interrupted program' : '')); }
      if (nL) emit(`ADDSP ${(-nL) & 255}`, `reserve ${nL} byte(s) for locals: ${locals.join(', ')}`);
      const push = r => { emit('PUSH ' + r); depth++; }, pop = r => { emit('POP ' + r); depth--; };

      function lvalAddr(e) { // compute address into R0; returns true. Only for index/deref/global
        if (e.k === 'index') {
          const b = e.base;
          if (b.k === 'var' && globals[b.name] && globals[b.name].array) { gen(e.i); emit(`ADDI R0, ${b.name}`, `address of ${b.name}[i]`); return; }
          gen(e.i); push('R0'); gen(b); pop('R1'); emit('ADD R0, R1', 'pointer + index'); return;
        }
        if (e.k === 'un' && e.op === '*') { gen(e.e); return; }
        throw new Error(`line ${e.line}: cannot take this address`);
      }
      function loadVar(name, line) {
        const o = off(name);
        if (o != null) return emit(`LDS R0, ${o}`, name);
        const g = globals[name]; if (!g) throw new Error(`line ${line}: unknown variable ${name}`);
        if (g.array) return emit(`LDI R0, ${name}`, `array name = its address`);
        emit(`LD R0, [${name}]`, `global ${name} (${g.sec})`);
      }
      function storeVar(name, line) {
        const o = off(name);
        if (o != null) return emit(`STS R0, ${o}`, name);
        const g = globals[name]; if (!g) throw new Error(`line ${line}: unknown variable ${name}`);
        if (g.array) throw new Error(`line ${line}: cannot assign to array ${name}`);
        if (g.constQ) throw new Error(`line ${line}: ${name} is const (it lives in read-only memory)`);
        emit(`ST R0, [${name}]`, `global ${name}`);
      }
      const isCmp = op => ['==', '!=', '<', '>', '<=', '>='].includes(op);
      // jump to `fl` when condition false
      function cond(c, fl) {
        if (c.k === 'num') { if (!c.v) emit('JMP ' + fl, 'always false'); return; }
        if (c.k === 'un' && c.op === '!') { const t = L(); condTrue(c.e, fl); return; }
        if (c.k === 'bin' && c.op === '&&') { cond(c.a, fl); cond(c.b, fl); return; }
        if (c.k === 'bin' && c.op === '||') { const ok = L(), nx = L(); cond(c.a, nx); emit('JMP ' + ok); label(nx); cond(c.b, fl); label(ok); return; }
        if (c.k === 'bin' && isCmp(c.op)) {
          let op = c.op;
          if (c.b.k === 'num' && (op !== '>' && op !== '<=' || c.b.v < 255)) {
            gen(c.a);
            let k = c.b.v;
            if (op === '>') { op = '>='; k++; } else if (op === '<=') { op = '<'; k++; }
            emit(`CMPI R0, ${k}`, `${c.a.name || 'value'} ${c.op} ${c.b.v} ?`);
          } else {
            gen(c.a); push('R0'); gen(c.b); emit('MOV R1, R0'); pop('R0');
            if (op === '>' || op === '<=') { emit('CMP R1, R0', 'a ' + c.op + ' b  is tested as  b ' + (op === '>' ? '<' : '>=') + ' a'); op = op === '>' ? '<' : '>='; }
            else emit('CMP R0, R1');
          }
          emit({ '==': 'JNZ ', '!=': 'JZ ', '<': 'JNC ', '>=': 'JC ' }[op] + fl, 'skip if condition is false');
          return;
        }
        gen(c); emit('CMPI R0, 0'); emit('JZ ' + fl, 'false (zero) → skip');
      }
      function condTrue(c, tl) { const f = L(); cond(c, f); emit('JMP ' + tl); label(f); }
      function gen(e) {
        switch (e.k) {
          case 'num': return emit(`LDI R0, ${e.v}`);
          case 'str': { const n = '__str' + (strN++); out.rodata.push(`${n}:  ; string literal → read-only data`); out.rodata.push(`    .string "${e.v.replace(/\n/g, '\\n').replace(/"/g, '\\"')}"`); return emit(`LDI R0, ${n}`, 'address of the string'); }
          case 'var': return loadVar(e.name, e.line);
          case 'index': lvalAddr(e); emit('MOV R1, R0'); return emit('LDR R0, [R1]', 'load element');
          case 'un':
            if (e.op === '-') { gen(e.e); emit('NOT R0'); return emit('INC R0', 'two\'s complement negation'); }
            if (e.op === '~') { gen(e.e); return emit('NOT R0'); }
            if (e.op === '*') { gen(e.e); emit('MOV R1, R0'); return emit('LDR R0, [R1]', 'dereference'); }
            if (e.op === '&') { if (e.e.k === 'var' && globals[e.e.name]) return emit(`LDI R0, ${e.e.name}`, `&${e.e.name}`); if (e.e.k === 'index') return lvalAddr(e.e); throw new Error(`line ${e.line}: & only works on globals or array elements here`); }
            if (e.op === '!') return boolVal(e);
            break;
          case 'bin':
            if (isCmp(e.op) || e.op === '&&' || e.op === '||') return boolVal(e);
            if ((e.op === '<<' || e.op === '>>') && e.b.k === 'num') { gen(e.a); for (let i = 0; i < Math.min(e.b.v, 8); i++) emit(e.op === '<<' ? 'SHL R0' : 'SHR R0'); return; }
            if (e.op === '<<' || e.op === '>>') throw new Error(`line ${e.line}: shift amount must be a constant`);
            if ((e.op === '+' || e.op === '-') && e.b.k === 'num') { gen(e.a); if (e.b.v === 1) return emit(e.op === '+' ? 'INC R0' : 'DEC R0'); return emit(`${e.op === '+' ? 'ADDI' : 'SUBI'} R0, ${e.b.v}`); }
            gen(e.a); push('R0'); gen(e.b); emit('MOV R1, R0'); pop('R0');
            return emit({ '+': 'ADD', '-': 'SUB', '&': 'AND', '|': 'OR', '^': 'XOR' }[e.op] + ' R0, R1');
          case 'call': return call(e);
        }
        throw new Error(`line ${e.line || '?'}: unsupported expression`);
      }
      function boolVal(e) { const f = L(), end = L(); cond(e, f); emit('LDI R0, 1'); emit('JMP ' + end); label(f); emit('LDI R0, 0'); label(end); }
      function call(e) {
        const a = e.args, n = e.name;
        const port = (x, nm) => { if (x.k !== 'num') throw new Error(`line ${e.line}: ${nm} needs a constant port number`); return x.v; };
        switch (n) {
          case 'putc': gen(a[0]); return emit('OUT R0, SCREEN', 'putc: write character to the screen controller');
          case 'getc': { const l = L(); label(l); emit('IN R0, KBD_STATUS', 'getc: poll the keyboard status register'); emit('CMPI R0, 0'); emit('JZ ' + l, 'no key yet → keep polling (busy-wait)'); return emit('IN R0, KBD_DATA', 'read the key code'); }
          case 'in': return emit(`IN R0, ${port(a[0], 'in')}`);
          case 'out': gen(a[1]); return emit(`OUT R0, ${port(a[0], 'out')}`);
          case 'ei': return emit('EI', 'enable interrupts');
          case 'di': return emit('DI');
          case 'halt': return emit('HLT');
          case 'free': return emit('NOP', 'free(): this bump allocator never reuses memory (see the malloc simulation for real allocators)');
          case 'malloc': used.add('malloc'); gen(a[0]); push('R0'); emit('CALL __malloc', 'ask the allocator for heap memory'); emit('ADDSP 1'); depth--; return;
          case 'putn': used.add('putn'); gen(a[0]); push('R0'); emit('CALL __putn', 'print a number in decimal'); emit('ADDSP 1'); depth--; return;
          case 'puts': used.add('puts'); gen(a[0]); push('R0'); emit('CALL __puts', 'print a 0-terminated string'); emit('ADDSP 1'); depth--; return;
        }
        const fn = funcs[n]; if (!fn) throw new Error(`line ${e.line}: unknown function ${n}()`);
        if (fn.params.length !== a.length) throw new Error(`line ${e.line}: ${n}() expects ${fn.params.length} argument(s)`);
        a.forEach(x => { gen(x); push('R0'); });
        emit('CALL ' + n, `return address is pushed on the stack`);
        if (a.length) { emit(`ADDSP ${a.length}`, 'caller removes the arguments'); depth -= a.length; }
      }
      function st(s) {
        switch (s.k) {
          case 'block': s.list.forEach(st); return;
          case 'decls': s.list.forEach(d => { if (d.init) { gen(d.init); storeVar(d.name, d.line); } }); return;
          case 'expr': gen(s.e); return;
          case 'assign':
            if (s.lhs.k === 'var') { gen(s.rhs); return storeVar(s.lhs.name, s.line); }
            lvalAddr(s.lhs); push('R0'); gen(s.rhs); pop('R1'); return emit('STR R0, [R1]', 'store through pointer');
          case 'if': { const f = L(), end = L(); cond(s.c, f); st(s.a); if (s.b) { emit('JMP ' + end); label(f); st(s.b); label(end); } else label(f); return; }
          case 'while': { const top = L(), end = L(); label(top); cond(s.c, end); st(s.body); emit('JMP ' + top, 'loop back'); label(end); return; }
          case 'for': { const top = L(), end = L(); if (s.init) st(s.init); label(top); cond(s.c, end); st(s.body); if (s.step) st(s.step); emit('JMP ' + top); label(end); return; }
          case 'return': if (s.e) gen(s.e); emit('JMP ' + ret, 'return value is in R0'); return;
        }
      }
      st(f.body);
      label(ret);
      if (nL) emit(`ADDSP ${nL}`, 'free the locals');
      if (isISR) { [3, 2, 1, 0].forEach(r => emit('POP R' + r)); emit('IRET', 'return from interrupt'); }
      else emit('RET');
    });
    if (used.has('malloc')) {
      out.text.push('', '; ---- runtime: malloc(n) = bump allocator, moves the program break ----');
      out.text.push('__malloc:', '    LD R0, [__brk]  ; current break = returned pointer', '    LDS R1, 1  ; n (argument)', '    ADD R1, R0  ; new break', '    ST R1, [__brk]', '    RET');
      out.data.push('__brk:  ; program break: end of the heap (starts right after .bss)', '    .byte __heap');
    }
    if (used.has('puts')) {
      out.text.push('', '; ---- runtime: puts(s) ----', '__puts:', '    LDS R1, 1  ; pointer to string', '__puts1:', '    LDR R0, [R1]', '    CMPI R0, 0', '    JZ __puts2', '    OUT R0, SCREEN', '    INC R1', '    JMP __puts1', '__puts2:', '    RET');
    }
    if (used.has('putn')) {
      out.text.push('', '; ---- runtime: putn(n) prints 0..255 in decimal (no divide: repeated subtraction) ----',
        '__putn:', '    LDS R0, 1', '    LDI R3, 0  ; printed-a-digit flag', '    LDI R2, 100', '    CALL __pd', '    LDI R2, 10', '    CALL __pd', '    ADDI R0, 48', '    OUT R0, SCREEN', '    RET',
        '__pd:', '    LDI R1, 48  ; digit = \'0\'', '__pd1:', '    CMP R0, R2', '    JC __pd2', '    SUB R0, R2', '    INC R1', '    JMP __pd1', '__pd2:', '    CMPI R1, 48', '    JNZ __pd3', '    CMPI R3, 0', '    JZ __pd4', '__pd3:', '    OUT R1, SCREEN', '    LDI R3, 1', '__pd4:', '    RET');
    }
    let asm = '; generated by mini-C for the SIM-8 machine\n.text\n' + out.text.join('\n') + '\n';
    if (out.rodata.length) asm += '\n.rodata\n' + out.rodata.join('\n') + '\n';
    if (out.data.length) asm += '\n.data\n' + out.data.join('\n') + '\n';
    if (out.bss.length) asm += '\n.bss\n' + out.bss.join('\n') + '\n';
    return { asm, globals, funcs: Object.keys(funcs) };
  };

  OS.EXAMPLES = {
    'C: Hello screen (strings, .rodata, loop)': { lang: 'c', src:
`// Prints a string from read-only data, char by char.
const char msg[] = "Hi Swampi!";

int main() {
    int i = 0;
    while (msg[i] != 0) {
        putc(msg[i]);
        i = i + 1;
    }
    return 0;
}
` },
    'C: All the segments (data, bss, heap, stack, recursion)': { lang: 'c', src:
`// Every variable lands in a different segment.
int counter = 3;        // .data  (initialised global)
int total;              // .bss   (uninitialised -> zero)
const char lbl[] = "sum="; // .rodata (read-only)

int sum(int n) {        // n lives on the STACK
    if (n == 0) return 0;
    return n + sum(n - 1);   // recursion: one frame per call
}

int main() {
    int *p = malloc(3);       // p on the stack, *p on the HEAP
    total = sum(counter);
    p[0] = total;
    puts(lbl);
    putc(p[0] + '0');        // 3+2+1 = 6
    return 0;
}
` },
    'C: Keyboard echo (polling)': { lang: 'c', src:
`// Busy-waits on the keyboard status register,
// then echoes every key on the screen.
int main() {
    while (1) {
        int c = getc();      // poll KBD_STATUS, read KBD_DATA
        if (c == 'q') return 0;
        putc(c);
    }
}
` },
    'C: Keyboard with interrupts (isr)': { lang: 'c', src:
`// The CPU does useful work (counting) and is interrupted
// whenever a key arrives. No polling.
int ticks;
int keys;

void isr() {                 // installed in the interrupt vector
    int c = in(1);           // KBD_DATA: also acknowledges the IRQ
    putc(c);
    keys = keys + 1;
}

int main() {
    ei();                    // enable interrupts
    while (1) {
        ticks = ticks + 1;   // the "main program"
    }
}
` },
    'C: Stack overflow (heap meets stack)': { lang: 'c', src:
`// Infinite recursion: every call pushes a frame until the
// stack collides with the heap.
int depth;
int dive(int n) {
    depth = n;
    return dive(n + 1) + 1;
}
int main() { return dive(1); }
` },
    'C: Segfault (write to read-only text)': { lang: 'c', src:
`// Writing through a bad pointer: address 0x08 is code.
int main() {
    int *p = 8;     // points into .text
    p[0] = 42;      // -> segmentation fault
    return 0;
}
` },
    'ASM: Mouse + keyboard interrupts': { lang: 'asm', src:
`; Interrupt-driven: click on the screen or type a key.
; The handler asks the interrupt controller WHO interrupted.
.text
.isr handler
start:  EI
idle:   JMP idle          ; the CPU just waits

handler:
        PUSH R0
        PUSH R1
        IN   R0, IRQ_CAUSE    ; bit0 = keyboard, bit1 = mouse
        MOV  R1, R0
        LDI  R0, 1
        AND  R0, R1
        JZ   mouse
        IN   R0, KBD_DATA     ; key -> screen
        OUT  R0, SCREEN
        JMP  done
mouse:  IN   R0, MOUSE_X      ; column
        IN   R1, MOUSE_Y      ; row (reading it acks the IRQ)
        SHL  R1               ; row*32 = 5 left shifts
        SHL  R1
        SHL  R1
        SHL  R1
        SHL  R1
        ADD  R1, R0
        OUT  R1, CURSOR       ; move cursor to the click
        LDI  R0, '*'
        OUT  R0, SCREEN
done:   POP  R1
        POP  R0
        IRET
` },
    'ASM: ALU tour (flags)': { lang: 'asm', src:
`; Watch the flags Z N C V change.
.text
    LDI  R0, 200
    LDI  R1, 100
    ADD  R0, R1     ; 300 > 255 -> carry C=1, result 44
    LDI  R0, 100
    LDI  R1, 100
    ADD  R0, R1     ; 200: N=1 and V=1 (signed overflow)
    LDI  R2, 5
    SUBI R2, 5      ; 0 -> Z=1
    LDI  R2, 3
    CMPI R2, 7      ; 3 < 7 -> borrow C=1
    LDI  R3, 0b10110001
    SHL  R3         ; bit 7 -> C
    XOR  R3, R3     ; quick way to clear a register
    HLT
` },
    'ASM: Multiply by shift-and-add': { lang: 'asm', src:
`; R2 = R0 * R1 without a multiply instruction
.text
      LDI R0, 13      ; multiplicand
      LDI R1, 11      ; multiplier
      LDI R2, 0       ; result
loop: CMPI R1, 0
      JZ  done
      MOV R3, R1
      SHR R3          ; lowest bit of R1 -> carry
      JNC skip
      ADD R2, R0      ; bit was 1: add shifted multiplicand
skip: SHL R0
      SHR R1
      JMP loop
done: ST R2, [result]
      HLT
.bss
result: .space 1
` }
  };
})(typeof window !== 'undefined' ? window : globalThis);
