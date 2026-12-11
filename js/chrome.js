/* chrome.js: the top bar shared by the three labs, and the line icons (glyphs) used on cards and headers.
   The site is read from <html data-site="os"|"net">. */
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
    // network lab
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    route: '<circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 18h7a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h7"/>',
    window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M6.5 6.5h.01M9 6.5h.01"/>',
    key: '<circle cx="8" cy="14" r="4"/><path d="M11 11l8-8M16 6l2 2M14 8l2 2"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    arrows: '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
    network: '<circle cx="12" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="M11 7l-5 10M13 7l5 10M7 19h10"/>',
    frame: '<path d="M7 5H4v14h3M17 5h3v14h-3"/><path d="M8 12h8M8 9h5M8 15h6"/>',
    wave: '<path d="M2 12c2-5 4-5 6 0s4 5 6 0 4-5 6 0 2 3 2 3"/>',
    // ui
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    play: '<path d="M7 5l12 7-12 7z"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7"/>'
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

  const SITES = {
    os: { name: 'OS & Machine Lab', href: 'https://asaphuclouvain.github.io/os-architecture-simulator/' },
    net: { name: 'Network Deep-Dive', href: 'https://asaphuclouvain.github.io/network-deep-dive-lab/' },
    sdf: { name: 'System Design Flows', href: 'https://asaphuclouvain.github.io/system-design-flows/' }
  };
  function topbar() {
    const site = document.documentElement.getAttribute('data-site') || 'os';
    const bar = document.createElement('header');
    bar.className = 'lab-top';
    const others = Object.keys(SITES).filter(k => k !== site)
      .map(k => `<a class="ext" href="${SITES[k].href}" data-help="Open the ${SITES[k].name} site">${SITES[k].name}</a>`).join('');
    bar.innerHTML = `<div class="lab-top-in">
      <a class="lab-brand" href="#/"><span class="lab-logo"><i></i><i></i><i></i><i></i></span><span>${SITES[site].name}</span></a>
      <nav class="lab-nav" aria-label="Site">
        <a class="on" href="#/">Simulations</a>${others ? '<span class="sep"></span>' + others : ''}
        <button class="lab-iconbtn" type="button" aria-label="Switch light or dark theme" data-help="Switch between the light and the dark theme">
          <svg class="lab-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>
          <svg class="lab-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
        </button>
      </nav></div>`;
    bar.querySelector('.lab-iconbtn').addEventListener('click', () => G.LabTheme && G.LabTheme.toggle());
    document.body.insertBefore(bar, document.body.firstChild);
  }
  if (document.body) topbar(); else document.addEventListener('DOMContentLoaded', topbar);
  G.LAB = { svg, glyph, SITES };
})(window);
