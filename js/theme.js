/* theme.js: light and dark themes for the simulations.
   The simulations draw with fixed hex colours (written for a dark navy page). This file maps every such colour
   to the current theme, so one drawing works on this site's light page and its dark page (palette: see NEUTRAL below):
   - near-neutral colours (backgrounds, lines, text) keep their role: dark ones stay the page side, light ones the ink side;
   - dark tinted fills (a highlighted row, a cache hit) become soft tints in light mode;
   - bright accents become deeper in light mode so they read on paper.
   It rewrites fill / stroke / stop-color attributes and inline style colours as the sims create them
   (a MutationObserver), and remembers the original so switching theme is exact.
   The same mapping generates css/themed.css (node tools/theme-css.js), so CSS and drawings agree. */
(function (G) {
  'use strict';

  // ---------- colour maths (OKLab / OKLCH) ----------
  const lin = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const gam = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  function rgb2lch(r, g, b) {
    r = lin(r / 255); g = lin(g / 255); b = lin(b / 255);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
  }
  function lch2rgbRaw(L, C, H) {
    const A = C * Math.cos(H * Math.PI / 180), B = C * Math.sin(H * Math.PI / 180);
    const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
    const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
    const s = Math.pow(L - 0.0894841775 * A - 1.2914855480 * B, 3);
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
  }
  function lch2rgb(L, C, H) {
    L = Math.max(0, Math.min(1, L));
    let c = C, out;
    for (let i = 0; i < 24; i++) { // reduce chroma until the colour fits sRGB
      out = lch2rgbRaw(L, c, H);
      if (out.every(v => v >= -0.001 && v <= 1.001)) break;
      c *= 0.88;
    }
    return out.map(v => Math.round(Math.max(0, Math.min(1, gam(Math.max(0, v)))) * 255));
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- the mapping ----------
  // This site's neutrals are a cool graphite (hue 260, almost no chroma): the 'silicon' look of the OS lab.
  // The Network lab and System Design Flows use other palettes; each site owns its own copy of these numbers.
  const NEUTRAL = { hue: 260, chroma: 0.006 };
  function isNeutral(C, H) { return C < 0.045 || (H > 240 && H < 295 && C < 0.066); }
  // dark theme: the sims were drawn for a navy page; drop the navy tint and deepen it into near-black graphite
  function neutralDarkL(L) { return L < 0.6 ? L * 0.84 : L; }
  // light theme lightness for a neutral: page and panels (dark in the source) become paper and white, lines become
  // light greys, and light text becomes dark ink
  function neutralL(L) {
    if (L < 0.30) return Math.min(0.997, 0.962 + (Math.max(L, 0.12) - 0.19) / 0.11 * 0.035);
    if (L < 0.47) return 0.93 - (L - 0.30) / 0.17 * 0.14;
    return 0.2 + 0.54 * Math.pow(Math.max(0, 0.94 - Math.min(L, 0.94)) / 0.47, 0.75);
  }
  function mapRGB(r, g, b, theme) {
    const [L, C, H] = rgb2lch(r, g, b);
    if (theme === 'dark') {
      if (isNeutral(C, H)) return lch2rgb(neutralDarkL(L), Math.min(C * 0.2, NEUTRAL.chroma), NEUTRAL.hue);
      return [r, g, b];
    }
    // light
    if (isNeutral(C, H)) {
      return lch2rgb(clamp(neutralL(L), 0.12, 0.997), Math.min(C * 0.3, NEUTRAL.chroma), NEUTRAL.hue);
    }
    if (L < 0.56) { // dark tinted fill -> soft tint
      return lch2rgb(0.935 - (L - 0.2) * 0.22, Math.min(C * 0.6, 0.075), H);
    }
    // bright accent -> deeper ink that reads on paper
    const yellowish = H > 60 && H < 115;
    return lch2rgb(Math.min(L, yellowish ? 0.6 : 0.58) - (L > 0.8 ? 0.04 : 0), Math.min(C * 1.02, 0.19), H);
  }

  const hx = n => n.toString(16).padStart(2, '0');
  function parseHex(s) {
    s = s.slice(1);
    if (s.length === 3 || s.length === 4) s = s.split('').map(c => c + c).join('');
    const r = parseInt(s.slice(0, 2), 16), g = parseInt(s.slice(2, 4), 16), b = parseInt(s.slice(4, 6), 16);
    const a = s.length === 8 ? s.slice(6, 8) : '';
    return [r, g, b, a];
  }
  const cache = { light: new Map(), dark: new Map() };
  function mapHex(hex, theme) {
    const k = hex.toLowerCase();
    const c = cache[theme];
    if (c.has(k)) return c.get(k);
    const [r, g, b, a] = parseHex(k);
    const [R, Gr, B] = mapRGB(r, g, b, theme);
    const out = '#' + hx(R) + hx(Gr) + hx(B) + a;
    c.set(k, out);
    return out;
  }
  function mapRgbFn(str, theme) { // rgb(1, 2, 3) or rgba(1, 2, 3, 0.5)
    const n = str.match(/[\d.]+/g).map(Number);
    const [R, Gr, B] = mapRGB(n[0], n[1], n[2], theme);
    return n.length > 3 ? `rgba(${R}, ${Gr}, ${B}, ${n[3]})` : `rgb(${R}, ${Gr}, ${B})`;
  }
  const HEX_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g;
  const RGB_RE = /rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*[\d.]+\s*)?\)/g;
  const WB_RE = /^(white|black)$/i;
  function mapValue(v, theme) {
    if (!v || v.indexOf('var(') >= 0) return v;
    if (WB_RE.test(v.trim())) v = v.trim().toLowerCase() === 'white' ? '#ffffff' : '#000000';
    return v.replace(HEX_RE, m => mapHex(m, theme)).replace(RGB_RE, m => mapRgbFn(m, theme));
  }

  const T = { mapHex, mapValue, mapRGB, rgb2lch };
  if (typeof module !== 'undefined' && module.exports) { module.exports = T; return; }

  // ---------- browser: theme state ----------
  const KEY = 'sdflows:theme'; // shared with the System Design Flows site (same origin), so the three labs keep one theme
  const root = document.documentElement;
  const mq = G.matchMedia ? G.matchMedia('(prefers-color-scheme: dark)') : null;
  function chosen() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function current() { return chosen() || (mq && mq.matches ? 'dark' : 'light'); }
  let theme = current();
  root.setAttribute('data-theme', theme);

  // ---------- browser: recolour what the sims draw ----------
  const ATTRS = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color'];
  const orig = new WeakMap();   // el -> {attr: original value}
  const wrote = new WeakMap();  // el -> {attr: value we wrote}
  function rec(map, el) { let o = map.get(el); if (!o) map.set(el, o = {}); return o; }
  function fixAttr(el, a) {
    const v = el.getAttribute(a);
    if (v == null) return;
    const w = wrote.get(el);
    const o = rec(orig, el);
    if (!(w && w[a] === v)) o[a] = v; // someone (a sim) set a new value: that is the new original
    const nv = mapValue(o[a], theme);
    if (nv !== v) { el.setAttribute(a, nv); }
    rec(wrote, el)[a] = nv;
  }
  function fixStyle(el) {
    const st = el.style;
    if (!st || !st.length) return;
    const cur = el.getAttribute('style');
    const w = wrote.get(el);
    const o = rec(orig, el);
    if (!(w && w.style === cur)) { // new inline style from the sim: record the originals of colour properties
      const keep = {};
      for (let i = 0; i < st.length; i++) {
        const p = st[i], v = st.getPropertyValue(p);
        if (/#|rgb|^\s*(white|black)\s*$/i.test(v) && v.indexOf('var(') < 0) {
          // the browser may have normalised a colour we wrote earlier; keep the original if it is unchanged
          keep[p] = (o.st && o.st[p] && o.stw && o.stw[p] === v) ? o.st[p] : v;
        }
      }
      o.st = keep;
    }
    o.stw = {};
    for (const p in o.st) {
      if (st.getPropertyValue(p) === '' ) continue;
      const nv = mapValue(o.st[p], theme);
      if (st.getPropertyValue(p) !== nv) st.setProperty(p, nv, st.getPropertyPriority(p));
      o.stw[p] = st.getPropertyValue(p);
    }
    rec(wrote, el).style = el.getAttribute('style');
  }
  function fixEl(el) {
    if (el.nodeType !== 1) return;
    for (const a of ATTRS) if (el.hasAttribute(a)) fixAttr(el, a);
    if (el.hasAttribute('style')) fixStyle(el);
  }
  function fixTree(el) {
    if (el.nodeType !== 1) return;
    fixEl(el);
    const all = el.getElementsByTagName('*');
    for (let i = 0; i < all.length; i++) fixEl(all[i]);
  }
  let obs = null;
  function start() {
    if (typeof MutationObserver === 'undefined') return;
    fixTree(document.body);
    obs = new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(fixTree);
        else if (m.type === 'attributes') {
          if (m.attributeName === 'style') fixStyle(m.target); else fixAttr(m.target, m.attributeName);
        }
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ATTRS.concat('style') });
  }
  function set(t, save) {
    theme = t;
    root.setAttribute('data-theme', t);
    if (save) { try { localStorage.setItem(KEY, t); } catch (e) { /* private mode */ } }
    if (document.body) fixTree(document.body);
    G.dispatchEvent(new CustomEvent('themechange', { detail: t }));
  }
  if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (!chosen()) set(current(), false); });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  T.get = () => theme;
  T.toggle = () => set(theme === 'dark' ? 'light' : 'dark', true);
  G.LabTheme = T;
})(typeof window !== 'undefined' ? window : globalThis);
