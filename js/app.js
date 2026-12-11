/* app.js — dashboard + hash routing */
(function () {
  'use strict';
  const { h, clear } = OS;
  const CATS = OS.CATS;
  let current = null;
  const app = document.getElementById('app');

  // category -> line icon and colour (css/modern.css palette)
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

  function board() {
    clear(app);
    document.title = 'OS & Machine Simulator Lab';
    const q = h('input', { class: 'search', type: 'search', placeholder: 'Search simulations… (e.g. malloc, flip-flop, pipe)', 'aria-label': 'Search simulations', oninput: () => filter(q.value) });
    const cats = CATS.filter(([id]) => OS.sims.some(s => s.cat === id));
    app.append(h('header', { class: 'hero' },
      h('div', { class: 'eyebrow' }, 'Interactive lab · from gates to the shell'),
      h('h1', null, 'See how a computer ', h('em', null, 'actually'), ' runs your code.'),
      h('p', null, 'Step through ' + OS.sims.length + ' simulations, from one logic gate to a Linux shell pipeline: the CPU, memory, processes, locks and the kernel. Every button explains itself when you hover it, and every simulation names the course chapter it comes from.'),
      h('div', { class: 'stats' },
        h('div', null, h('b', null, String(OS.sims.length)), h('span', null, 'Simulations')),
        h('div', null, h('b', null, String(cats.length)), h('span', null, 'Topics')),
        h('div', null, h('b', null, 'Light & dark'), h('span', null, 'Theme, top right')))));
    const sb = h('label', { class: 'searchbox' }); sb.append(svgIcon('search'), q);
    app.append(h('div', { class: 'tools' }, sb,
      h('nav', { class: 'jump', 'aria-label': 'Topics' }, cats.map(([id, name]) => h('a', { href: '#sec-' + id, style: { '--cc': look(id)[1] },
        onclick: e => { e.preventDefault(); document.getElementById('sec-' + id).scrollIntoView({ behavior: 'smooth' }); } }, h('i'), name)))));
    const cards = [];
    let num = 0;
    cats.forEach(([id, name, sub]) => {
      const list = ordered(id);
      const [ic, cc] = look(id);
      const grid = h('div', { class: 'grid' });
      list.forEach(s => {
        num++;
        const go = h('span', { class: 'go' }, 'Open'); go.append(svgIcon('arrow'));
        const c = h('a', { class: 'card' + (s.featured ? ' featured' : ''), href: '#/' + s.id, style: { '--cc': cc } },
          h('div', { class: 'thumb' }, LAB.glyph(ic), s.featured ? h('span', { class: 'badge' }, 'Featured') : null, h('span', { class: 'num' }, String(num).padStart(2, '0'))),
          h('div', { class: 'card-b' }, h('h3', null, s.title), h('p', null, s.desc), go));
        c.dataset.k = (s.title + ' ' + s.desc + ' ' + (s.tags || '')).toLowerCase();
        cards.push(c); grid.appendChild(c);
      });
      app.append(h('section', { class: 'cat', id: 'sec-' + id },
        h('div', { class: 'cat-head' }, LAB.glyph(ic, cc), h('div', null, h('h2', null, name), h('span', { class: 'cat-sub' }, sub)),
          h('span', { class: 'cat-count' }, list.length + (list.length > 1 ? ' simulations' : ' simulation'))), grid));
    });
    const none = h('p', { class: 'noresults' }, 'No simulation matches that search.');
    app.append(none, h('footer', { class: 'foot' }, 'Each simulation follows the course slides (LINFO1252) and the textbooks it names under “Read more”. Models are hand-checked by known-answer tests.'));
    function filter(t) {
      t = t.toLowerCase();
      cards.forEach(c => c.style.display = c.dataset.k.includes(t) ? '' : 'none');
      let any = false;
      document.querySelectorAll('section.cat').forEach(sec => { const v = [...sec.querySelectorAll('.card')].some(c => c.style.display !== 'none'); sec.style.display = v ? '' : 'none'; any = any || v; });
      none.style.display = any ? 'none' : 'block';
    }
  }

  function open(id) {
    const sim = OS.sims.find(s => s.id === id);
    if (!sim) return board();
    clear(app);
    const host = h('div', { class: 'simhost' });
    document.title = sim.title + ' · OS & Machine Simulator Lab';
    const cat = CATS.find(c => c[0] === sim.cat);
    const [ic, cc] = look(sim.cat);
    const back = h('a', { class: 'back', href: '#/', title: 'Back to the board of simulations', 'data-help': 'Back to the board' }); back.append(svgIcon('back'), 'All simulations');
    app.append(h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '#/' }, 'Simulations'), h('span', null, '/'),
      h('a', { href: '#/', onclick: e => { e.preventDefault(); location.hash = '#/'; setTimeout(() => { const el = document.getElementById('sec-' + sim.cat); if (el) el.scrollIntoView(); }, 30); } }, cat ? cat[1] : sim.cat)),
      h('div', { class: 'simhead' }, LAB.glyph(ic, cc),
        h('div', { class: 'ttl' }, h('h2', null, sim.title), h('p', null, sim.desc)), back), host);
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
    window.scrollTo(0, 0);
  }

  function route() {
    if (current && current.destroy) current.destroy();
    current = null;
    const m = location.hash.match(/^#\/(.+)$/);
    m ? open(m[1]) : board();
  }
  window.addEventListener('hashchange', route);
  route();
})();
