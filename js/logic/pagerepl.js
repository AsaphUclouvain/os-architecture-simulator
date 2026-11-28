/* logic/pagerepl.js — page replacement (FIFO, LRU, OPT, Clock), with no drawing code.
   OS.logic.pageReplace(alg, refs, nFrames) returns one state per reference. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};

  LG.REPL_ALGOS = ['FIFO', 'LRU', 'OPT', 'Clock'];

  function victimIndex(alg, fr, meta, refs, t, clock) {
    if (alg === 'FIFO' || alg === 'LRU') {
      // FIFO: meta = time loaded ; LRU: meta = time of last use. Evict the smallest.
      return fr.reduce((a, q, i) => meta[q] < meta[fr[a]] ? i : a, 0);
    }
    if (alg === 'OPT') {
      const next = q => { const k = refs.indexOf(q, t + 1); return k < 0 ? Infinity : k; };
      return fr.reduce((a, q, i) => next(q) > next(fr[a]) ? i : a, 0);
    }
    // Clock: clear reference bits under the hand until a page with bit 0 is found
    while (meta[fr[clock.hand]]) {
      meta[fr[clock.hand]] = 0;
      clock.hand = (clock.hand + 1) % fr.length;
    }
    const vi = clock.hand;
    clock.hand = (clock.hand + 1) % fr.length;
    return vi;
  }

  LG.pageReplace = function (alg, refs, n) {
    const fr = [], meta = {}, clock = { hand: 0 }, out = [];
    refs.forEach((p, t) => {
      const hit = fr.includes(p);
      let victim = null;
      if (hit) {
        if (alg === 'LRU') meta[p] = t;
        if (alg === 'Clock') meta[p] = 1;
      } else {
        if (fr.length < n) fr.push(p);
        else {
          const vi = victimIndex(alg, fr, meta, refs, t, clock);
          victim = fr[vi];
          delete meta[victim];
          fr[vi] = p;
        }
        meta[p] = alg === 'Clock' ? 1 : t;
      }
      out.push({ fr: fr.slice(), hit, victim, bits: alg === 'Clock' ? fr.map(q => meta[q]) : null, hand: clock.hand });
    });
    return out;
  };
  LG.countFaults = states => states.filter(s => !s.hit).length;
})(typeof window !== 'undefined' ? window : globalThis);
