/* views/syncqueue.js — drawing for "Wait queues: mutex vs semaphore".
   Thread tokens slide between three tubes (ready queue, CPUs, wait queue of the mutex or semaphore).
   All the rules live in js/logic/syncqueue.js, tested in tests/sims/syncqueue.test.js. */
(function () {
  'use strict';
  const { h, clear } = OS;
  const LG = OS.logic;
  const COL = ['#4f8cff', '#ff7a59', '#38c793', '#c77dff', '#ffc145', '#ff5d8f'];
  const SCHED = [['rr', 'Round robin (FIFO + quantum)'], ['prio', 'Priority (preemptive)'], ['random', 'Random pick'], ['manual', 'Manual: you pick']];

  const PRESETS = [
    { name: 'Mutex: 4 threads compete for one lock', cfg: { mode: 'mutex', n: 4, cores: 1, cs: 2, q: 1, sched: 'rr', wake: 'fifo' } },
    { name: 'Semaphore = 2: two threads inside at once', cfg: { mode: 'sem', conv: 'nonneg', init: 2, n: 5, cores: 2, cs: 3, q: 2, sched: 'rr', wake: 'fifo' } },
    { name: 'Slide 9: a negative value counts the waiters', cfg: { mode: 'sem', conv: 'signed', init: 1, n: 4, cores: 1, cs: 2, q: 1, sched: 'rr', wake: 'fifo' } },
    { name: 'Which waiter wakes? Priority wake order', cfg: { mode: 'mutex', n: 4, cores: 1, cs: 2, q: 1, sched: 'rr', wake: 'prio', prio: [1, 1, 3, 2] } },
    { name: 'Priority scheduler: important threads first', cfg: { mode: 'sem', conv: 'nonneg', init: 1, n: 4, cores: 1, cs: 2, q: 2, sched: 'prio', wake: 'prio', prio: [1, 2, 3, 2] } },
    { name: 'Semaphore = 0 and nobody posts: blocked forever', cfg: { mode: 'sem', conv: 'signed', init: 0, n: 3, cores: 1, cs: 1, q: 2, sched: 'rr', wake: 'fifo' } },
    { name: 'Rendezvous (slide 15): the wait/post relay', cfg: { mode: 'rdv', conv: 'signed', n: 4, cores: 1, q: 3, sched: 'rr', wake: 'fifo' } },
    { name: 'Rendezvous on 2 CPUs, slide 7 counting', cfg: { mode: 'rdv', conv: 'nonneg', n: 4, cores: 2, q: 2, sched: 'rr', wake: 'fifo' } },
    { name: 'You are the scheduler (manual)', cfg: { mode: 'mutex', n: 4, cores: 1, cs: 2, q: 2, sched: 'manual', wake: 'fifo' } }
  ];
  const vstr = v => v < 0 ? '−' + (-v) : String(v);

  OS.register({
    id: 'syncqueue', cat: 'sync', after: 'race', icon: '🚶', title: 'Wait queues: mutex vs semaphore',
    desc: 'Watch threads slide between the scheduler\'s ready queue, the CPUs and the wait queue of a mutex or a semaphore. ' +
      'Switch between mutex, semaphore and the rendezvous barrier, set the semaphore\'s value, choose the scheduling policy, interrupt a CPU or send a signal.',
    tags: 'wait queue ready queue blocked ready running mutex semaphore sem_wait sem_post pthread_mutex_lock unlock scheduler ' +
      'round robin priority quantum preemption EINTR signal fifo wake permit counter negative rendezvous barrier turnstile relay',
    source: 'LINFO1252 lecture 07 (E. Rivière), slides 7 and 9 (the two semaphore conventions); OSTEP ch. 28 §28.14 ' +
      '(locks with a queue: the lock is passed directly to the next thread) and ch. 31 (semaphores); POSIX sem_post ' +
      '(which waiter is unblocked depends on the scheduling policy); Linux sem_wait(3) and signal(7) (EINTR, and ' +
      'pthread_mutex_lock is never interrupted); rendezvous: LINFO1252 lecture 07 slides 14\u201315 and A. B. Downey, ' +
      'The Little Book of Semaphores 2.2.2, \u00a72.1 (a negative value is the number of threads blocked and waiting) ' +
      'and \u00a73.6.4 (barrier solution and the turnstile), free PDF at greenteapress.com/semaphores',
    theory: '<p>A blocked thread is not spinning: it sits in the <b>wait queue</b> of the mutex or semaphore and uses no CPU. ' +
      'There are two different queues: the <b>ready queue</b> holds threads that could run and wait for a CPU; ' +
      'the <b>wait queue</b> holds threads that cannot run until someone releases. Three moves:</p>' +
      '<ul><li><b>Running → Blocked</b>: lock (or <code>sem_wait</code>) finds nothing available; the thread joins the ' +
      'tail of the wait queue and gives up its CPU.</li>' +
      '<li><b>Blocked → Ready</b>: unlock (or <code>sem_post</code>) takes one waiter out and puts it in the ready queue. ' +
      'It does <i>not</i> run yet.</li>' +
      '<li><b>Ready → Running</b>: only the scheduler does this, when a CPU is free; the policy decides which ready thread.</li></ul>' +
      '<p>Here the release <b>hands the lock or the permit straight to the woken thread</b> (OSTEP §28.14, and slide 7: ' +
      'the woken thread becomes Ready). It will not try again. Real implementations may instead let the woken thread ' +
      'compete again (Linux futexes do), and POSIX does not promise FIFO: the order depends on the scheduling policy. ' +
      'Choose "wake order" to compare FIFO and priority.</p>' +
      '<p><b>Two ways to count a semaphore.</b> Slide 7: the value never goes below 0; <code>wait</code> blocks when it is 0, ' +
      '<code>post</code> either wakes a waiter or adds 1. Slide 9: <code>wait</code> first subtracts 1 and blocks if the ' +
      'result is negative; <code>post</code> adds 1 and wakes one waiter if the result is still ≤ 0. Then −k means ' +
      '<i>k threads in the wait queue</i>, not k threads inside. Both behave the same; only the number shown differs.</p>' +
      '<p>A mutex is a lock with an owner: only one thread holds it, and the same thread unlocks it. A semaphore with ' +
      'value 1 behaves like a lock, but has no owner; with value N, up to N threads are inside at once.</p>' +
      '<p><b>A signal is not a post.</b> A POSIX signal (e.g. SIGUSR1) delivered to a thread blocked in ' +
      '<code>sem_wait</code> runs the handler, and <code>sem_wait</code> fails with <code>EINTR</code> (when the handler ' +
      'was installed without SA_RESTART): the thread leaves the queue <i>without</i> a permit and must call it again. ' +
      '<code>pthread_mutex_lock</code> is never interrupted: after the handler it keeps waiting.</p>' +
      '<p><b>Rendezvous (slide 15).</b> N threads do their first phase, then <code>count++</code> under a mutex; the ' +
      'N-th thread posts the semaphore <code>rendezvous</code> (initial value 0). Everyone then calls ' +
      '<code>sem_wait(&amp;rendezvous)</code> followed at once by <code>sem_post(&amp;rendezvous)</code>: each thread that ' +
      'gets through hands one permit to the next one. Downey calls this wait-then-post pair a <b>turnstile</b> (\u00a73.6.4).</p>' +
      '<p>With the signed counting, a woken thread can go on while the value is still negative. That is not a bug: ' +
      'the woken thread was granted its permit by the post that woke it, and it does not read the value again. ' +
      'The negative number counts only the threads <i>still</i> in the wait queue (Downey \u00a72.1: "if it is negative, ' +
      'then it represents the number of threads that have blocked and are waiting"). After all N threads are through, ' +
      'N waits and N + 1 posts leave the value at 1. ' +
      '<a href="https://greenteapress.com/semaphores/LittleBookOfSemaphores.pdf" target="_blank" rel="noopener">Downey, The Little Book of Semaphores (free PDF)</a>.</p>' +
      '<p>A timer interrupt preempts the thread on <i>one</i> CPU. A preempted thread that holds the lock still holds it ' +
      'in the ready queue, so others block until it runs again.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      let cfg = Object.assign({}, LG.SQ_DEFAULT, PRESETS[0].cfg, { prio: [1, 1, 1, 1, 1, 1] });
      let hist = [], cur = 0, timer = null, speed = 700, built = null, moveT = null;

      // ---- controls ------------------------------------------------------------------------------------
      const modeB = {
        mutex: OS.btn('Mutex', 'pthread_mutex_lock / unlock: one owner at a time', () => setMode('mutex')),
        sem: OS.btn('Semaphore', 'sem_wait / sem_post with a value you choose', () => setMode('sem')),
        rdv: OS.btn('Rendezvous', 'Slide 15: a barrier built from a mutex, a counter and a semaphore with the wait/post relay', () => setMode('rdv'))
      };
      const toggle = h('div', { class: 'sq-toggle', role: 'group', 'aria-label': 'Primitive' }, modeB.mutex, modeB.sem, modeB.rdv);
      const num = (min, max, key, help) => {
        const i = OS.input(cfg[key], { type: 'number', min, max, step: 1, style: { width: '52px' }, title: help });
        i.addEventListener('change', () => { cfg[key] = Math.max(min, Math.min(max, Math.round(+i.value) || min)); i.value = cfg[key]; reset(); });
        return i;
      };
      const inits = num(0, 4, 'init', 'Initial value of the semaphore (sem_init(&s, 0, value))');
      const convSel = OS.select([['nonneg', 'slide 7: value ≥ 0'], ['signed', 'slide 9: signed (−k = k waiting)']], cfg.conv,
        () => { cfg.conv = convSel.value; reset(); });
      const initF = OS.field('initial value', inits, 'sem_init(&s, 0, value)');
      const semBits = h('span', { class: 'sq-sembits' }, initF,
        OS.field('counting', convSel, 'How the value is counted: both conventions behave the same'));
      const nIn = num(2, 6, 'n', 'Number of threads'), cIn = num(1, 4, 'cs', 'Steps each thread spends inside the critical section');
      const csF = OS.field('critical section', cIn, 'Steps inside the critical section');
      const coreSel = OS.select([['1', '1 CPU'], ['2', '2 CPUs']], String(cfg.cores), () => { cfg.cores = +coreSel.value; reset(); });
      const loopSel = OS.select([['1', 'once'], ['2', 'twice']], String(cfg.loops), () => { cfg.loops = +loopSel.value; reset(); });
      const loopF = OS.field('each thread runs', loopSel, 'How many times each thread goes through the loop');
      const schedSel = OS.select(SCHED, cfg.sched, () => { cfg.sched = schedSel.value; reset(); });
      const qIn = num(1, 6, 'q', 'Quantum: ticks a thread may run before a timer interrupt sends it back to the ready queue');
      const wakeSel = OS.select([['fifo', 'FIFO (head of the queue)'], ['prio', 'highest priority']], cfg.wake, () => { cfg.wake = wakeSel.value; reset(); });
      const prioIn = OS.input(cfg.prio.slice(0, cfg.n).join(' '), { style: { width: '110px' }, title: 'Priorities of T1, T2, … separated by spaces (higher = more important)' });
      prioIn.addEventListener('change', () => {
        const v = prioIn.value.split(/[\s,]+/).map(x => Math.max(1, Math.min(9, parseInt(x, 10) || 1)));
        for (let i = 0; i < 6; i++) cfg.prio[i] = v[i] || 1;
        reset();
      });
      const presetSel = OS.select(PRESETS.map((p, i) => [String(i), p.name]), '0', () => loadPreset(+presetSel.value));

      const backB = OS.btn('◀ Back', 'Undo one tick', () => go(cur - 1));
      const stepB = OS.btn('Step ▶', 'Advance one tick of time and explain what happened', step, 'primary');
      const runB = OS.btn('▶ Run', 'Advance automatically; click again to pause', () => (timer ? pause() : play()));
      const resetB = OS.btn('Reset', 'Start again with these settings', reset);
      const speedIn = h('input', { type: 'range', min: 150, max: 1500, value: 1650 - speed, title: 'Speed (right = faster)' });
      speedIn.addEventListener('input', () => { speed = 1650 - +speedIn.value; if (timer) { pause(); play(); } });
      const irqBox = h('span', { class: 'sq-irq' });
      const sigSel = OS.select([], '', null);
      const sigB = OS.btn('Send signal', 'Deliver a POSIX signal (SIGUSR1, handler without SA_RESTART) to a blocked thread. This is not a post or an unlock.',
        () => { if (sigSel.value !== '') push(LG.sqSignal(state(), +sigSel.value)); });

      L.controls.append(
        h('div', { class: 'group' }, toggle, semBits),
        h('div', { class: 'group' }, OS.field('threads', nIn, 'Number of threads'), OS.field('CPUs', coreSel, 'Number of CPUs'),
          csF, loopF),
        h('div', { class: 'group' }, OS.field('scheduler', schedSel, 'Which ready thread goes on a free CPU'), OS.field('quantum', qIn, 'Time slice in ticks'),
          OS.field('wake order', wakeSel, 'Which waiter an unlock / post takes out of the wait queue'), OS.field('priorities', prioIn, 'T1 T2 … (higher = more important)')),
        h('div', { class: 'group' }, backB, stepB, runB, resetB, h('span', { class: 'speedlbl' }, 'speed', speedIn)),
        h('div', { class: 'group' }, irqBox, OS.field('to', sigSel, 'Blocked thread that receives the signal'), sigB),
        h('div', { class: 'group' }, OS.field('scenario', presetSel, 'Load a prepared scenario')));

      // ---- stage (built once per reset; tokens persist so that CSS transitions animate their moves) -------------
      const state = () => hist[cur].s;
      function tube(label, n, cls) {
        const slots = [];
        for (let i = 0; i < n; i++) slots.push(h('div', { class: 'sq-slot' }));
        const lab = h('div', { class: 'sq-lab' }, label);
        return { lab, slots, el: h('div', { class: 'sq-zone ' + cls }, lab,
          h('div', { class: 'sq-tubewrap' }, h('span', { class: 'sq-end' }, 'head', h('br'), '← out'),
            h('div', { class: 'sq-tube' }, slots), h('span', { class: 'sq-end' }, 'tail', h('br'), '← in'))) };
      }
      function build(s) {
        const n = s.cfg.n, M = s.cfg.mode === 'mutex', R = s.cfg.mode === 'rdv';
        const ready = tube('', n, 'ready'), wait = tube('', n, 'wait'), mwait = R ? tube('', n, 'wait mwait') : null;
        const cpus = s.cores.map((_, c) => {
          const slot = h('div', { class: 'sq-slot' });
          return { slot, el: h('div', { class: 'sq-cpu' }, h('div', { class: 'sq-cpulab' }, 'CPU ' + c), slot) };
        });
        const primVal = h('div', { class: 'sq-val' }), primSub = h('div', { class: 'sq-sub' });
        const prim = h('div', { class: 'sq-prim ' + (M ? 'mutex' : 'sem') }, h('div', { class: 'sq-plab' }, M ? 'mutex m' : R ? 'semaphore rendezvous (initial value 0)' : 'semaphore s'), primVal, primSub);
        const mprimVal = h('div', { class: 'sq-val' }), mprimSub = h('div', { class: 'sq-sub' });
        const mprim = R ? h('div', { class: 'sq-prim mutex' }, h('div', { class: 'sq-plab' }, 'mutex + count'), mprimVal, mprimSub) : null;
        const relay = R ? h('div', { class: 'sq-relay' }) : null;
        const doneSlots = []; for (let i = 0; i < n; i++) doneSlots.push(h('div', { class: 'sq-slot small' }));
        const done = h('div', { class: 'sq-zone done' }, h('div', { class: 'sq-lab' }, 'Finished'), h('div', { class: 'sq-donerow' }, doneSlots));
        const toks = s.th.map(t => {
          const tk = h('button', { class: 'sq-tok', 'data-help': t.name },
            h('span', { class: 'nm' }, t.name), h('span', { class: 'key' }, M || R ? '🔒' : '🎫'), h('span', { class: 'pass' }, '🎫'), h('span', { class: 'pr' }));
          tk.style.setProperty('--c', COL[t.id]);
          tk.addEventListener('click', () => tokenClick(t.id));
          return tk;
        });
        const board = h('div', { class: 'sq-board' }, ready.el,
          h('div', { class: 'sq-mid' }, h('div', { class: 'sq-cpus' }, cpus.map(c => c.el)), mprim, prim), mwait ? mwait.el : null, wait.el, relay, done, toks);
        const status = h('div', { class: 'row sq-status' });
        const code = h('pre', { class: 'codepane sq-code' });
        const table = h('div', { class: 'sq-tbl' });
        const log = h('ol', { class: 'sq-log' });
        clear(L.stage);
        L.stage.append(board, status, h('div', { class: 'sq-under' },
          h('div', null, h('h5', null, 'Every thread runs this code'), code, table),
          h('div', null, h('h5', null, 'What happened (newest first)'), log)));
        return { s0: s, board, ready, wait, mwait, mprim, mprimVal, mprimSub, relay, cpus, prim, primVal, primSub, doneSlots, toks, status, code, table, log };
      }

      function slotOf(s, t, via) {
        if (via && via[t.id] !== undefined) return built.cpus[via[t.id]].slot;
        if (t.st === 'running') return built.cpus[t.core].slot;
        if (t.st === 'ready') return built.ready.slots[s.ready.indexOf(t.id)];
        if (t.st === 'blocked') return s.mq.includes(t.id) ? built.mwait.slots[s.mq.indexOf(t.id)] : built.wait.slots[s.waitq.indexOf(t.id)];
        const order = s.th.filter(x => x.st === 'done').sort((a, b) => a.finish - b.finish || a.id - b.id);
        return built.doneSlots[order.indexOf(t)];
      }
      function place(s, via) {
        if (!built) return;
        const B = built.board.getBoundingClientRect();
        s.th.forEach(t => {
          const sl = slotOf(s, t, via); if (!sl) return;
          const r = sl.getBoundingClientRect(), tk = built.toks[t.id];
          const sz = Math.min(40, Math.round(r.width));
          tk.style.width = tk.style.height = sz + 'px';
          tk.style.left = (r.left - B.left + (r.width - sz) / 2) + 'px';
          tk.style.top = (r.top - B.top + (r.height - sz) / 2) + 'px';
        });
      }

      // ---- actions ---------------------------------------------------------------------------------------------
      function reset() {
        pause();
        hist = [{ s: LG.sqInit(Object.assign({}, cfg, { prio: cfg.prio.slice() })), events: [], msg: '' }];
        cur = 0; built = build(state()); syncControls(); render(false);
      }
      function setMode(m) { if (cfg.mode !== m) { cfg.mode = m; reset(); } }
      function loadPreset(i) {
        cfg = Object.assign({}, LG.SQ_DEFAULT, { prio: [1, 1, 1, 1, 1, 1] }, PRESETS[i].cfg);
        cfg.prio = (PRESETS[i].cfg.prio || []).concat([1, 1, 1, 1, 1, 1]).slice(0, 6);
        reset();
      }
      function push(r) {
        hist = hist.slice(0, cur + 1);
        hist.push({ s: r.state, events: r.events, msg: r.msg });
        cur++; render(true);
      }
      function step() {
        const s = state();
        if (LG.sqDone(s) || s.stuck) { pause(); return; }
        if (LG.sqNeedsPick(s) >= 0) { pause(); render(false); return; }
        if (cur < hist.length - 1) { cur++; render(true); return; }
        push(LG.sqStep(s));
      }
      function go(i) { pause(); cur = Math.max(0, Math.min(hist.length - 1, i)); render(false); }
      function play() { if (LG.sqDone(state()) || state().stuck) return; runB.textContent = '⏸ Pause'; timer = setInterval(step, speed); }
      function pause() { clearInterval(timer); timer = null; runB.textContent = '▶ Run'; }
      function tokenClick(tid) {
        const s = state(), c = LG.sqNeedsPick(s);
        if (c >= 0 && s.th[tid].st === 'ready') push(LG.sqDispatch(s, c, tid));
      }

      function syncControls() {
        const M = cfg.mode === 'mutex', R = cfg.mode === 'rdv';
        Object.keys(modeB).forEach(k => { modeB[k].classList.toggle('on', cfg.mode === k); modeB[k].setAttribute('aria-pressed', cfg.mode === k); });
        semBits.style.display = M ? 'none' : '';
        initF.style.display = csF.style.display = loopF.style.display = R ? 'none' : '';
        inits.value = cfg.init; convSel.value = cfg.conv; nIn.value = cfg.n; cIn.value = cfg.cs; coreSel.value = String(cfg.cores);
        loopSel.value = String(cfg.loops); schedSel.value = cfg.sched; qIn.value = cfg.q; wakeSel.value = cfg.wake;
        prioIn.value = cfg.prio.slice(0, cfg.n).join(' ');
        clear(irqBox);
        for (let c = 0; c < cfg.cores; c++) {
          irqBox.append(OS.btn('Interrupt CPU ' + c, 'A timer interrupt on CPU ' + c + ' only: its thread goes back to the ready queue', () => {
            if (state().cores[c] !== null) push(LG.sqInterrupt(state(), c));
          }));
        }
      }

      // ---- render ----------------------------------------------------------------------------------------------
      function render(animate) {
        const s = state(), e = hist[cur], M = s.cfg.mode === 'mutex', R = s.cfg.mode === 'rdv', signed = s.cfg.conv === 'signed';
        const names = ids => ids.map(i => s.th[i].name).join(', ');
        const passing = R ? s.th.filter(t => t.st !== 'done' && t.pc === 5).map(t => t.id) : [];
        const holders = LG.sqHolders(s), pick = LG.sqNeedsPick(s), fin = LG.sqDone(s);
        const pol = SCHED.find(x => x[0] === s.cfg.sched)[1];
        built.ready.lab.innerHTML = `<b>Ready queue</b> · runnable, waiting for a CPU · scheduler: ${pol}` +
          (s.cfg.sched === 'rr' ? '' : ' <span class="mut">(the scheduler may take any thread, not only the head)</span>');
        if (R) built.mwait.lab.innerHTML = '<b>Wait queue of the mutex</b> (protects count) \u00b7 blocked, using no CPU';
        built.wait.lab.innerHTML = `<b>Wait queue of ${M ? 'mutex m' : R ? 'semaphore rendezvous: the barrier' : 'semaphore s'}</b> \u00b7 blocked, using no CPU \u00b7 ` +
          (s.cfg.wake === 'fifo' ? 'unlock/post takes the head' : 'unlock/post takes the highest priority');
        if (M) {
          built.primVal.textContent = s.owner === null ? 'free' : 'locked';
          built.primSub.textContent = s.owner === null ? 'no owner' : 'owner: ' + s.th[s.owner].name + (s.th[s.owner].st === 'ready' ? ' (in the ready queue)' : '');
        } else if (R) {
          built.mprimVal.textContent = `count = ${s.count} / ${s.cfg.n}`;
          built.mprimSub.textContent = s.owner === null ? 'mutex free' : 'mutex owner: ' + s.th[s.owner].name;
          built.mprim.classList.toggle('busy', s.owner !== null);
          built.primVal.textContent = 'value = ' + vstr(s.value);
          built.primSub.textContent = s.count < s.cfg.n ? 'barrier closed: waiting for the last arrival to post' : 'barrier open: each thread through posts for the next';
          clear(built.relay);
          const k = s.waitq.length;
          built.relay.append(h('div', { class: 'sq-rl' }, h('span', { class: 'sq-rv' }, 'value ' + vstr(s.value)),
            signed ? (s.value < 0 ? ` \u2192 ${-s.value} thread(s) still blocked in the barrier queue: ` : ' \u2192 nobody blocked in the barrier queue ')
              : ` (slide 7 counting: it stays 0 while threads wait) \u00b7 ${k} thread(s) blocked in the barrier queue `,
            k ? h('b', null, '[' + names(s.waitq) + ']') : null),
          h('div', { class: 'sq-rl' }, '\ud83c\udfab Granted, not counted in the value: ',
            passing.length ? h('b', null, names(passing)) : h('span', { class: 'mut' }, 'nobody right now'),
            passing.length ? ` \u2014 woken by a post, already past sem_wait, ${passing.length > 1 ? 'they go' : 'it goes'} on` +
              (signed && s.value < 0 ? ' even though the value is negative' : '') + ', and ' + (passing.length > 1 ? 'each' : 'its') + ' sem_post will let the next one through.' : ''));
        } else {
          built.primVal.textContent = 'value = ' + vstr(s.value);
          built.primSub.textContent = (holders.length ? 'permits held by ' + holders.map(i => s.th[i].name).join(', ') : 'no permit in use') +
            (signed && s.value < 0 ? ` · ${vstr(s.value)} → ${-s.value} waiting` : '');
        }
        built.prim.classList.toggle('busy', M ? s.owner !== null : (signed ? s.value <= 0 : s.value === 0));
        if (R) built.prim.classList.toggle('neg', s.value < 0);
        s.th.forEach(t => {
          const tk = built.toks[t.id];
          tk.className = 'sq-tok ' + t.st + (holders.includes(t.id) ? ' holds' : '') + (passing.includes(t.id) ? ' passing' : '') + (pick >= 0 && t.st === 'ready' ? ' pickable' : '') +
            (e.events.some(x => x.who === t.name && x.kind !== 'cs') ? ' moved' : '');
          tk.querySelector('.pr').textContent = (s.cfg.sched === 'prio' || s.cfg.wake === 'prio') ? 'p' + t.prio : '';
          const where = t.st === 'running' ? 'running on CPU ' + t.core : t.st === 'ready' ? 'Ready (waiting for a CPU)' : t.st === 'blocked' ? 'Blocked in the wait queue' : 'finished';
          tk.title = `${t.name}: ${where}` + (holders.includes(t.id) ? (M || R ? ', owns the mutex' : ', holds a permit') : '') + (passing.includes(t.id) ? ', granted the barrier permit' : '') + (pick >= 0 && t.st === 'ready' ? '. Click to put it on CPU ' + pick : '');
          tk.setAttribute('data-help', tk.title);
        });

        // tokens: a thread dispatched and then blocked in the same tick first visits its CPU, then moves on.
        clearTimeout(moveT);
        const via = {};
        if (animate) e.events.forEach(x => { if (x.kind === 'dispatch') { const t = s.th.find(y => y.name === x.who); if (t.st !== 'running') via[t.id] = +x.text.match(/CPU (\d)/)[1]; } });
        built.board.classList.toggle('still', !animate);
        if (Object.keys(via).length) { place(s, via); moveT = setTimeout(() => place(s), Math.min(450, speed * 0.5)); } else place(s);

        // status line
        clear(built.status);
        built.status.append(...[h('span', { class: 'pill' }, 'tick ' + s.tick),
          R ? h('span', { class: 'pill' }, `arrived: count = ${s.count} / ${s.cfg.n}`) : h('span', { class: 'pill' }, `inside the critical section: ${holders.filter(i => s.th[i].pc <= s.cfg.cs).length}` + (M ? ' / 1' : ` / ${s.cfg.init}`)),
          R ? h('span', { class: 'pill' }, 'through the barrier: ' + s.th.filter(t => t.pc >= 5).length) : null,
          h('span', { class: 'pill' }, 'longest wait queue: ' + s.maxQ),
          fin ? h('span', { class: 'tag ok' }, 'all threads finished at tick ' + s.tick) : null,
          s.stuck ? h('span', { class: 'tag bad' }, 'every thread is blocked: nobody can ever release') : null,
          pick >= 0 ? h('span', { class: 'tag warn' }, `CPU ${pick} is free: click a thread in the ready queue`) : null].filter(Boolean));

        // code with the thread markers
        clear(built.code);
        s.prog.forEach((ins, i) => {
          const at = s.th.filter(t => t.st !== 'done' && t.pc === i);
          built.code.append(h('div', { class: at.some(t => t.st === 'running') ? 'cur' : '' },
            h('span', { class: 'sq-marks' }, at.map(t => h('b', { style: { color: COL[t.id] }, title: t.name + ' is ' + t.st }, t.name + (t.st === 'blocked' ? '⏸' : '')))), ins.text));
        });
        clear(built.table);
        built.table.append(OS.table(['thread', 'state', 'priority', M || R ? 'mutex' : 'permit', 'finished'], s.th.map(t => [
          h('b', { style: { color: COL[t.id] } }, t.name),
          t.st === 'running' ? 'Running (CPU ' + t.core + ')' : t.st === 'ready' ? 'Ready' : t.st === 'blocked' ? 'Blocked' : 'Done',
          t.prio, holders.includes(t.id) ? 'holds it' : '', t.finish === null ? '' : 'tick ' + t.finish]),
          (ri, ci, c) => ci === 1 && c === 'Blocked' ? 'miss' : ''));

        clear(built.log);
        hist.slice(1, cur + 1).flatMap(x => x.events).filter(x => x.kind !== 'cs').slice(-12).reverse().forEach(x =>
          built.log.append(h('li', { class: 'k-' + x.kind, html: `<span class="mut">t${x.t}</span> ${x.text}` })));

        // buttons
        backB.disabled = cur === 0;
        stepB.disabled = runB.disabled = fin || s.stuck || pick >= 0;
        clear(sigSel);
        const blocked = s.waitq.map(i => s.th[i]);
        blocked.forEach(t => sigSel.append(h('option', { value: String(t.id) }, t.name)));
        if (!blocked.length) sigSel.append(h('option', { value: '' }, 'nobody blocked'));
        sigB.disabled = !blocked.length;
        irqBox.querySelectorAll('button').forEach((b, c) => { b.disabled = s.cores[c] === null; });

        // explanation
        let msg = e.msg;
        if (!cur && R) msg = `${s.cfg.n} threads start in the ready queue. Each does its first phase, then count++ under the mutex. ` +
          `The semaphore starts at 0, so everyone blocks at sem_wait until the ${s.cfg.n}-th thread posts. Then watch the relay: ` +
          'each woken thread posts once, which wakes the next.' + (signed ? ' Counting as on slide 9: watch the value stay negative while a woken thread goes on.' : ' Counting as on slide 7.') +
          ' Press <b>Step</b>.';
        else if (!cur) msg = `${s.cfg.n} threads start in the ready queue. Each one ${M ? 'locks the mutex' : 'calls sem_wait'}, spends ${s.cfg.cs} step(s) ` +
          `in the critical section, then ${M ? 'unlocks' : 'calls sem_post'}. Press <b>Step</b> to advance one tick` +
          (s.cfg.sched === 'manual' ? ', or click a thread in the ready queue: you are the scheduler.' : '.') +
          (!M ? (signed ? ' Counting as on slide 9: wait subtracts first and blocks if the value becomes negative.' :
            ' Counting as on slide 7: the value never goes below 0.') : '');
        if (pick >= 0) msg += `<br><br><b>CPU ${pick} is free.</b> Click the ready thread you want the scheduler to run.`;
        OS.msg(L.explain, cur ? 'Tick ' + s.tick : 'Start', msg);
      }

      const onResize = () => place(state());
      window.addEventListener('resize', onResize);
      reset();
      return { destroy() { pause(); clearTimeout(moveT); window.removeEventListener('resize', onResize); } };
    }
  });
})();
