/* core.js — shared helpers, registry, step player. Plain globals so the app runs from file:// */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  OS.sims = [];
  OS.register = function (sim) { OS.sims.push(sim); };

  // ---------- DOM builders ----------
  function apply(el, attrs) {
    if (!attrs) return el;
    for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.setAttribute('class', v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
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
    side.append(explain, theory);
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
    const speed = OS.h('input', { type: 'range', min: 50, max: 1500, value: 1550 - p.speed, title: 'Animation speed (right = faster)' });
    speed.addEventListener('input', () => { p.speed = 1550 - (+speed.value); if (p.timer) { p.pause(); p.play(); } });
    const bar = OS.h('div', { class: 'player' },
      OS.btn('⏮', 'Go back to the very first step.', () => p.go(0)),
      OS.btn('◀ Back', 'Undo one step: return to the previous state.', () => p.go(p.i - 1)),
      OS.btn('Step ▶', 'Advance exactly one step and explain what happened.', () => p.go(p.i + 1)),
      runB,
      OS.btn('⏭', 'Jump to the final state.', () => p.go(p.frames.length - 1)),
      OS.h('span', { class: 'speedlbl', title: 'Animation speed' }, 'speed', speed), lbl);
    container.appendChild(bar);
    p.load = function (frames, start) { p.pause(); p.frames = frames; p.go(start || 0); };
    p.go = function (i) {
      if (!p.frames.length) return;
      p.i = Math.max(0, Math.min(p.frames.length - 1, i));
      lbl.textContent = (p.i + 1) + '/' + p.frames.length;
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
