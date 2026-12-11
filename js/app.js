/* app.js — dashboard + hash routing */
(function () {
  'use strict';
  const { h, clear } = OS;
  const CATS = OS.CATS;
  let current = null;
  const app = document.getElementById('app');

  // category -> line icon and colour (css/site.css palette)
  const LOOK = {
    circuits: ['chip', 'var(--k-violet)'], machine: ['cpu', 'var(--k-blue)'], memory: ['memory', 'var(--k-amber)'],
    proc: ['proc', 'var(--k-orange)'], sync: ['lock', 'var(--k-red)'], linux: ['terminal', 'var(--k-teal)']
  };
  const look = cat => LOOK[cat] || ['chip', 'var(--acc)'];
  function ordered(id) {
    const list = OS.sims.filter(s => s.cat === id && !s.after);
    // a sim registered with after: '<id>' is shown right after that sim (after: '^' puts it first in its category)
    OS.sims.filter(s => s.cat === id && s.after).forEach(s => {
      const k = s.after === '^' ? -1 : list.findIndex(x => x.id === s.after);
      list.splice(s.after === '^' ? 0 : k < 0 ? list.length : k + 1, 0, s);
    });
    return list;
  }
  const svgIcon = name => LAB.svg(name);

  // ---------- the rail: every simulation, grouped by topic (desktop: always visible; phone: a drawer) ----------
  const railLinks = new Map(); // sim id -> <a>
  function rail(cats) {
    const nav = document.getElementById('rail-nav');
    if (!nav) return;
    clear(nav);
    const home = h('a', { class: 'rail-home', href: '#/' }); home.append(svgIcon('chip'), 'Overview');
    nav.append(home);
    cats.forEach(([id, name], i) => {
      const cc = look(id)[1];
      const list = h('ul');
      ordered(id).forEach(s => {
        const a = h('a', { href: '#/' + s.id }, s.title);
        railLinks.set(s.id, a);
        list.append(h('li', null, a));
      });
      const head = h('summary', { style: { '--cc': cc } }, h('span', { class: 'rail-hex' }, hex(i + 1)), name);
      nav.append(h('details', { class: 'rail-group', 'data-cat': id, open: true }, head, list));
    });
  }
  function markRail(id) {
    const nav = document.getElementById('rail-nav');
    if (!nav) return;
    nav.querySelectorAll('a.on').forEach(a => { a.classList.remove('on'); a.removeAttribute('aria-current'); });
    const a = id ? railLinks.get(id) : nav.querySelector('.rail-home');
    if (!a) return;
    a.classList.add('on');
    a.setAttribute('aria-current', 'page');
    const g = a.closest('details'); if (g) g.open = true;
    // keep the current sim visible inside the rail's own scroll, without scrolling the page
    const r = a.getBoundingClientRect(), n = nav.getBoundingClientRect();
    if (r.top < n.top || r.bottom > n.bottom) nav.scrollTop += r.top - n.top - n.height / 3;
  }
  const hex = n => '0x' + n.toString(16).toUpperCase().padStart(2, '0');
  const jump = id => e => { e.preventDefault(); const el = document.getElementById('sec-' + id); if (el) el.scrollIntoView({ behavior: 'smooth' }); };

  // the hero picture: a chip whose six cores are the six topics (each core jumps to its topic)
  function chip(cats) {
    const die = h('div', { class: 'die' });
    cats.forEach(([id, name], i) => {
      const [ic, cc] = look(id);
      const n = OS.sims.filter(s => s.cat === id).length;
      const core = h('a', { class: 'core', href: '#sec-' + id, style: { '--cc': cc }, 'data-help': 'Jump to ' + name, onclick: jump(id) },
        h('span', { class: 'core-top' }, h('span', { class: 'core-hex' }, hex(i + 1)), LAB.glyph(ic, null, 'sm')),
        h('b', null, name), h('small', null, n + (n > 1 ? ' sims' : ' sim')));
      die.append(core);
    });
    return h('div', { class: 'package', 'aria-label': 'Topics' }, h('div', { class: 'pins' }), die,
      h('span', { class: 'pkg-label' }, 'LINFO1252 · rev ' + OS.sims.length));
  }

  function board() {
    clear(app);
    markRail(null);
    document.title = 'OS & Machine Simulator Lab';
    const q = h('input', { class: 'search', type: 'search', placeholder: 'Search simulations (malloc, flip-flop, pipe…)', 'aria-label': 'Search simulations', oninput: () => filter(q.value) });
    const cats = CATS.filter(([id]) => OS.sims.some(s => s.cat === id));
    const first = ordered(cats[0][0])[0];
    const start = h('a', { class: 'cta', href: '#/' + first.id }); start.append('Start at ' + first.title.split(/[,:]/)[0].toLowerCase()); start.append(svgIcon('arrow'));
    const feat = OS.sims.find(s => s.featured);
    const tour = h('a', { class: 'cta ghost', href: '#/' + feat.id }); tour.append(svgIcon('play'), 'Tour the whole computer');
    app.append(h('header', { class: 'hero' },
      h('div', { class: 'hero-txt' },
        h('p', { class: 'kicker' }, h('span', null, '$'), ' ./lab --from gates --to shell'),
        h('h1', null, 'See how a computer ', h('mark', null, 'actually'), ' runs your code.'),
        h('p', { class: 'lede' }, OS.sims.length + ' step-through simulations, from one logic gate to a Linux shell pipeline: the CPU, memory, processes, locks and the kernel. Every control explains itself when you hover it, and every simulation names the chapter it comes from.'),
        h('div', { class: 'ctas' }, start, tour),
        h('dl', { class: 'specs' },
          h('div', null, h('dt', null, 'Simulations'), h('dd', null, String(OS.sims.length))),
          h('div', null, h('dt', null, 'Topics'), h('dd', null, String(cats.length))),
          h('div', null, h('dt', null, 'Featured'), h('dd', null, String(OS.sims.filter(s => s.featured).length))))),
      chip(cats)));
    const sb = h('label', { class: 'searchbox' }); sb.append(svgIcon('search'), q, h('kbd', null, '/'));
    app.append(h('div', { class: 'tools' }, sb));
    const rows = [];
    cats.forEach(([id, name, sub], ci) => {
      const list = ordered(id);
      const [ic, cc] = look(id);
      const table = h('div', { class: 'rows', role: 'list' });
      list.forEach((s, i) => {
        const r = h('a', { class: 'row-sim' + (s.featured ? ' featured' : ''), href: '#/' + s.id, role: 'listitem', style: { '--cc': cc } },
          h('span', { class: 'addr' }, hex(ci + 1) + '.' + String(i + 1).padStart(2, '0')),
          h('span', { class: 'rs-txt' }, h('b', null, s.title, s.featured ? h('span', { class: 'badge' }, 'Featured') : null), h('span', null, s.desc)),
          svgIcon('arrow'));
        r.dataset.k = (s.title + ' ' + s.desc + ' ' + (s.tags || '')).toLowerCase();
        rows.push(r); table.appendChild(r);
      });
      app.append(h('section', { class: 'cat', id: 'sec-' + id, style: { '--cc': cc } },
        h('div', { class: 'cat-head' }, LAB.glyph(ic, cc),
          h('div', { class: 'cat-ttl' }, h('span', { class: 'cat-hex' }, hex(ci + 1)), h('h2', null, name), h('p', null, sub)),
          h('span', { class: 'cat-count' }, String(list.length).padStart(2, '0'))), table));
    });
    const none = h('p', { class: 'noresults' }, 'No simulation matches that search.');
    app.append(none, h('footer', { class: 'foot' }, 'Each simulation follows the course slides (LINFO1252) and the textbooks it names under “Read more”. Models are hand-checked by known-answer tests.'));
    function filter(t) {
      t = t.toLowerCase().trim();
      rows.forEach(c => c.style.display = c.dataset.k.includes(t) ? '' : 'none');
      let any = false;
      document.querySelectorAll('section.cat').forEach(sec => { const v = [...sec.querySelectorAll('.row-sim')].some(c => c.style.display !== 'none'); sec.style.display = v ? '' : 'none'; any = any || v; });
      none.style.display = any ? 'none' : 'block';
    }
  }
  // "/" focuses the search on the overview
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || /input|textarea|select/i.test(document.activeElement.tagName)) return;
    const q = app.querySelector('.search');
    if (q) { e.preventDefault(); q.focus(); }
  });

  function open(id) {
    const sim = OS.sims.find(s => s.id === id);
    if (!sim) return board();
    clear(app);
    markRail(id);
    const host = h('div', { class: 'simhost' });
    document.title = sim.title + ' · OS & Machine Simulator Lab';
    const ci = CATS.findIndex(c => c[0] === sim.cat);
    const cat = CATS[ci];
    const [ic, cc] = look(sim.cat);
    const back = h('a', { class: 'back', href: '#/', 'data-help': 'Back to the overview' }); back.append(svgIcon('back'), 'Overview');
    app.append(h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, back,
      h('a', { href: '#sec-' + sim.cat, onclick: e => { e.preventDefault(); location.hash = '#/'; setTimeout(() => { const el = document.getElementById('sec-' + sim.cat); if (el) el.scrollIntoView(); }, 30); } },
        h('span', { class: 'cat-hex' }, hex(ci + 1)), cat ? cat[1] : sim.cat)),
      h('header', { class: 'simhead', style: { '--cc': cc } }, LAB.glyph(ic, cc),
        h('div', { class: 'ttl' }, h('h2', null, sim.title), h('p', null, sim.desc))), host);
    if (sim.broken) {
      host.append(h('pre', { class: 'err' }, 'This simulation breaks the sim contract (CONTRIBUTING.md): missing or invalid ' +
        sim.broken.join(', ') + '.'));
      return;
    }
    try { current = sim.mount(host) || null; }
    catch (e) { host.append(h('pre', { class: 'err' }, 'Error: ' + e.message + '\n' + e.stack)); console.error(e); }
    // Sims with their own layout (not OS.layout) still get the theory and the reading reference, at the bottom.
    if (!host.querySelector('.source')) {
      const th = h('div', { class: 'theory' }); th.innerHTML = sim.theory;
      host.append(h('details', { class: 'simfoot' }, h('summary', null, 'How it works'), th),
        h('p', { class: 'source' }, h('b', null, 'Read more: '), sim.source));
    }
    app.append(pager(sim));
    window.scrollTo(0, 0);
  }
  // previous / next simulation, in the order of the overview
  function pager(sim) {
    const all = CATS.flatMap(([id]) => ordered(id));
    const i = all.indexOf(sim);
    const link = (s, dir) => {
      if (!s) return h('span');
      const a = h('a', { class: 'pg ' + dir, href: '#/' + s.id }, h('small', null, dir === 'prev' ? 'Previous' : 'Next'), h('b', null, s.title));
      return a;
    };
    return h('nav', { class: 'pager', 'aria-label': 'Previous and next simulation' }, link(all[i - 1], 'prev'), link(all[i + 1], 'next'));
  }

  function route() {
    if (current && current.destroy) current.destroy();
    current = null;
    const m = location.hash.match(/^#\/(.+)$/);
    m ? open(m[1]) : board();
  }
  rail(CATS.filter(([id]) => OS.sims.some(s => s.cat === id)));
  window.addEventListener('hashchange', route);
  route();
})();
