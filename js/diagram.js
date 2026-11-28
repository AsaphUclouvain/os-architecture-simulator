/* diagram.js — clean-wiring SVG diagrams (ported from the Network lab): boxes with data-rect, orthogonal wires
   with hop arcs where a wire passes over another without joining, dots for real joins, and OS.wireCheck() used by
   the browser tests to prove no wire passes behind a box it does not connect to. */
(function (G) {
  'use strict';
  const OS = G.OS;
  const { s } = OS;
  // ---------- Diagram ----------
  // Wires are orthogonal polylines. When a new wire crosses an existing one, a small hop arc is drawn on the
  // new wire (it passes over without connecting). Real joins are drawn with dots (D.dot).
  OS.Diagram = function (W, H, opts) {
    opts = opts || {};
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'diagram', preserveAspectRatio: 'xMidYMid meet' });
    if (opts.minWidth) svg.style.minWidth = opts.minWidth + 'px';
    const gBg = s('g'), gW = s('g', { class: 'wires' }), gD = s('g'), gN = s('g', { class: 'nodes' }), gT = s('g', { class: 'tokens' });
    svg.append(gBg, gW, gD, gN, gT);
    const D = { svg, W, H, nodes: {}, segs: [], wires: {}, bg: gBg, top: gT };
    const R = 5; // hop radius

    D.node = function (o) {
      const g = s('g', { class: 'node' + (o.onclick ? ' clickable' : '') + (o.cls ? ' ' + o.cls : ''), 'data-node': o.id, 'data-rect': [o.x, o.y, o.w, o.h].join(',') });
      if (o.help) g.setAttribute('data-help', o.help);
      const rect = s('rect', { x: o.x, y: o.y, width: o.w, height: o.h, rx: o.rx == null ? 8 : o.rx, fill: o.fill || '#1b2438', stroke: o.stroke || '#3a4a6e', 'stroke-width': o.sw || 1.5 });
      g.appendChild(rect);
      let ty = o.y + o.h / 2 + 4;
      if (o.icon) {
        g.appendChild(s('text', { x: o.x + o.w / 2, y: o.y + (o.label ? o.h * 0.42 : o.h * 0.62), 'text-anchor': 'middle', 'font-size': o.iconSize || Math.min(26, o.h * 0.42) }, o.icon));
        ty = o.y + o.h * 0.42 + 18;
      }
      if (o.label) {
        if (o.sub && !o.icon) ty -= 6;
        g.appendChild(s('text', { x: o.align === 'left' ? o.x + 10 : o.x + o.w / 2, y: ty, 'text-anchor': o.align === 'left' ? 'start' : 'middle', 'font-size': o.fs || 12.5, 'font-weight': 600, fill: o.color || '#e6ebf5' }, o.label));
      }
      if (o.sub) g.appendChild(s('text', { x: o.x + o.w / 2, y: ty + 13, 'text-anchor': 'middle', 'font-size': o.subfs || 10, fill: '#93a0bd', class: o.subMono ? 'mono' : '' }, o.sub));
      if (o.onclick) g.addEventListener('click', o.onclick);
      gN.appendChild(g);
      D.nodes[o.id] = Object.assign({ g, rect }, o);
      return g;
    };
    // point on the edge of a node: side l/r/t/b, t = 0..1 along the edge
    D.port = function (id, side, t) {
      const n = D.nodes[id]; t = t == null ? 0.5 : t;
      if (side === 'l') return [n.x, n.y + n.h * t];
      if (side === 'r') return [n.x + n.w, n.y + n.h * t];
      if (side === 't') return [n.x + n.w * t, n.y];
      return [n.x + n.w * t, n.y + n.h];
    };
    function crossings(a, b) { // a: new segment, returns crossing points with existing segments
      const out = [];
      const ah = a[0][1] === a[1][1], av = a[0][0] === a[1][0];
      if (!ah && !av) return out;
      for (const sg of D.segs) {
        const bh = sg.p[0][1] === sg.p[1][1], bv = sg.p[0][0] === sg.p[1][0];
        if (ah && bv) {
          const x = sg.p[0][0], y = a[0][1];
          const ax0 = Math.min(a[0][0], a[1][0]), ax1 = Math.max(a[0][0], a[1][0]);
          const by0 = Math.min(sg.p[0][1], sg.p[1][1]), by1 = Math.max(sg.p[0][1], sg.p[1][1]);
          if (x > ax0 + R + 1 && x < ax1 - R - 1 && y > by0 + 1 && y < by1 - 1) out.push(x);
        } else if (av && bh) {
          const y = sg.p[0][1], x = a[0][0];
          const ay0 = Math.min(a[0][1], a[1][1]), ay1 = Math.max(a[0][1], a[1][1]);
          const bx0 = Math.min(sg.p[0][0], sg.p[1][0]), bx1 = Math.max(sg.p[0][0], sg.p[1][0]);
          if (y > ay0 + R + 1 && y < ay1 - R - 1 && x > bx0 + 1 && x < bx1 - 1) out.push(y);
        }
      }
      return out;
    }
    D.path = function (pts, hops) {
      let d = 'M' + pts[0][0] + ' ' + pts[0][1];
      const newSegs = [];
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i];
        const seg = [p, q];
        if (hops !== false) {
          const c = crossings(seg);
          if (p[1] === q[1] && c.length) { // horizontal
            const dir = q[0] > p[0] ? 1 : -1;
            c.sort((a, b) => (a - b) * dir).forEach(x => { d += ` L${x - R * dir} ${p[1]} A${R} ${R} 0 0 ${dir > 0 ? 1 : 0} ${x + R * dir} ${p[1]}`; D.hopCount = (D.hopCount || 0) + 1; });
          } else if (p[0] === q[0] && c.length) {
            const dir = q[1] > p[1] ? 1 : -1;
            c.sort((a, b) => (a - b) * dir).forEach(y => { d += ` L${p[0]} ${y - R * dir} A${R} ${R} 0 0 ${dir > 0 ? 0 : 1} ${p[0]} ${y + R * dir}`; D.hopCount = (D.hopCount || 0) + 1; });
          }
        }
        d += ` L${q[0]} ${q[1]}`;
        newSegs.push(seg);
      }
      return { d, newSegs };
    };
    D.wire = function (o) {
      const { d, newSegs } = D.path(o.pts, o.hops);
      newSegs.forEach(p => D.segs.push({ p, id: o.id }));
      const g = s('g', { class: 'wire' + (o.cls ? ' ' + o.cls : ''), 'data-a': o.a || '', 'data-b': o.b || '', 'data-pts': JSON.stringify(o.pts) });
      if (o.id) g.setAttribute('data-wire', o.id);
      g.appendChild(s('path', { d, fill: 'none', stroke: o.color || '#4a5a80', 'stroke-width': o.width || 2.5, 'stroke-dasharray': o.dash || null, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: 'wpath' }));
      if (o.label) {
        const [lx, ly] = o.labelAt || mid(o.pts);
        g.appendChild(s('text', { x: lx, y: ly + (o.labelDy == null ? -6 : o.labelDy), 'text-anchor': o.anchor || 'middle', 'font-size': o.lfs || 10, fill: o.lcolor || '#8ea0c6' }, o.label));
      }
      gW.appendChild(g);
      if (o.id) D.wires[o.id] = Object.assign({ g }, o);
      return g;
    };
    D.dot = function (x, y, color) { gD.appendChild(s('circle', { cx: x, cy: y, r: 4, fill: color || '#9fb3dd', class: 'joint' })); };
    D.text = function (x, y, t, a) { const e = s('text', Object.assign({ x, y, 'font-size': 11, fill: '#93a0bd' }, a || {}), t); gBg.appendChild(e); return e; };
    // D.label: like D.text but drawn above the nodes, for values written inside a box
    D.label = function (x, y, t, a) { const e = s('text', Object.assign({ x, y, 'font-size': 11, fill: '#e6ebf5', 'pointer-events': 'none' }, a || {}), t); gT.appendChild(e); return e; };
    D.zone = function (x, y, w, hh, label, color) {
      gBg.appendChild(s('rect', { x, y, width: w, height: hh, rx: 14, fill: (color || '#4f8cff') + '10', stroke: (color || '#4f8cff') + '55', 'stroke-dasharray': '6 5' }));
      gBg.appendChild(s('text', { x: x + 10, y: y + 16, 'font-size': 11, fill: (color || '#4f8cff'), 'font-weight': 600 }, label));
    };
    D.highlight = function (ids, cls) {
      cls = cls || 'lit';
      Object.values(D.nodes).forEach(n => n.g.classList.toggle(cls, ids.includes(n.id)));
    };
    D.litWire = function (ids) { Object.values(D.wires).forEach(w => w.g.classList.toggle('lit', ids.includes(w.id))); };
    // animated token along a polyline
    D.token = function (pts, o) {
      o = o || {};
      const g = s('g', { class: 'token' });
      const col = o.color || '#ffc145';
      const label = o.label || '';
      const tw = Math.max(18, label.length * 6.4 + 12);
      g.append(s('rect', { x: -tw / 2, y: -10, width: tw, height: 20, rx: 10, fill: col, stroke: '#0008' }),
        s('text', { x: 0, y: 4, 'text-anchor': 'middle', 'font-size': 10.5, 'font-weight': 700, fill: '#10131a' }, label));
      gT.appendChild(g);
      const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = L[L.length - 1] || 1;
      const at = f => { const d = f * total; let i = 1; while (i < L.length - 1 && L[i] < d) i++; const k = (d - L[i - 1]) / ((L[i] - L[i - 1]) || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]; };
      const dur = o.dur == null ? 600 : o.dur;
      const place = f => { const [x, y] = at(f); g.setAttribute('transform', `translate(${x},${y})`); };
      if (!dur || OS.reducedMotion) { place(o.stay === false ? 0 : 1); return g; }
      const t0 = performance.now();
      place(0);
      const step = now => { if (!g.isConnected) return; const f = Math.min(1, (now - t0) / dur); place(f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2); if (f < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
      return g;
    };
    // radio waves between two points (Wi-Fi). Purely decorative arcs, centre at p.
    D.waves = function (p, dir, color, active) {
      const g = s('g', { class: 'waves' + (active ? ' on' : '') });
      for (let i = 1; i <= 3; i++) {
        const r = 8 + i * 9; const a = dir > 0 ? 0 : Math.PI;
        const x1 = p[0] + r * Math.cos(a - 0.6), y1 = p[1] + r * Math.sin(a - 0.6), x2 = p[0] + r * Math.cos(a + 0.6), y2 = p[1] + r * Math.sin(a + 0.6);
        g.appendChild(s('path', { d: `M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}`, fill: 'none', stroke: color || '#8ecae6', 'stroke-width': 2, style: { animationDelay: (i * 0.18) + 's' } }));
      }
      gBg.appendChild(g); return g;
    };
    function mid(pts) { // midpoint of the longest segment
      let best = 0, bi = 1; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (l > best) { best = l; bi = i; } }
      return [(pts[bi - 1][0] + pts[bi][0]) / 2, (pts[bi - 1][1] + pts[bi][1]) / 2];
    }
    return D;
  };

  // Wiring check used by the browser tests: every wire segment must not pass through a box it does not start/end at.
  OS.wireCheck = function (root) {
    const bad = [];
    (root || document).querySelectorAll('svg.diagram').forEach(svg => {
      const rects = [...svg.querySelectorAll('[data-node]')].map(g => ({ id: g.getAttribute('data-node'), r: g.getAttribute('data-rect').split(',').map(Number) }));
      svg.querySelectorAll('[data-pts]').forEach(w => {
        const pts = JSON.parse(w.getAttribute('data-pts')); const a = w.getAttribute('data-a'), b = w.getAttribute('data-b');
        for (let i = 1; i < pts.length; i++) for (const { id, r } of rects) {
          if (id === a || id === b) continue;
          if (segHitsRect(pts[i - 1], pts[i], r)) bad.push(`${a}-${b} crosses ${id}`);
        }
      });
    });
    return bad;
  };
  function segHitsRect(p, q, r) {
    const [x, y, w, hh] = [r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2];
    // sample along the segment
    const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2);
    for (let i = 0; i <= n; i++) { const t = i / (n || 1); const X = p[0] + (q[0] - p[0]) * t, Y = p[1] + (q[1] - p[1]) * t; if (X > x && X < x + w && Y > y && Y < y + hh) return true; }
    return false;
  }
})(window);
