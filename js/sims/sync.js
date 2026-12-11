/* sync.js — threads & synchronisation: race condition, mutex, semaphores, producer/consumer,
   readers/writers, dining philosophers. A small interleaving engine where YOU can be the scheduler. */
(function () {
  'use strict';
  const { h, clear } = OS;

  /* Engine: each thread = array of steps {t:'code text', run(S, me) -> true | 'block' }.
     A step returning 'block' leaves the PC unchanged (the thread is blocked on that line). */
  function Engine(spec) {
    const st = { S: spec.init(), th: spec.threads.map((t, i) => ({ id: i, name: t.name, pc: 0, loop: 0, done: false, blocked: false, local: {} })), log: [], hist: [] };
    function canRun(i) { const t = st.th[i]; return !t.done; }
    function step(i) {
      const t = st.th[i], prog = spec.threads[i].code; if (t.done) return null;
      st.hist.push(JSON.stringify({ S: st.S, th: st.th, log: st.log }));
      const line = prog[t.pc]; const r = line.run(st.S, t, st);
      if (r === 'block') { t.blocked = true; st.log.push({ i, txt: line.t, blk: true, why: line.why ? line.why(st.S, t) : '' }); return { blk: true, line }; }
      t.blocked = false;
      st.log.push({ i, txt: line.t, note: typeof r === 'string' ? r : '' });
      if (typeof r === 'number') t.pc = r; else t.pc++;
      if (t.pc >= prog.length) { if (spec.threads[i].loops && t.loop + 1 < spec.threads[i].loops) { t.loop++; t.pc = 0; } else t.done = true; }
      // wake: any blocked thread whose line can now run is shown as ready again (re-check on next step)
      st.th.forEach(o => { if (o.blocked && !o.done) { const l = spec.threads[o.id].code[o.pc]; if (l.can && l.can(st.S, o)) o.blocked = false; } });
      return { line };
    }
    function back() { if (!st.hist.length) return false; const o = JSON.parse(st.hist.pop()); st.S = o.S; st.th = o.th; st.log = o.log; return true; }
    return { st, step, back, canRun };
  }

  // helpers to build common steps
  const P = (sem) => ({ t: `sem_wait(&${sem});`, can: S => S[sem] > 0, run: S => S[sem] > 0 ? (S[sem]--, '') : 'block', why: S => `${sem} = ${S[sem]}: sem_wait blocks until another thread posts.` });
  const V = (sem) => ({ t: `sem_post(&${sem});`, run: S => { S[sem]++; return ''; } });
  const LOCK = (m) => ({ t: `pthread_mutex_lock(&${m});`, can: S => S[m] == null, run: (S, me) => S[m] == null ? (S[m] = me.name, '') : 'block', why: (S) => `${m} is held by ${S[m]}: the thread sleeps (no busy waiting) until it is unlocked.` });
  const UNLOCK = (m) => ({ t: `pthread_mutex_unlock(&${m});`, run: S => { S[m] = null; return ''; } });

  function threadLab(el, def, scenarios) {
    const L = OS.layout(el, def); let key = Object.keys(scenarios)[0], E, timer = null, auto = 'random';
    const sel = OS.select(Object.keys(scenarios), key, () => { key = sel.value; reset(); });
    const runB = OS.btn('▶ Auto-run', 'Let the scheduler interleave the threads automatically', () => { if (timer) stop(); else { timer = setInterval(() => { if (!autoStep()) stop(); }, 550); runB.textContent = '⏸ Stop'; } }, 'primary');
    const pol = OS.select([['random', 'random scheduler'], ['rr', 'round robin (1 line each)'], ['bad', 'worst case (switch at the worst moment)']], 'random', () => { auto = pol.value; });
    function stop() { clearInterval(timer); timer = null; runB.textContent = '▶ Auto-run'; }
    L.controls.append(h('div', { class: 'group' }, OS.field('scenario', sel)), h('div', { class: 'group' }, OS.btn('↺ Reset', 'Start again', reset), OS.btn('◀ Undo', 'Undo the last step', () => { stop(); if (E.back()) draw(); }), runB, pol, OS.btn('⏭ Run 200 times', 'Run the whole scenario 200 times with random interleavings and count the outcomes', many)));
    let rr = 0, stats = null;
    function autoStep() {
      const sc = scenarios[key]; const ready = E.st.th.filter(t => !t.done && !t.blocked).map(t => t.id);
      if (!ready.length) { if (E.st.th.every(t => t.done)) return false; E.st.dead = true; draw(); return false; }
      let i;
      if (auto === 'rr') { rr = (rr + 1) % E.st.th.length; while (!ready.includes(rr)) rr = (rr + 1) % E.st.th.length; i = rr; }
      else if (auto === 'bad' && sc.bad) i = sc.bad(E.st, ready); else i = ready[Math.random() * ready.length | 0];
      E.step(i); draw(); return true;
    }
    function many() {
      stop(); const sc = scenarios[key]; const res = {};
      for (let k = 0; k < 200; k++) { const e = Engine(sc); let g = 0; while (g++ < 2000) { const ready = e.st.th.filter(t => !t.done && !t.blocked).map(t => t.id); if (!ready.length) break; e.step(ready[Math.random() * ready.length | 0]); } const r = e.st.th.every(t => t.done) ? sc.outcome(e.st.S) : 'DEADLOCK'; res[r] = (res[r] || 0) + 1; }
      stats = res; draw();
    }
    function reset() { stop(); stats = null; E = Engine(scenarios[key]); draw(); }
    function draw() {
      const sc = scenarios[key], st = E.st; clear(L.stage);
      const cols = h('div', { class: 'row', style: { alignItems: 'stretch' } });
      st.th.forEach((t, i) => {
        const code = sc.threads[i].code;
        const box = h('div', { class: 'box', style: { minWidth: '230px', flex: '1 1 230px', borderColor: t.done ? '#38c793' : t.blocked ? '#ff5d6c' : OS.palette[i % 12], borderWidth: '1px' } },
          h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' } }, h('b', { style: { color: OS.palette[i % 12] } }, t.name + (sc.threads[i].loops > 1 ? ` (loop ${t.loop + 1}/${sc.threads[i].loops})` : '')), h('span', { class: 'pill ' + (t.done ? 'hit' : t.blocked ? 'miss' : '') }, t.done ? 'finished' : t.blocked ? 'BLOCKED' : 'ready')),
          h('div', { class: 'asm', style: { minHeight: '120px' } }, code.map((l, k) => h('div', { class: k === t.pc && !t.done ? 'cur' : '', style: { color: k === t.pc && t.blocked ? '#ff9aa5' : '' } }, l.t))),
          OS.btn(`Run one line of ${t.name}`, `You are the scheduler: execute the highlighted line of ${t.name} (one atomic step).`, () => { stop(); E.step(i); draw(); }, t.done ? '' : 'primary'));
        if (t.done) box.lastChild.disabled = true;
        cols.append(box);
      });
      const shared = h('div', { class: 'box', style: { minWidth: '220px', flex: '0 1 260px' } }, h('h5', null, 'Shared memory'), sc.view ? sc.view(st.S) : OS.table(['variable', 'value'], Object.entries(st.S).map(([k, v]) => [k, v == null ? 'unlocked' : Array.isArray(v) ? '[' + v.join(', ') + ']' : String(v)])));
      cols.append(shared);
      L.stage.append(cols);
      const allDone = st.th.every(t => t.done), dead = !allDone && st.th.every(t => t.done || t.blocked);
      const logBox = h('div', { class: 'log', style: { maxHeight: '170px' } }, st.log.slice().reverse().slice(0, 60).map(l => h('div', null, h('b', { style: { color: OS.palette[l.i % 12] } }, st.th[l.i].name + ': '), l.txt, l.blk ? h('span', { style: { color: '#ff5d6c' } }, '  → blocked') : '', l.note ? '  ' + l.note : '')));
      L.stage.append(h('div', { class: 'row', style: { marginTop: '10px' } }, h('div', { style: { flex: 1 } }, h('h5', null, 'Execution trace (newest first): this is one interleaving chosen by the scheduler'), logBox), stats ? h('div', { class: 'box' }, h('h5', null, '200 random runs'), OS.table(['outcome', 'runs'], Object.entries(stats).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v]), (ri, ci, c) => /DEADLOCK|WRONG|lost/i.test(String(c)) ? 'miss' : '')) : null));
      const last = st.log[st.log.length - 1];
      let msg = sc.intro;
      if (last) msg = `<b>${st.th[last.i].name}</b> executed <code>${last.txt}</code>${last.blk ? ' and <b style="color:#ff5d6c">blocked</b>. ' + (last.why || '') : '.'}${last.note ? ' ' + last.note : ''}`;
      if (allDone) msg += '<br><br><b>All threads finished.</b> ' + sc.explainEnd(st.S);
      if (dead) msg += '<br><br><b style="color:#ff5d6c">DEADLOCK</b>: every unfinished thread is blocked waiting for another one. ' + (sc.deadMsg || '');
      OS.msg(L.explain, allDone ? 'Finished' : dead ? 'Deadlock' : 'Step ' + st.log.length, msg + '<br><br><i>Click "Run one line" under a thread to choose the interleaving yourself.</i>');
    }
    reset();
    return { destroy: stop };
  }

  // ================= Race condition & mutex =================
  OS.register({ id: 'race',
    source: 'OSTEP ch. 26 "Concurrency: An Introduction" and ch. 28 "Locks"; CS:APP §12.4 and §12.5',
    cat: 'sync', featured: true, icon: '🏁', title: 'Race condition & mutex', desc: 'Two threads do counter++ which is really load / add / store. Be the scheduler, interleave them badly, lose an update, then fix it with a mutex. Includes 200 random runs.', tags: 'race condition critical section mutex pthread_mutex_lock atomic counter interleaving data race threads',
    theory: '<p><code>counter++</code> is not atomic: it compiles to <b>load</b> the value into a register, <b>add</b> 1, <b>store</b> it back. If a thread is preempted between load and store, the other thread\'s update is overwritten: a <b>lost update</b>.</p><p>A <b>critical section</b> must run in mutual exclusion. <code>pthread_mutex_lock</code> blocks the calling thread (it sleeps, the scheduler runs another thread) until the owner calls <code>pthread_mutex_unlock</code>. In hardware, locks are built on atomic instructions such as <code>xchg</code> or compare-and-swap; Linux mutexes use <b>futex</b> to sleep in the kernel only when there is contention.</p><p>Alternatives for a simple counter: <code>atomic_fetch_add</code> / <code>__sync_fetch_and_add</code>.</p>',
    mount(el) {
      const inc = (useLock) => { const c = []; if (useLock) c.push(LOCK('m')); c.push({ t: 'reg = counter;        // load', run: (S, me) => { me.local.reg = S.counter; return `(reg = ${S.counter})`; } }, { t: 'reg = reg + 1;        // add', run: (S, me) => { me.local.reg++; return `(reg = ${me.local.reg})`; } }, { t: 'counter = reg;        // store', run: (S, me) => { S.counter = me.local.reg; return `(counter = ${S.counter})`; } }); if (useLock) c.push(UNLOCK('m')); return c; };
      const mk = (lock, loops) => ({ init: () => lock ? { counter: 0, m: null } : { counter: 0 }, threads: [{ name: 'T1', code: inc(lock), loops }, { name: 'T2', code: inc(lock), loops }], intro: lock ? 'With the mutex, only one thread at a time can be between lock and unlock. Try to break it: you cannot.' : 'Each thread will add 1 to counter, so we expect 2. Try: run T1 load, then T2 load, then finish both.', outcome: S => S.counter === 2 * loops ? `counter = ${S.counter} (correct)` : `counter = ${S.counter} (WRONG, lost update)`, explainEnd: S => S.counter === 2 * loops ? `counter = ${S.counter}, as expected.` : `counter = ${S.counter} but ${2 * loops} increments were executed: <b>${2 * loops - S.counter} update(s) lost</b>. Both threads loaded the same old value.`, bad: (st, ready) => { const t = st.th.find(t => ready.includes(t.id) && t.pc === (lock ? 2 : 1)); if (t) { const o = st.th.find(x => x !== t && ready.includes(x.id)); if (o) return o.id; } return ready[0]; } });
      return threadLab(el, this, { 'counter++ without lock (race)': mk(false, 1), 'counter++ with a mutex': mk(true, 1), '3 increments each, no lock': mk(false, 3), '3 increments each, mutex': mk(true, 3) });
    } });

  // ================= Semaphores & producer/consumer =================
  OS.register({ id: 'prodcons',
    source: 'OSTEP ch. 31 "Semaphores" (the producer/consumer problem); CS:APP §12.5 "Synchronizing Threads with Semaphores"',
    cat: 'sync', featured: true, icon: '📦', title: 'Producer / consumer with semaphores', desc: 'The bounded buffer of the course: semaphores empty and full count slots, a mutex protects the buffer. Interleave producers and consumers and see who blocks and why.', tags: 'producer consumer bounded buffer semaphore sem_wait sem_post empty full mutex',
    theory: '<p>A <b>semaphore</b> is an integer with two atomic operations: <code>sem_wait</code> (P) decrements it, or blocks if it is 0; <code>sem_post</code> (V) increments it and wakes a waiting thread.</p><p>Bounded buffer of N slots: <code>empty</code> starts at N (free slots), <code>full</code> at 0 (filled slots), and a mutex protects the buffer indices. Producer: wait(empty), lock, insert, unlock, post(full). Consumer: wait(full), lock, remove, unlock, post(empty).</p><p><b>Order matters</b>: if the producer locks the mutex <i>before</i> waiting on empty, it can sleep while holding the mutex and the consumer can never free a slot: deadlock (try the "wrong order" scenario).</p>',
    mount(el) {
      const N = 2;
      const view = S => h('div', null, h('div', { class: 'row', style: { gap: '6px', margin: '6px 0' } }, S.buf.map((v, i) => h('div', { class: 'mono', style: { width: '54px', height: '44px', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: v == null ? '#161d2c' : '#2a4c99', border: '1px solid var(--line)' } }, v == null ? 'empty' : v))), OS.table(['variable', 'value'], [['empty (free slots)', S.empty], ['full (items)', S.full], ['mutex', S.m || 'unlocked'], ['in / out', S.in + ' / ' + S.out], ['consumed', S.got.join(', ') || '—']]));
      const prod = (wrong) => { const ins = { t: 'buf[in] = item; in = (in+1) % N;', run: (S, me) => { const it = me.name[1] + '' + (me.loop + 1); S.buf[S.in] = it; S.in = (S.in + 1) % N; return `(puts ${it})`; } }; return wrong ? [LOCK('m'), P('empty'), ins, UNLOCK('m'), V('full')] : [P('empty'), LOCK('m'), ins, UNLOCK('m'), V('full')]; };
      const cons = () => [P('full'), LOCK('m'), { t: 'item = buf[out]; out = (out+1) % N;', run: (S) => { const it = S.buf[S.out]; S.buf[S.out] = null; S.out = (S.out + 1) % N; S.got.push(it); return `(takes ${it})`; } }, UNLOCK('m'), V('empty')];
      const mk = (np, nc, items, wrong) => ({ init: () => ({ buf: Array(N).fill(null), empty: N, full: 0, m: null, in: 0, out: 0, got: [] }), view, threads: [...Array(np)].map((_, i) => ({ name: 'P' + (i + 1), code: prod(wrong), loops: items })).concat([...Array(nc)].map((_, i) => ({ name: 'C' + (i + 1), code: cons(), loops: items * np / nc }))), intro: `Buffer of ${N} slots. Producers block on <code>empty</code> when the buffer is full; consumers block on <code>full</code> when it is empty.`, outcome: S => S.got.length === items * np ? 'all items consumed' : 'incomplete', explainEnd: S => `Consumed in order: ${S.got.join(', ')}. No item was lost or read twice.`, deadMsg: wrong ? 'The producer took the mutex and then slept on <code>empty</code> while holding it. The consumer needs the mutex to free a slot. Fix: wait on the semaphore first, lock second.' : '', bad: (st, ready) => ready[0] });
      return threadLab(el, this, { '1 producer, 1 consumer (3 items)': mk(1, 1, 3), '2 producers, 1 consumer': mk(2, 1, 2), 'Wrong order: lock before sem_wait (deadlock)': mk(1, 1, 4, true) });
    } });

  // ================= Readers / writers =================
  OS.register({ id: 'rw',
    source: 'OSTEP ch. 31 "Semaphores" (reader-writer locks); LINFO1252 TD lecteurs/écrivains',
    cat: 'sync', icon: '📖', title: 'Readers / writers', desc: 'Many readers may read together, a writer needs exclusive access. The classic readers-preference solution with a counter, a mutex and a semaphore, and the writer starvation it allows.', tags: 'readers writers rwlock starvation readcount semaphore pthread_rwlock',
    theory: '<p>Readers do not modify data, so several can read at the same time; a writer must be alone. Readers-preference solution: <code>readcount</code> protected by mutex <code>m</code>; the <b>first</b> reader to enter takes semaphore <code>wrt</code> (blocking writers), the <b>last</b> reader to leave releases it.</p><p>Problem: if readers keep arriving, readcount never drops to 0 and the writer <b>starves</b>. Writers-preference variants or <code>pthread_rwlock_t</code> with a fair policy fix this.</p>',
    mount(el) {
      const reader = () => [LOCK('m'), { t: 'readcount++;', run: S => { S.readcount++; return `(readcount = ${S.readcount})`; } }, { t: 'if (readcount == 1) sem_wait(&wrt);', can: S => S.readcount !== 1 || S.wrt > 0 || S.readers > 0, run: (S) => { if (S.readcount === 1 && S.readers === 0) { if (S.wrt === 0) return 'block'; S.wrt--; return '(first reader locks out writers)'; } return '(not first: wrt already taken)'; }, why: () => 'A writer is writing: the first reader waits on wrt (still holding m, so other readers queue on m).' }, UNLOCK('m'), { t: 'read(data);           // shared', run: (S, me) => { S.readers++; S.active.push(me.name); return `(${S.readers} reading at once)`; } }, { t: 'done reading', run: (S, me) => { S.readers--; S.active = S.active.filter(x => x !== me.name); return ''; } }, LOCK('m'), { t: 'readcount--;', run: S => { S.readcount--; return `(readcount = ${S.readcount})`; } }, { t: 'if (readcount == 0) sem_post(&wrt);', run: S => { if (S.readcount === 0) { S.wrt++; return '(last reader lets writers in)'; } return ''; } }, UNLOCK('m')];
      const writer = () => [P('wrt'), { t: 'write(data);          // exclusive', run: (S, me) => { S.writing = me.name; S.version++; return S.readers ? '(⚠ readers present!)' : '(alone)'; } }, { t: 'done writing', run: S => { S.writing = null; return ''; } }, V('wrt')];
      const view = S => OS.table(['variable', 'value'], [['readcount', S.readcount], ['wrt', S.wrt], ['m', S.m || 'unlocked'], ['reading now', S.active.join(', ') || '—'], ['writing now', S.writing || '—'], ['data version', S.version]]);
      const mk = (nr, nw) => ({ init: () => ({ readcount: 0, wrt: 1, m: null, readers: 0, active: [], writing: null, version: 0 }), view, threads: [...Array(nr)].map((_, i) => ({ name: 'R' + (i + 1), code: reader(), loops: 1 })).concat([...Array(nw)].map((_, i) => ({ name: 'W' + (i + 1), code: writer(), loops: 1 }))), intro: 'Let R1 enter, then R2: both read together. Then try W1: it blocks until the last reader leaves.', outcome: S => 'version ' + S.version, explainEnd: S => `All done; data version ${S.version}. A writer never wrote while a reader was reading.`, bad: (st, ready) => ready[0] });
      return threadLab(el, this, { '2 readers, 1 writer': mk(2, 1), '3 readers, 1 writer (starvation risk)': mk(3, 1), '1 reader, 2 writers': mk(1, 2) });
    } });

  // ================= Dining philosophers =================
  OS.register({ id: 'philo',
    source: 'OSTEP ch. 31 "Semaphores" (the dining philosophers)',
    cat: 'sync', icon: '🍝', title: 'Dining philosophers & deadlock', desc: 'Each philosopher takes the left fork then the right fork. Let everyone take a left fork: deadlock. Then fix it by ordering the forks (lock hierarchy).', tags: 'dining philosophers deadlock circular wait lock ordering mutex forks',
    theory: '<p>N philosophers sit around a table with N forks; each needs both neighbouring forks to eat. If every philosopher takes the left fork first, they can all hold one fork and wait forever for the other: <b>circular wait</b>, a deadlock.</p><p>Fix by breaking circular wait: number the forks and always take the <b>lower-numbered fork first</b> (the last philosopher then takes the right fork first). Other fixes: allow at most N−1 at the table (a semaphore initialised to N−1), or take both forks atomically.</p>',
    mount(el) {
      const n = 3;
      const phil = (i, ordered) => { const l = i, r = (i + 1) % n; const [a, b] = ordered ? [Math.min(l, r), Math.max(l, r)] : [l, r]; return [LOCK('f' + a), LOCK('f' + b), { t: 'eat();', run: (S, me) => { S.ate.push(me.name); return '🍝'; } }, UNLOCK('f' + b), UNLOCK('f' + a)]; };
      const view = S => { const sv = OS.s('svg', { viewBox: '0 0 240 220', style: { width: '220px' } }); sv.append(OS.s('circle', { cx: 120, cy: 110, r: 60, fill: '#2a2216', stroke: '#6a5530' })); for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n, af = a + Math.PI / n; const x = 120 + 88 * Math.cos(a), y = 110 + 88 * Math.sin(a); const eat = S.ate[S.ate.length - 1] === 'Ph' + i; sv.append(OS.s('circle', { cx: x, cy: y, r: 20, fill: OS.palette[i] }), OS.s('text', { x, y: y + 4, 'text-anchor': 'middle', 'font-size': 11, fill: '#08101f', 'font-weight': 700 }, 'Ph' + i)); const holder = S['f' + i]; const fx = 120 + 50 * Math.cos(af), fy = 110 + 50 * Math.sin(af); sv.append(OS.s('text', { x: fx, y: fy + 4, 'text-anchor': 'middle', 'font-size': 10, fill: holder ? '#ffc145' : '#cfd8ee' }, 'f' + i + (holder ? '→' + holder : ''))); } return h('div', null, sv, OS.table(['fork', 'held by'], [...Array(n)].map((_, i) => ['f' + i, S['f' + i] || 'free'])), h('div', { class: 'mono' }, 'ate: ' + (S.ate.join(', ') || '—'))); };
      const mk = (ordered) => ({ init: () => { const S = { ate: [] }; for (let i = 0; i < n; i++) S['f' + i] = null; return S; }, view, threads: [...Array(n)].map((_, i) => ({ name: 'Ph' + i, code: phil(i, ordered), loops: 1 })), intro: ordered ? 'Each philosopher takes the LOWER-numbered fork first (Ph2 takes f0 before f2). Try to deadlock: you cannot.' : 'Run the first line of every philosopher: each takes its left fork. Now nobody can take a right fork.', outcome: S => S.ate.length === n ? 'everyone ate' : 'incomplete', explainEnd: () => 'Everyone ate.', deadMsg: 'Ph0 waits for f1 (held by Ph1), Ph1 waits for f2 (Ph2), Ph2 waits for f0 (Ph0): a cycle. Fix: order the locks.', bad: (st, ready) => { const t = ready.find(i => st.th[i].pc === 0); return t != null ? t : ready[0]; } });
      return threadLab(el, this, { 'Left fork first (can deadlock)': mk(false), 'Lowest fork first (deadlock-free)': mk(true) });
    } });
})();
