/* logic/spinlock.js — spinlocks on a bus-based multicore with MSI caches, with no drawing code.
   OS.logic.spinlockRun(opts) runs a cycle-by-cycle model and returns { frames, stats }.

   The model (LINFO1252 lecture 8, slides 38–55; OSTEP ch. 28 "Locks"):
   - n threads, one per core, each wants the lock `rounds` times. The lock word lives in one cache line.
   - Each cache holds that line in state M, S or I (MSI, slide 47). One bus, one transaction per cycle,
     granted round-robin among the cores that need it (slide 46: one controller uses the bus at a time).
   - xchg needs the line in M. If the core already has it in M it is a local hit; otherwise it takes the bus
     (read-exclusive, the other copies become I). The bus is locked for that cycle (slide 50).
   - A plain read hits in M or S; from I it takes the bus (BusRd) and every M copy drops to S.
   - Inside the critical section the holder makes `cs` accesses to shared data. Each one misses and needs
     the bus (a simplification: the data is written by every thread, so it is never cached for long).
   - unlock writes 0 to the lock: local if the line is M, otherwise a bus transaction that invalidates the rest.
   - Within one cycle the bus transaction happens first; local hits of the other cores then see its effect
     (a core whose copy was just invalidated stalls and asks for the bus next cycle).
   Algorithms: 'tas'   while (xchg(&lock,1)) {}
               'ttas'  while (xchg(&lock,1)) { while (lock) {} }                               (slide 52)
               'backoff' like ttas, but after a failed xchg wait a random time in [0, v], v doubles up to vmax (slide 55)
   bystander: one more core that is not using the lock and wants the bus on every cycle (slide 44: other
   processes on the machine slow down too). */
(function (G) {
  'use strict';
  const OS = G.OS = G.OS || {};
  const LG = OS.logic = OS.logic || {};

  LG.SPIN_ALGOS = ['tas', 'ttas', 'backoff'];

  LG.spinlockRun = function (opts) {
    const o = Object.assign({ alg: 'tas', n: 4, cs: 3, rounds: 1, bystander: false, vinit: 2, vmax: 16, seed: 7, maxCycles: 2000 }, opts || {});
    const n = o.n, cores = n + (o.bystander ? 1 : 0);
    let seed = o.seed >>> 0 || 1;
    const rand = k => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 16) % (k + 1); }; // 0..k
    const line = Array(n).fill('I');            // state of the lock line in each lock-using core
    let lock = 0, holder = -1, last = -1;
    const th = Array.from({ length: n }, () => ({ st: 'try', left: o.rounds, rem: 0, wait: 0, v: o.vinit, csStart: 0, csCycles: [] }));
    const stats = { cycles: 0, bus: { xchg_ok: 0, xchg_fail: 0, read: 0, data: 0, unlock: 0, other: 0 }, localFail: 0, localRead: 0, bystander: 0, csCycles: [] };
    const frames = [];
    const snap = (cycle, grant, kind, events) => ({
      cycle, grant, kind, lock, holder, line: line.slice(), events,
      st: th.map(t => t.st), bus: Object.assign({}, stats.bus), bystander: stats.bystander,
      msg: events.join(' ')
    });
    frames.push(snap(0, -1, '', ['All lines start Invalid, the lock is 0 (free). Every core wants the lock.']));
    const needsBus = i => {
      if (i === n) return 'other';
      const t = th[i];
      if (t.st === 'try') return line[i] === 'M' ? null : 'xchg';
      if (t.st === 'spin') return line[i] === 'I' ? 'read' : null;
      if (t.st === 'cs') return 'data';
      if (t.st === 'unlock') return line[i] === 'M' ? null : 'unlock';
      return null;
    };
    const takeM = i => { for (let j = 0; j < n; j++) line[j] = j === i ? 'M' : 'I'; };
    const takeS = i => { for (let j = 0; j < n; j++) if (line[j] === 'M') line[j] = 'S'; line[i] = 'S'; };
    const failed = (i, ev) => {
      const t = th[i];
      if (o.alg === 'ttas') t.st = 'spin';
      else if (o.alg === 'backoff') { t.wait = rand(t.v); t.v = Math.min(o.vmax, t.v * 2); t.st = t.wait > 0 ? 'backoff' : 'spin'; if (t.wait) ev.push(`Core ${i} backs off for ${t.wait} cycle${t.wait > 1 ? 's' : ''}.`); }
    };
    // xchg by core i (line already M); returns true when the lock was taken
    const doXchg = (i, ev, viaBus) => {
      const old = lock; lock = 1;
      if (old === 0) {
        holder = i; const t = th[i]; t.st = 'cs'; t.rem = o.cs; t.csStart = stats.cycles; t.v = o.vinit;
        ev.push(`Core ${i}: xchg${viaBus ? ' over the bus' : ''} read 0, so it holds the lock and enters its critical section.`);
        if (viaBus) stats.bus.xchg_ok++;
        return true;
      }
      if (viaBus) { stats.bus.xchg_fail++; ev.push(`Core ${i}: xchg over the bus read 1 (lock busy). The line moved to core ${i} in M and every other copy is now I.`); }
      else stats.localFail++;
      failed(i, ev);
      return false;
    };
    const finishCs = (i, ev) => {
      const t = th[i];
      t.st = 'unlock';
      ev.push(`Core ${i} has made its ${o.cs} data access${o.cs > 1 ? 'es' : ''}; it leaves the critical section next cycle.`);
    };
    const doUnlock = (i, ev, viaBus) => {
      const t = th[i]; lock = 0; holder = -1; if (viaBus) stats.bus.unlock++;
      const took = stats.cycles - t.csStart + 1; t.csCycles.push(took); stats.csCycles.push(took);
      t.left--; t.st = t.left > 0 ? 'try' : 'done';
      ev.push(`Core ${i} writes lock = 0${viaBus ? ' over the bus (it had lost the line, so the other copies are invalidated)' : ' in its own cache (line in M)'}. Its critical section lasted ${took} cycles for ${o.cs} access${o.cs > 1 ? 'es' : ''}.`);
    };
    while (th.some(t => t.st !== 'done') && stats.cycles < o.maxCycles) {
      stats.cycles++;
      const ev = [];
      // backoff timers tick first (a core that finishes waiting tests the lock next cycle)
      th.forEach(t => { if (t.st === 'backoff') { t.wait--; if (t.wait <= 0) t.st = 'spin'; } });
      // who wants the bus at the start of the cycle
      const want = [];
      for (let i = 0; i < cores; i++) if (needsBus(i)) want.push(i);
      let grant = -1, kind = '';
      if (want.length) {
        for (let k = 1; k <= cores; k++) { const c = (last + k) % cores; if (want.includes(c)) { grant = c; break; } }
        last = grant; kind = needsBus(grant);
        if (kind === 'other') { stats.bus.other++; stats.bystander++; ev.push('The bystander core uses the bus for its own work.'); }
        else if (kind === 'xchg') { takeM(grant); doXchg(grant, ev, true); }
        else if (kind === 'read') {
          takeS(grant); stats.bus.read++;
          ev.push(`Core ${grant} misses on the lock and reads it over the bus (BusRd): its copy is now S. It sees ${lock}.`);
          if (lock === 0) { th[grant].st = 'try'; ev.push(`It saw 0, so it will try xchg next.`); }
        } else if (kind === 'data') {
          stats.bus.data++; const t = th[grant]; t.rem--;
          ev.push(`Core ${grant} (holder) gets the bus for a data access in its critical section (${o.cs - t.rem}/${o.cs}).`);
          if (t.rem === 0) finishCs(grant, ev);
        } else if (kind === 'unlock') { takeM(grant); doUnlock(grant, ev, true); }
      }
      // local work of the cores that did not need the bus, in the state left by the bus transaction
      let stalls = 0, spinHits = 0, xFails = 0;
      for (let i = 0; i < n; i++) {
        if (i === grant) continue;
        const t = th[i];
        if (want.includes(i)) { stalls++; continue; }
        if (t.st === 'try' && line[i] === 'M') { if (!doXchg(i, ev, false)) xFails++; }
        else if (t.st === 'try') stalls++; // lost its copy during this cycle
        else if (t.st === 'spin' && line[i] !== 'I') { stats.localRead++; spinHits++; if (lock === 0) t.st = 'try'; }
        else if (t.st === 'spin') stalls++;
        else if (t.st === 'unlock' && line[i] === 'M') doUnlock(i, ev, false);
        else if (t.st === 'unlock') stalls++;
      }
      if (spinHits) ev.push(`${spinHits} core${spinHits > 1 ? 's' : ''} spin${spinHits > 1 ? '' : 's'} on a cached copy (no bus traffic).`);
      if (xFails) ev.push(`${xFails} core${xFails > 1 ? 's' : ''} retr${xFails > 1 ? 'y' : 'ies'} xchg on a line already in M (local, fails).`);
      if (stalls) ev.push(`${stalls} core${stalls > 1 ? 's' : ''} wait${stalls > 1 ? '' : 's'} for the bus.`);
      if (!want.length && !ev.length) ev.push('No core needs the bus this cycle.');
      frames.push(snap(stats.cycles, grant, kind, ev));
    }
    stats.busTotal = Object.values(stats.bus).reduce((a, b) => a + b, 0);
    stats.lockBus = stats.busTotal - stats.bus.other - stats.bus.data;
    stats.avgCs = stats.csCycles.length ? Math.round(stats.csCycles.reduce((a, b) => a + b, 0) / stats.csCycles.length * 10) / 10 : 0;
    return { frames, stats };
  };
})(typeof window !== 'undefined' ? window : globalThis);
