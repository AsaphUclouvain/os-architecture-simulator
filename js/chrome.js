/* chrome.js: the page shell of the OS lab (left rail on wide screens, a top bar with a menu button on narrow ones)
   and the line icons (glyphs) used in the rail, on rows and in headers. app.js fills the rail's list of simulations.
   The rail's open/closed state on phones is a class on <body>: rail-open. */
(function (G) {
  'use strict';
  const P = {
    // OS lab
    chip: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
    cpu: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M7 9h3M7 12h6"/>',
    memory: '<rect x="4" y="3" width="16" height="5" rx="1.5"/><rect x="4" y="10" width="16" height="4" rx="1.5"/><rect x="4" y="16" width="16" height="5" rx="1.5"/><path d="M8 5.5h4M8 18.5h2"/>',
    proc: '<path d="M4 6h7M4 12h11M4 18h5"/><circle cx="15" cy="6" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="13" cy="18" r="2"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v2"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>',
    // ui
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    play: '<path d="M7 5l12 7-12 7z"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'
  };
  const NS = 'http://www.w3.org/2000/svg';
  function svg(name) {
    const el = document.createElementNS(NS, 'svg');
    el.setAttribute('viewBox', '0 0 24 24');
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = P[name] || P.chip;
    return el;
  }
  function glyph(name, cc, cls) {
    const s = document.createElement('span');
    s.className = 'glyph' + (cls ? ' ' + cls : '');
    if (cc) s.style.setProperty('--cc', cc);
    s.appendChild(svg(name));
    return s;
  }

  // the other labs, linked from the foot of the rail
  const OTHERS = [
    ['Network Deep-Dive', 'https://asaphuclouvain.github.io/network-deep-dive-lab/'],
    ['System Design Flows', 'https://asaphuclouvain.github.io/system-design-flows/']
  ];
  function themeButton(cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'iconbtn ' + (cls || '');
    b.setAttribute('aria-label', 'Switch light or dark theme');
    b.dataset.help = 'Switch between the light and the dark theme';
    const moon = svg('moon'), sun = svg('sun');
    moon.classList.add('i-moon'); sun.classList.add('i-sun');
    b.append(moon, sun);
    b.addEventListener('click', () => G.LabTheme && G.LabTheme.toggle());
    return b;
  }
  function brand() {
    const a = document.createElement('a');
    a.className = 'brand';
    a.href = '#/';
    a.innerHTML = '<span class="brand-mark"></span><span class="brand-txt"><b>OS &amp; Machine Lab</b><small>gates → shell</small></span>';
    a.firstChild.appendChild(svg('chip'));
    return a;
  }
  function setRail(open) {
    document.body.classList.toggle('rail-open', open);
    const btn = document.querySelector('.mbar .menu');
    if (btn) btn.setAttribute('aria-expanded', String(open));
  }
  function shell() {
    const app = document.getElementById('app');
    const wrap = document.createElement('div');
    wrap.className = 'shell';
    const rail = document.createElement('aside');
    rail.className = 'rail';
    rail.id = 'rail';
    rail.setAttribute('aria-label', 'Simulations');
    const top = document.createElement('div');
    top.className = 'rail-top';
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'iconbtn rail-close'; close.setAttribute('aria-label', 'Close the menu');
    close.append(svg('close'));
    close.addEventListener('click', () => setRail(false));
    top.append(brand(), themeButton('rail-theme'), close);
    const nav = document.createElement('nav');
    nav.className = 'rail-nav';
    nav.id = 'rail-nav';
    const foot = document.createElement('div');
    foot.className = 'rail-foot';
    foot.innerHTML = '<span>Other labs</span>' + OTHERS.map(([n, u]) => `<a href="${u}" data-help="Open the ${n} site">${n}</a>`).join('');
    foot.querySelectorAll('a').forEach(a => a.append(svg('ext')));
    rail.append(top, nav, foot);

    const bar = document.createElement('header');
    bar.className = 'mbar';
    const menu = document.createElement('button');
    menu.type = 'button'; menu.className = 'iconbtn menu'; menu.setAttribute('aria-label', 'Open the list of simulations');
    menu.setAttribute('aria-controls', 'rail'); menu.setAttribute('aria-expanded', 'false');
    menu.append(svg('menu'));
    menu.addEventListener('click', () => setRail(true));
    bar.append(menu, brand(), themeButton());

    const scrim = document.createElement('div');
    scrim.className = 'scrim';
    scrim.addEventListener('click', () => setRail(false));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setRail(false); });
    // picking a simulation in the rail closes it on phones
    nav.addEventListener('click', e => { if (e.target.closest('a')) setRail(false); });

    app.parentNode.insertBefore(wrap, app);
    wrap.append(rail, bar, app, scrim);
  }
  if (document.getElementById('app')) shell(); else document.addEventListener('DOMContentLoaded', shell);
  G.LAB = { svg, glyph };
})(window);
