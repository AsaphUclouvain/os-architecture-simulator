/* views/condvar.js — drawing for the condition variables sim (one producer, two consumers, a one-slot buffer).
   The threads, Mesa semantics and the exhaustive search live in js/logic/condvar.js, tested in tests/sims/condvar.test.js. */
(function () {
  'use strict';
  const { h, clear } = OS;
  const LG = OS.logic;
  const T = LG.CV_THREADS;
  const TCOL = { P: '#4f8cff', C1: '#38c793', C2: '#c77dff' };

  const PRESETS = [
    { name: 'Correct: while + two condition variables', opts: { loop: 'while', wake: 'signal', cvs: 'two' },
      acts: ['C1', 'C1', 'C1', 'P', 'P', 'P', 'P', 'P', 'C1', 'C1', 'C1', 'C1', 'C1', 'C1'] },
    { name: 'Bug 1: if instead of while (a consumer steals the item)', opts: { loop: 'if', wake: 'signal', cvs: 'two' } },
    { name: 'Bug 2: one condition variable + signal (everyone asleep)', opts: { loop: 'while', wake: 'signal', cvs: 'one' } },
    { name: 'Fix for bug 2: one condition variable + broadcast', opts: { loop: 'while', wake: 'broadcast', cvs: 'one' } }
  ];

  // ---- drawing -------------------------------------------------------------------------------------------
  function threadPane(s, t) {
    const st = s.st[t];
    const tag = st === 'sleep' ? h('span', { class: 'tag warn' }, 'asleep on ' + Object.keys(s.cvq).find(k => s.cvq[k].includes(t)))
      : st === 'wake' ? h('span', { class: 'tag ok' }, 'woken: needs the mutex')
        : s.lock === t ? h('span', { class: 'tag ok' }, 'holds the mutex') : null;
    return h('div', { style: { flex: '1 1 250px', minWidth: '240px' } },
      h('h5', { style: { margin: '0 0 4px', color: TCOL[t] } }, (t === 'P' ? 'Producer ' : 'Consumer ') + t, tag),
      h('pre', { class: 'codepane' }, s.progs[t].map((ins, i) => h('div', {
        class: i === s.pc[t] && st !== 'sleep' ? 'cur' : '', style: { opacity: st === 'sleep' && i !== 2 ? 0.55 : 1 } }, ins.text))),
      h('div', { class: 'mut', style: { fontSize: '11px' } }, st === 'sleep' ? 'will resume after the wait line when woken' : ''));
  }

  function diagram(s) {
    const cvs = Object.keys(s.cvq);
    const W = 900, H = 200, D = OS.Diagram(W, H, { minWidth: 620 });
    D.node({ id: 'mutex', x: 20, y: 60, w: 150, h: 70, label: 'mutex m', sub: s.lock ? 'held by ' + s.lock : 'free',
      fill: s.lock ? '#3a2a12' : '#1d2a4a', help: 'Only the thread holding the mutex may read or change count.' });
    D.node({ id: 'buf', x: 220, y: 60, w: 150, h: 70, label: 'buffer (1 slot)', sub: s.count ? 'count = 1 (full)' : 'count = 0 (empty)',
      fill: s.err ? '#5a1f2a' : s.count ? '#1f4f3f' : '#1d2a4a', help: 'A one-slot buffer: the producer may put only when it is empty, a consumer may get only when it is full.' });
    cvs.forEach((cv, i) => {
      const x = 430 + i * 240, q = s.cvq[cv];
      D.node({ id: 'cv' + cv, x, y: 50, w: 210, h: 90, label: 'condition variable ' + cv,
        sub: q.length ? 'waiting: ' + q.join(', ') : 'nobody waiting', fill: '#2a2140',
        help: cv === 'cond' ? 'One condition variable shared by producer and consumers.' : cv === 'empty'
          ? 'The producer waits here for the buffer to become empty; consumers signal it.' : 'Consumers wait here for an item; the producer signals it.' });
    });
    D.text(20, 30, 'A condition variable is only a queue of sleeping threads. It remembers nothing: a signal with nobody waiting is lost.',
      { fill: '#93a0bd' });
    D.text(20, 175, 'Items produced: ' + s.items, { fill: '#c9d4ee', class: 'mono' });
    return D.svg;
  }

  // ---- registration ----------------------------------------------------------------------------------------
  OS.register({
    id: 'condvar', cat: 'sync', after: 'peterson', icon: '🛎️', title: 'Condition variables: wait, signal, broadcast',
    desc: 'A producer and two consumers share a one-slot buffer. You choose who runs; see why wait must sit in a while ' +
      'loop, what a spurious wakeup is, and how one condition variable with signal can put everyone to sleep.',
    tags: 'condition variable pthread_cond_wait signal broadcast mesa while loop spurious wakeup producer consumer mutex monitor',
    source: 'OSTEP ch. 30 "Condition Variables" (the producer/consumer example, Mesa semantics, while not if)',
    theory: '<p>A <b>condition variable</b> lets a thread sleep until another thread tells it that something changed. ' +
      '<code>pthread_cond_wait(&amp;cv, &amp;m)</code> must be called with the mutex held: it releases the mutex and goes ' +
      'to sleep <i>in one atomic step</i>, and takes the mutex back before returning. <code>signal</code> wakes one ' +
      'waiting thread, <code>broadcast</code> wakes all of them; with nobody waiting, nothing happens.</p>' +
      '<p>pthreads use <b>Mesa semantics</b>: the woken thread is only made ready. Before it gets the mutex back, another ' +
      'thread may run and make the condition false again. POSIX also allows <b>spurious wakeups</b> (waking with no ' +
      'signal). So always re-check: <code>while (!condition) wait(...)</code>, never <code>if</code>.</p>' +
      '<p>With a single condition variable, a consumer\'s <code>signal</code> may wake the other consumer instead of the ' +
      'producer; then everyone sleeps forever. Use two variables (<i>empty</i> for the producer, <i>fill</i> for the ' +
      'consumers) or broadcast.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      let opts = Object.assign({}, PRESETS[0].opts), hist = [], cur = 0, note = '';
      const lSel = OS.select([['while', 'while (re-check after waking)'], ['if', 'if (check once)']], opts.loop, () => { opts.loop = lSel.value; reset(); });
      const wSel = OS.select([['signal', 'signal (wake one)'], ['broadcast', 'broadcast (wake all)']], opts.wake, () => { opts.wake = wSel.value; reset(); });
      const cSel = OS.select([['two', 'two: empty + fill'], ['one', 'one shared variable']], opts.cvs, () => { opts.cvs = cSel.value; reset(); });
      const pSel = OS.select(PRESETS.map((p, i) => [String(i), p.name]), '0', () => loadPreset(+pSel.value));
      const runB = {};
      T.forEach(t => { runB[t] = OS.btn('Run ' + t + ' ▶', `${t} executes its highlighted line (or takes the mutex back after waking)`, () => act(t), 'primary'); });
      const spB = OS.btn('Spurious wakeup', 'Wake a sleeping consumer although nobody signalled (POSIX allows it)', spurious);
      const back = OS.btn('◀ Undo', 'Undo the last action', () => go(cur - 1));
      const fwd = OS.btn('Redo ▶', 'Redo the next action of the loaded scenario', () => go(cur + 1));
      L.controls.append(
        h('div', { class: 'group' }, OS.field('check', lSel, 'How the waiting condition is tested'),
          OS.field('wake with', wSel, 'What the thread that changes the buffer calls'),
          OS.field('condition variables', cSel, 'Separate variables for "buffer empty" and "buffer full", or one for both')),
        h('div', { class: 'group' }, T.map(t => runB[t]), spB, back, fwd, OS.btn('Reset', 'Start again with these settings', reset)),
        h('div', { class: 'group' }, OS.field('scenario', pSel, 'Load a prepared scenario; the bug scenarios are found by an exhaustive search'),
          OS.btn('Search for a bug', 'Try every interleaving: can a consumer get from an empty buffer, or can all three threads sleep forever?', () => search(true))));
      const state = () => hist[cur].s;
      function reset(keep) {
        hist = [{ s: LG.cvInit(Object.assign({}, opts)), msg: 'All three threads are ready. Choose who runs next.' }];
        cur = 0; if (!keep) note = ''; render();
      }
      function push(r, a) { hist = hist.slice(0, cur + 1); hist.push({ s: r.state, msg: r.msg, act: a }); cur++; render(); }
      function act(t) { if (LG.cvCanStep(state(), t)) push(LG.cvStep(state(), t), t); }
      function spurious() {
        const t = ['C1', 'C2', 'P'].find(x => state().st[x] === 'sleep');
        if (t) push(LG.cvSpurious(state(), t), 'spurious ' + t);
      }
      function loadSeq(acts) {
        reset(true);
        let s = state();
        acts.forEach(a => {
          const sp = a.startsWith('spurious ');
          const r = sp ? LG.cvSpurious(s, a.slice(9)) : LG.cvStep(s, a);
          hist.push({ s: r.state, msg: r.msg, act: a }); s = r.state;
        });
        cur = 0; render();
      }
      function loadPreset(i) {
        const p = PRESETS[i];
        opts = Object.assign({}, p.opts);
        lSel.value = opts.loop; wSel.value = opts.wake; cSel.value = opts.cvs;
        if (p.acts) { note = `Loaded "${p.name}": press Redo to replay it.`; loadSeq(p.acts); } else search(false);
      }
      function search() {
        const e = LG.cvExplore(Object.assign({}, opts), 'error');
        const a = LG.cvExplore(Object.assign({}, opts), 'asleep');
        const r = e.found ? e : a.found ? a : null;
        if (r) {
          note = (e.found ? '<b>Bug found: a consumer gets from an empty buffer.</b> ' : '<b>Bug found: all three threads are asleep, forever.</b> ') +
            `Shortest interleaving (${r.trace.length} actions): ${r.trace.join(' → ')}. It is loaded: press Redo to replay it.`;
          loadSeq(r.trace);
        } else {
          const sp = LG.cvExplore(Object.assign({}, opts), 'error', true);
          note = `<b>No bug.</b> Every interleaving was checked (${e.states} states): no get from an empty buffer and never all asleep.` +
            (sp.found ? '' : ' It also stays correct with spurious wakeups.');
          render();
        }
      }
      function go(i) { cur = Math.max(0, Math.min(hist.length - 1, i)); render(); }
      function render() {
        const s = state();
        T.forEach(t => { runB[t].disabled = !LG.cvCanStep(s, t); });
        spB.disabled = !!s.err || !T.some(t => s.st[t] === 'sleep');
        back.disabled = cur === 0; fwd.disabled = cur >= hist.length - 1;
        clear(L.stage);
        const asleep = LG.cvAllAsleep(s);
        L.stage.append(h('div', { class: 'row', style: { alignItems: 'flex-start' } }, T.map(t => threadPane(s, t))),
          h('div', { class: 'dscroll', style: { marginTop: '8px' } }, diagram(s)),
          h('div', { class: 'row', style: { marginTop: '6px' } }, h('span', { class: 'pill' }, `step ${cur} of ${hist.length - 1}`),
            s.err ? h('span', { class: 'tag bad' }, 'BUG: get from an empty buffer') : null,
            asleep ? h('span', { class: 'tag bad' }, 'all threads asleep: nobody can ever signal') : null,
            h('span', { class: 'mut', style: { fontSize: '12px' } }, 'History: ' + (hist.slice(1, cur + 1).map(x => x.act).join(' → ') || 'none'))));
        let msg = hist[cur].msg;
        if (asleep) msg += '<br><br><b>Everyone is asleep.</b> The only thread that could wake the producer went to sleep instead.';
        OS.msg(L.explain, cur ? 'Step ' + cur : 'Start', msg + (note ? '<br><br>' + note : ''));
      }
      reset();
    }
  });
})();
