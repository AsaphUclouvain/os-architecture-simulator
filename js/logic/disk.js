/* logic/disk.js — disk arm scheduling (FCFS, SSTF, SCAN, C-SCAN), with no drawing code.
   OS.logic.diskSchedule(alg, requests, head, dir, maxCyl) returns the service order, the head path and the
   seek distances. dir is 'up' (towards maxCyl) or 'down' (towards 0) and is used by SCAN and C-SCAN. */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};

  LG.DISK_ALGOS = ['FCFS', 'SSTF', 'SCAN', 'CSCAN'];

  LG.diskSchedule = function (alg, reqs, head, dir, maxCyl) {
    dir = dir === 'down' ? 'down' : 'up';
    // path: list of points the head visits, each {cyl, serve, kind}; kind: 'req' | 'edge' | 'jump'
    const path = [{ cyl: head, kind: 'start' }];
    const order = [];
    if (alg === 'FCFS') {
      reqs.forEach(r => { order.push(r); path.push({ cyl: r, kind: 'req' }); });
    } else if (alg === 'SSTF') {
      const left = reqs.slice();
      let pos = head;
      while (left.length) {
        // closest first; on a tie take the lower cylinder (a fixed, documented rule)
        let bi = 0;
        left.forEach((r, i) => {
          const d = Math.abs(r - pos), bd = Math.abs(left[bi] - pos);
          if (d < bd || (d === bd && r < left[bi])) bi = i;
        });
        pos = left.splice(bi, 1)[0];
        order.push(pos); path.push({ cyl: pos, kind: 'req' });
      }
    } else {
      const lower = reqs.filter(r => r < head).sort((a, b) => b - a); // going down: nearest first
      const upper = reqs.filter(r => r >= head).sort((a, b) => a - b);
      const same = dir === 'up' ? upper : lower;
      const other = dir === 'up' ? lower : upper;
      same.forEach(r => { order.push(r); path.push({ cyl: r, kind: 'req' }); });
      if (other.length) {
        const edge = dir === 'up' ? maxCyl : 0;
        if (path[path.length - 1].cyl !== edge) path.push({ cyl: edge, kind: 'edge' });
        if (alg === 'SCAN') {
          other.forEach(r => { order.push(r); path.push({ cyl: r, kind: 'req' }); });
        } else { // C-SCAN: jump to the other end, keep moving in the same direction
          const far = dir === 'up' ? 0 : maxCyl;
          path.push({ cyl: far, kind: 'jump' });
          const rest = other.slice().sort((a, b) => dir === 'up' ? a - b : b - a);
          rest.forEach(r => { order.push(r); path.push({ cyl: r, kind: 'req' }); });
        }
      }
    }
    let total = 0, seekNoReturn = 0;
    const moves = [];
    for (let i = 1; i < path.length; i++) {
      const d = Math.abs(path[i].cyl - path[i - 1].cyl);
      total += d;
      if (path[i].kind !== 'jump') seekNoReturn += d;
      moves.push(d);
    }
    return { order, path, moves, total, seekNoReturn };
  };

  LG.parseCyls = function (text, maxCyl) {
    const vals = text.split(/[\s,]+/).filter(Boolean).map(Number);
    const bad = vals.filter(v => !Number.isInteger(v) || v < 0 || v > maxCyl);
    return { vals: vals.filter(v => Number.isInteger(v) && v >= 0 && v <= maxCyl), bad };
  };
})(typeof window !== 'undefined' ? window : globalThis);
