/* app.js — dashboard + hash routing */
(function () {
  'use strict';
  const { h, clear } = OS;
  const CATS = OS.CATS;
  let current = null;
  const app = document.getElementById('app');

  function board() {
    clear(app);
    const q = h('input', { class: 'search', placeholder: 'Search simulations… (e.g. malloc, flip-flop, pipe)', oninput: () => filter(q.value) });
    app.append(h('header', { class: 'hero' },
      h('h1', null, 'OS & Machine Simulator Lab'),
      h('p', null, OS.sims.length + ' interactive simulations — from a single logic gate to a Linux shell pipeline. Click a card to open it. Every button explains itself when you hover it.'), q));
    const cards = [];
    CATS.forEach(([id, name, sub]) => {
      const list = OS.sims.filter(s => s.cat === id && !s.after);
      // a sim registered with after: '<id>' is shown right after that sim (after: '^' puts it first in its category)
      OS.sims.filter(s => s.cat === id && s.after).forEach(s => {
        const k = s.after === '^' ? -1 : list.findIndex(x => x.id === s.after);
        list.splice(s.after === '^' ? 0 : k < 0 ? list.length : k + 1, 0, s);
      });
      if (!list.length) return;
      const grid = h('div', { class: 'grid' });
      list.forEach(s => {
        const c = h('a', { class: 'card' + (s.featured ? ' featured' : ''), href: '#/' + s.id },
          h('div', { class: 'icon' }, s.icon || '◆'), h('div', null, h('h3', null, s.title), h('p', null, s.desc)));
        c.dataset.k = (s.title + ' ' + s.desc + ' ' + (s.tags || '')).toLowerCase();
        cards.push(c); grid.appendChild(c);
      });
      app.append(h('section', { class: 'cat' }, h('h2', null, name, h('small', null, ' — ' + sub)), grid));
    });
    function filter(t) { t = t.toLowerCase(); cards.forEach(c => c.style.display = c.dataset.k.includes(t) ? '' : 'none'); }
  }

  function open(id) {
    const sim = OS.sims.find(s => s.id === id);
    if (!sim) return board();
    clear(app);
    const host = h('div', { class: 'simhost' });
    app.append(h('div', { class: 'simhead' },
      h('a', { class: 'back', href: '#/', title: 'Back to the board of simulations', 'data-help': 'Back to the board' }, '← Board'),
      h('span', { class: 'icon' }, sim.icon || ''), h('h2', null, sim.title), h('p', null, sim.desc)), host);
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
