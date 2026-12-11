/* core.js — shared helpers, registry, step player. Plain globals so the app runs from file:// */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  OS.sims = [];
  // The categories of the dashboard. A sim must name one of these ids in `cat`.
  OS.CATS = [
    ['circuits', 'Digital circuits', 'From gates to flip-flops: the bricks of every CPU'],
    ['machine', 'The computer & CPU', 'Von Neumann machine, ALU, pipeline, caches, data representation'],
    ['memory', 'Memory management', 'Process layout, malloc, paging, multi-level page tables, page replacement'],
    ['proc', 'Processes & scheduling', 'Scheduler, fork/exec, signals, deadlock'],
    ['sync', 'Concurrency & synchronisation', 'Races, locks, Peterson, condition variables, semaphores, classic problems'],
    ['linux', 'Linux internals', 'Boot, syscalls, file descriptors & pipes, file systems, disks']
  ];
  /* The sim contract (see CONTRIBUTING.md). Every sim must have all of these, including `source`: the reading
     reference shown under "How it works". A sim that breaks the contract is still listed, but it opens as an
     error page and OS.registryErrors is non-empty, which makes `node tests/run.js` and the browser tests fail. */
  OS.SIM_REQUIRED = {
    id: v => typeof v === 'string' && /^[a-z][a-z0-9]*$/.test(v),
    cat: v => OS.CATS.some(c => c[0] === v),
    title: v => typeof v === 'string' && v.length > 2,
    desc: v => typeof v === 'string' && v.length > 10,
    theory: v => typeof v === 'string' && v.length > 40,
    source: v => typeof v === 'string' && /OSTEP|CS:APP|LINFO1252|man7|manual page/.test(v),
    mount: v => typeof v === 'function'
  };
  OS.registryErrors = [];
  OS.register = function (sim) {
    const bad = Object.keys(OS.SIM_REQUIRED).filter(k => !OS.SIM_REQUIRED[k](sim[k]));
    if (OS.sims.some(x => x.id === sim.id)) bad.push('id (duplicate)');
    ['desc', 'tags', 'source', 'theory', 'title'].forEach(k => { if (/\bTODO\b/.test(sim[k] || '')) bad.push(k + ' (still TODO)'); });
    if (bad.length) {
      sim.broken = bad;
      OS.registryErrors.push(`${sim.id || '(no id)'}: missing or invalid ${bad.join(', ')}`);
      if (typeof console !== 'undefined') console.error('OS.register: ' + OS.registryErrors[OS.registryErrors.length - 1]);
    }
    OS.sims.push(sim);
  };

  // ---------- DOM builders ----------
  function apply(el, attrs) {
    if (!attrs) return el;
    for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.setAttribute('class', v);
      else if (k === 'style' && typeof v === 'object') { for (const p in v) { if (p.startsWith('--')) el.style.setProperty(p, v[p]); else el.style[p] = v[p]; } }
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    return el;
  }
  function add(el, kids) {
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  OS.h = function (tag, attrs, ...kids) { return add(apply(document.createElement(tag), attrs), kids); };
  const NS = 'http://www.w3.org/2000/svg';
  OS.s = function (tag, attrs, ...kids) { return add(apply(document.createElementNS(NS, tag), attrs), kids); };
  OS.clear = function (el) { while (el.firstChild) el.removeChild(el.firstChild); return el; };

  // ---------- number formatting ----------
  OS.hex = (v, d = 2) => (v >>> 0).toString(16).toUpperCase().padStart(d, '0');
  OS.bin = (v, d = 8) => (v >>> 0).toString(2).padStart(d, '0').slice(-d);
  OS.chr = (v) => (v >= 32 && v < 127) ? String.fromCharCode(v) : (v === 10 ? '\\n' : '·');
  OS.rand = function (seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
  OS.palette = ['#4f8cff', '#ff7a59', '#38c793', '#c77dff', '#ffc145', '#ff5d8f', '#2ec4b6', '#a3a847', '#e76f51', '#8ecae6', '#90be6d', '#f28482'];

  // ---------- UI pieces ----------
  OS.btn = function (label, help, onclick, cls) {
    return OS.h('button', { class: 'btn ' + (cls || ''), title: help, 'data-help': help, onclick }, label);
  };
  OS.field = function (label, input, help) {
    return OS.h('label', { class: 'field', title: help || '' }, OS.h('span', null, label), input);
  };
  OS.input = function (value, attrs) { return OS.h('input', Object.assign({ value: String(value) }, attrs || {})); };
  OS.select = function (options, value, onchange) {
    const sel = OS.h('select', { onchange });
    options.forEach(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; const op = OS.h('option', { value: v }, t); if (v === value) op.selected = true; sel.appendChild(op); });
    return sel;
  };
  // Help bar: hovering any button with data-help shows what it does
  OS.helpBar = function (root) {
    const bar = OS.h('div', { class: 'helpbar' }, 'Hover or focus any button to see what it does.');
    root.addEventListener('mouseover', e => { const b = e.target.closest('[data-help]'); if (b) bar.textContent = b.getAttribute('data-help'); });
    root.addEventListener('focusin', e => { const b = e.target.closest('[data-help]'); if (b) bar.textContent = b.getAttribute('data-help'); });
    return bar;
  };
  // Standard sim layout
  OS.layout = function (el, sim) {
    OS.clear(el);
    const controls = OS.h('div', { class: 'controls' });
    const stage = OS.h('div', { class: 'stage' });
    const side = OS.h('div', { class: 'side' });
    const explain = OS.h('div', { class: 'explain' });
    const theory = OS.h('details', { class: 'theory' }, OS.h('summary', null, 'How it works (theory)'), OS.h('div', { html: sim.theory || '' }));
    const source = sim.source ? OS.h('p', { class: 'source' }, OS.h('b', null, 'Read more: '), sim.source) : null;
    side.append(explain, theory);
    if (source) side.append(source);
    const body = OS.h('div', { class: 'simbody' }, stage, side);
    el.append(controls, body);
    el.insertBefore(OS.helpBar(el), body);
    return { controls, stage, side, explain, body };
  };

  // ---------- Frame player ----------
  // frames: array of arbitrary objects with .msg ; render(frame, index)
  OS.Player = function (container, opts) {
    const p = { frames: [], i: 0, timer: null, speed: 600, render: opts.render, onEnd: opts.onEnd };
    const lbl = OS.h('span', { class: 'counter' }, '0/0');
    const runB = OS.btn('▶ Run', 'Play all remaining steps automatically at the chosen speed. Click again to pause.', () => p.toggle(), 'primary');
    const firstB = OS.btn('⏮', 'Go back to the very first step.', () => p.go(0));
    const backB = OS.btn('◀ Back', 'Undo one step: return to the previous state.', () => p.go(p.i - 1));
    const stepB = OS.btn('Step ▶', 'Advance exactly one step and explain what happened.', () => p.go(p.i + 1));
    const lastB = OS.btn('⏭', 'Jump to the final state.', () => p.go(p.frames.length - 1));
    const speed = OS.h('input', { type: 'range', min: 50, max: 1500, value: 1550 - p.speed, title: 'Animation speed (right = faster)' });
    speed.addEventListener('input', () => { p.speed = 1550 - (+speed.value); if (p.timer) { p.pause(); p.play(); } });
    const bar = OS.h('div', { class: 'player' },
      firstB, backB, stepB, runB, lastB,
      OS.h('span', { class: 'speedlbl', title: 'Animation speed' }, 'speed', speed), lbl);
    container.appendChild(bar);
    p.load = function (frames, start) { p.pause(); p.frames = frames; p.go(start || 0); };
    p.go = function (i) {
      if (!p.frames.length) return;
      p.i = Math.max(0, Math.min(p.frames.length - 1, i));
      lbl.textContent = (p.i + 1) + '/' + p.frames.length;
      const atEnd = p.i === p.frames.length - 1;
      stepB.disabled = lastB.disabled = atEnd;
      firstB.disabled = backB.disabled = p.i === 0;
      p.render(p.frames[p.i], p.i);
      if (p.i === p.frames.length - 1) { p.pause(); if (p.onEnd) p.onEnd(); }
    };
    p.play = function () { if (p.i >= p.frames.length - 1) p.go(0); runB.textContent = '⏸ Pause'; p.timer = setInterval(() => p.go(p.i + 1), p.speed); };
    p.pause = function () { clearInterval(p.timer); p.timer = null; runB.textContent = '▶ Run'; };
    p.toggle = function () { p.timer ? p.pause() : p.play(); };
    p.destroy = () => p.pause();
    return p;
  };

  // Simple table builder: rows = array of arrays; cls fn optional
  OS.table = function (head, rows, cellCls) {
    const t = OS.h('table', { class: 'tbl' });
    if (head) t.appendChild(OS.h('tr', null, head.map(x => OS.h('th', null, x))));
    rows.forEach((r, ri) => t.appendChild(OS.h('tr', null, r.map((c, ci) => OS.h('td', { class: cellCls ? cellCls(ri, ci, c) : '' }, c instanceof Node ? c : String(c))))));
    return t;
  };
  OS.msg = function (explainEl, title, text, extra) {
    OS.clear(explainEl);
    explainEl.append(OS.h('h4', null, title || ''), OS.h('p', { html: text || '' }));
    if (extra) explainEl.append(extra);
  };
})(typeof window !== 'undefined' ? window : globalThis);
