/* proc.js — CPU scheduling, process lifecycle (fork/exec/wait/zombie), context switch, deadlock & banker */
(function () {
  'use strict';
  const { h, s, clear } = OS;

  // ================= CPU scheduling =================
  OS.register({ id: 'scheduler', cat: 'proc', featured: true, icon: '📅', title: 'CPU scheduling: FCFS, SJF, SRTF, RR, priority, MLFQ', desc: 'Edit a set of processes and watch the scheduler build the Gantt chart tick by tick, with the ready queue, waiting and turnaround times and context switches.', tags: 'scheduler fcfs sjf srtf round robin quantum priority mlfq gantt waiting time turnaround response context switch starvation',
    theory: '<p>The scheduler picks which <b>ready</b> process runs on the CPU. <b>FCFS</b>: in arrival order (convoy effect behind a long job). <b>SJF</b>: shortest job first, non-preemptive, optimal average waiting time if burst lengths are known. <b>SRTF</b>: preemptive SJF. <b>Round Robin</b>: each process runs at most one quantum, then goes to the back of the queue (good response time; a quantum too small means too many context switches). <b>Priority</b>: highest priority first; low priorities can <b>starve</b> (fixed by aging). <b>MLFQ</b>: several RR queues; a process that uses its whole quantum is demoted, so interactive processes stay on top.</p><p>Turnaround = completion − arrival. Waiting = turnaround − burst. Response = first run − arrival.</p><p>Linux uses CFS/EEVDF: each task gets a fair share of CPU time measured as "virtual runtime", weighted by its nice value.</p>',
    mount(el) {
      const L = OS.layout(el, this); let alg = 'RR', q = 2;
      const ta = h('textarea', { class: 'code', style: { minHeight: '130px', width: '230px' } });
      ta.value = '# name arrival burst priority\nA 0 5 3\nB 1 3 1\nC 2 8 4\nD 3 2 2\nE 6 4 1';
      const aSel = OS.select([['FCFS', 'FCFS'], ['SJF', 'SJF (non-preemptive)'], ['SRTF', 'SRTF (preemptive SJF)'], ['RR', 'Round Robin'], ['PRIO', 'Priority (preemptive, 1 = high)'], ['MLFQ', 'MLFQ (3 levels, q = 1, 2, 4)']], alg, () => { alg = aSel.value; gen(); });
      const qIn = OS.input(q, { type: 'number', min: 1, max: 10, style: { width: '50px' } });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' }, OS.field('algorithm', aSel), OS.field('quantum', qIn, 'Time slice for Round Robin'), OS.btn('Schedule', 'Recompute with the processes in the text box', () => { q = +qIn.value || 1; gen(); }, 'primary'), OS.btn('Compare all', 'Average waiting time of every algorithm on this workload', () => compare())));
      let procs = [], cmp = null;
      function parse() { return ta.value.split('\n').filter(l => l.trim() && !l.startsWith('#')).map((l, i) => { const [n, a, b, p] = l.trim().split(/\s+/); return { n, a: +a, b: +b, p: +(p || 1), c: i }; }); }
      function run(algo, ps) {
        ps = ps.map(p => Object.assign({}, p, { rem: p.b, first: null, fin: null, lvl: 0, used: 0 }));
        const gantt = [], frames = []; let t = 0, cur = null, slice = 0, rq = [], cs = 0, done = 0;
        const arrive = () => ps.filter(p => p.a === t).forEach(p => rq.push(p));
        arrive();
        while (done < ps.length && t < 200) {
          let why = '';
          // preemption decisions
          if (cur) {
            if (algo === 'RR' && slice >= q && rq.length) { rq.push(cur); why = `${cur.n} used its quantum (${q}) and goes to the back of the queue.`; cur = null; }
            else if (algo === 'MLFQ' && slice >= [1, 2, 4][cur.lvl]) { cur.lvl = Math.min(2, cur.lvl + 1); rq.push(cur); why = `${cur.n} used its whole quantum → demoted to level ${cur.lvl}.`; cur = null; }
            else if (algo === 'SRTF' && rq.some(p => p.rem < cur.rem)) { rq.push(cur); why = `${cur.n} is preempted: a process with a shorter remaining time arrived.`; cur = null; }
            else if (algo === 'PRIO' && rq.some(p => p.p < cur.p)) { rq.push(cur); why = `${cur.n} is preempted by a higher-priority process.`; cur = null; }
            else if (algo === 'MLFQ' && rq.some(p => p.lvl < cur.lvl)) { rq.push(cur); why = `${cur.n} is preempted by a process in a higher queue.`; cur = null; }
          }
          if (!cur && rq.length) {
            let pick;
            if (algo === 'FCFS' || algo === 'RR') pick = rq[0];
            else if (algo === 'SJF' || algo === 'SRTF') pick = rq.reduce((a, p) => p.rem < a.rem || (p.rem === a.rem && p.a < a.a) ? p : a);
            else if (algo === 'PRIO') pick = rq.reduce((a, p) => p.p < a.p ? p : a);
            else pick = rq.reduce((a, p) => p.lvl < a.lvl ? p : a);
            rq.splice(rq.indexOf(pick), 1);
            if (gantt.length && gantt[gantt.length - 1].p && gantt[gantt.length - 1].p !== pick.n) cs++;
            cur = pick; slice = 0; if (cur.first == null) cur.first = t;
            why += (why ? ' ' : '') + `Scheduler picks <b>${cur.n}</b>` + { FCFS: ' (first in the queue)', RR: ' (head of the queue)', SJF: ` (shortest burst: ${cur.rem})`, SRTF: ` (shortest remaining: ${cur.rem})`, PRIO: ` (best priority: ${cur.p})`, MLFQ: ` (highest non-empty level: ${cur.lvl})` }[algo] + '.';
          }
          gantt.push({ t, p: cur ? cur.n : null, c: cur ? cur.c : null });
          frames.push({ t, cur: cur && cur.n, rq: rq.map(p => p.n + (algo === 'MLFQ' ? '·L' + p.lvl : '')), why: why || (cur ? `${cur.n} keeps running (remaining ${cur.rem}).` : 'CPU idle: no ready process.'), gantt: gantt.slice(), ps: ps.map(p => Object.assign({}, p)), cs });
          t++;
          if (cur) { cur.rem--; slice++; if (cur.rem === 0) { cur.fin = t; done++; frames[frames.length - 1].why += ` ${cur.n} finishes at t = ${t}.`; cur = null; } }
          arrive();
        }
        frames.push({ t, cur: null, rq: [], why: 'All processes are finished.', gantt: gantt.slice(), ps: ps.map(p => Object.assign({}, p)), cs, end: true });
        return frames;
      }
      function gen() { procs = parse(); cmp = null; P.load(run(alg, procs)); }
      function compare() { procs = parse(); cmp = ['FCFS', 'SJF', 'SRTF', 'RR', 'PRIO', 'MLFQ'].map(a => { const f = run(a, procs); const ps = f[f.length - 1].ps; return [a, (ps.reduce((x, p) => x + p.fin - p.a - p.b, 0) / ps.length).toFixed(2), (ps.reduce((x, p) => x + p.fin - p.a, 0) / ps.length).toFixed(2), (ps.reduce((x, p) => x + p.first - p.a, 0) / ps.length).toFixed(2), f[f.length - 1].cs]; }); P.go(P.i); }
      function rf(f) {
        clear(L.stage);
        const T = Math.max(f.gantt.length, 1), cw = Math.min(40, 820 / Math.max(T, 20));
        const sv = s('svg', { viewBox: `0 0 ${60 + T * cw + 20} ${procs.length * 30 + 80}`, style: { width: '100%', maxWidth: (80 + T * cw) * 1.2 + 'px', background: '#0c111c', borderRadius: '8px' } });
        procs.forEach((p, i) => { sv.append(s('text', { x: 10, y: 28 + i * 30, fill: OS.palette[p.c % 12], 'font-size': 13, 'font-weight': 700 }, p.n)); sv.append(s('line', { x1: 50, y1: 33 + i * 30, x2: 50 + T * cw, y2: 33 + i * 30, stroke: '#1e2840' })); if (p.a < T) sv.append(s('path', { d: `M${50 + p.a * cw},${12 + i * 30} l4,-6 l-8,0 z`, fill: '#8fa3c9' })); });
        f.gantt.forEach(g => { if (!g.p) return; const i = procs.findIndex(p => p.n === g.p); sv.append(s('rect', { x: 50 + g.t * cw, y: 14 + i * 30, width: cw - 1, height: 20, rx: 3, fill: OS.palette[g.c % 12] })); });
        const yb = procs.length * 30 + 20; let prev = null, st = 0;
        f.gantt.concat([{ t: T, p: '__end' }]).forEach(g => { if (g.p !== prev) { if (prev !== null) { sv.append(s('rect', { x: 50 + st * cw, y: yb, width: (g.t - st) * cw - 1, height: 26, fill: prev ? OS.palette[procs.find(p => p.n === prev).c % 12] : '#222a3c', rx: 3 }), s('text', { x: 50 + (st + g.t) / 2 * cw, y: yb + 17, fill: '#08101f', 'font-size': 12, 'text-anchor': 'middle', 'font-weight': 700 }, prev || 'idle')); } prev = g.p; st = g.t; } });
        for (let t = 0; t <= T; t += T > 30 ? 5 : 1) sv.append(s('text', { x: 50 + t * cw, y: yb + 44, fill: '#8fa3c9', 'font-size': 10, 'text-anchor': 'middle' }, t));
        const rows = f.ps.map(p => [p.n, p.a, p.b, p.p, p.rem, p.first == null ? '-' : p.first, p.fin == null ? '-' : p.fin, p.fin == null ? '-' : p.fin - p.a, p.fin == null ? '-' : p.fin - p.a - p.b]);
        const fin = f.ps.filter(p => p.fin != null);
        L.stage.append(h('div', { class: 'row' }, ta, h('div', { style: { flex: 1, minWidth: '520px' } }, sv, h('div', { class: 'row', style: { marginTop: '8px', alignItems: 'center' } }, h('b', null, 'CPU: '), h('span', { class: 'pill', style: { background: f.cur ? OS.palette[procs.find(p => p.n === f.cur).c % 12] : '', color: f.cur ? '#08101f' : '' } }, f.cur || 'idle'), h('b', null, 'ready queue: '), f.rq.length ? f.rq.map(n => h('span', { class: 'pill' }, n)) : h('span', { class: 'pill' }, 'empty'), h('span', { class: 'pill' }, 'context switches ' + f.cs)))),
          h('div', { class: 'row', style: { marginTop: '10px' } }, OS.table(['proc', 'arrival', 'burst', 'prio', 'remaining', 'first run', 'finish', 'turnaround', 'waiting'], rows), fin.length === f.ps.length ? h('div', { class: 'box' }, h('h5', null, 'Averages'), h('div', { class: 'mono' }, 'waiting ' + (fin.reduce((x, p) => x + p.fin - p.a - p.b, 0) / fin.length).toFixed(2)), h('div', { class: 'mono' }, 'turnaround ' + (fin.reduce((x, p) => x + p.fin - p.a, 0) / fin.length).toFixed(2)), h('div', { class: 'mono' }, 'response ' + (fin.reduce((x, p) => x + p.first - p.a, 0) / fin.length).toFixed(2))) : null, cmp ? h('div', { class: 'box' }, h('h5', null, 'All algorithms on this workload'), OS.table(['algorithm', 'avg wait', 'avg turnaround', 'avg response', 'switches'], cmp)) : null));
        OS.msg(L.explain, f.end ? 'Done' : 't = ' + f.t, f.why);
      }
      gen();
    } });

  // ================= Process lifecycle =================
  OS.register({ id: 'fork', cat: 'proc', icon: '🍴', title: 'Processes: fork, exec, wait, zombies & orphans', desc: 'Step through a C program that forks: see the process tree, each PCB (PID, PPID, state, memory), copy-on-write, exec replacing the image, exit codes, zombies and reaping.', tags: 'fork exec wait waitpid exit zombie orphan pid ppid process control block copy on write init systemd process states',
    theory: '<p><code>fork()</code> creates a copy of the calling process. It returns <b>twice</b>: 0 in the child, the child\'s PID in the parent. Memory is shared <b>copy-on-write</b>: pages are only duplicated when one side writes.</p><p><code>execve()</code> replaces the program of the current process (code, data, heap, stack) but keeps its PID and open files. That is how the shell runs commands: fork, then exec in the child.</p><p>When a process exits, it becomes a <b>zombie</b> until its parent calls <code>wait()</code> to collect the exit status. If the parent dies first, the child is an <b>orphan</b> adopted by init (PID 1, systemd).</p><p>States: new → ready ⇄ running → blocked (waiting for I/O or a child) → ready … → terminated (zombie) → reaped.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const scen = {
        'fork + exec + wait (what a shell does)': {
          code: ['int main() {', '    int x = 10;', '    pid_t pid = fork();', '    if (pid == 0) {', '        x = 99;            // child', '        execlp("ls", "ls", NULL);', '    } else {', '        int st;', '        waitpid(pid, &st, 0);', '        printf("%d", WEXITSTATUS(st));', '    }', '}'],
          steps: [
            [1, 'The shell (PID 100) started our program as PID 200. x = 10 lives in its stack.', { 200: { pp: 100, st: 'running', prog: 'a.out', mem: 'x=10', line: 1 } }],
            [2, '<b>fork()</b>: the kernel copies the PCB, gives the child PID 201 and marks every page copy-on-write (shared, read-only). Both processes continue after fork.', { 200: { pp: 100, st: 'running', prog: 'a.out', mem: 'x=10 (shared COW)', line: 2 }, 201: { pp: 200, st: 'ready', prog: 'a.out', mem: 'x=10 (shared COW)', line: 2 } }],
            [6, 'In the parent fork returned 201 (pid != 0) → else branch. waitpid blocks the parent: state <b>blocked</b>, the scheduler runs the child.', { 200: { pp: 100, st: 'blocked (waitpid)', prog: 'a.out', mem: 'x=10, pid=201', line: 8 }, 201: { pp: 200, st: 'running', prog: 'a.out', mem: 'x=10 (shared COW)', line: 3 } }],
            [4, 'In the child fork returned 0. Writing x = 99 triggers a page fault: the kernel copies the page (copy-on-write). The parent still sees x = 10.', { 200: { pp: 100, st: 'blocked (waitpid)', prog: 'a.out', mem: 'x=10', line: 8 }, 201: { pp: 200, st: 'running', prog: 'a.out', mem: 'x=99 (own copy now)', line: 4 } }],
            [5, '<b>execlp("ls")</b>: the kernel loads /bin/ls into PID 201: new text, data, heap and stack. Same PID, same parent, same open files (stdout). The old code is gone: the lines after exec never run if exec succeeds.', { 200: { pp: 100, st: 'blocked (waitpid)', prog: 'a.out', mem: 'x=10', line: 8 }, 201: { pp: 200, st: 'running', prog: '/bin/ls', mem: 'ls image', line: -1 } }],
            [5, 'ls prints the directory, then calls exit(0). PID 201 becomes a <b>zombie</b>: its memory is freed but its PCB (PID + exit status) is kept for the parent. The kernel sends SIGCHLD to the parent and wakes it.', { 200: { pp: 100, st: 'ready', prog: 'a.out', mem: 'x=10', line: 8 }, 201: { pp: 200, st: 'zombie (exit 0)', prog: '/bin/ls', mem: '—', line: -1 } }],
            [9, 'waitpid returns: the parent <b>reaps</b> the zombie and gets status 0. PID 201 disappears from the process table. printf prints 0.', { 200: { pp: 100, st: 'running', prog: 'a.out', mem: 'x=10, st=0', line: 9 } }],
            [11, 'main returns → exit(0). Now the shell (PID 100) reaps PID 200 and prints a new prompt.', { 200: { pp: 100, st: 'zombie (exit 0)', prog: 'a.out', mem: '—', line: 11 } }]]
        },
        'Zombie (parent never waits)': {
          code: ['int main() {', '    if (fork() == 0) {', '        exit(3);           // child dies at once', '    }', '    sleep(60);             // parent never calls wait', '}'],
          steps: [[1, 'fork creates PID 301.', { 300: { pp: 100, st: 'running', prog: 'a.out', mem: '', line: 1 }, 301: { pp: 300, st: 'ready', prog: 'a.out', mem: '', line: 1 } }], [2, 'The child exits with code 3. It becomes a zombie: "ps" shows it as <code>Z  [a.out] &lt;defunct&gt;</code>.', { 300: { pp: 100, st: 'running', prog: 'a.out', mem: '', line: 4 }, 301: { pp: 300, st: 'zombie (exit 3)', prog: 'a.out', mem: '—', line: 2 } }], [4, 'The parent sleeps and never calls wait. The zombie keeps its PID slot. Thousands of zombies can exhaust the PID table. Fix: wait(), or a SIGCHLD handler, or signal(SIGCHLD, SIG_IGN).', { 300: { pp: 100, st: 'blocked (sleep)', prog: 'a.out', mem: '', line: 4 }, 301: { pp: 300, st: 'zombie (exit 3)', prog: 'a.out', mem: '—', line: 2 } }], [5, 'When the parent finally exits, the zombie is re-parented to init (PID 1), which reaps it immediately.', { 1: { pp: 0, st: 'running', prog: 'systemd', mem: '', line: -1 }, 301: { pp: 1, st: 'reaped by init', prog: 'a.out', mem: '—', line: -1 } }]]
        },
        'Orphan (parent dies first)': {
          code: ['int main() {', '    if (fork() == 0) {', '        sleep(5);', '        printf("%d", getppid());', '        exit(0);', '    }', '    exit(0);               // parent leaves', '}'],
          steps: [[1, 'fork creates PID 401.', { 400: { pp: 100, st: 'running', prog: 'a.out', mem: '', line: 1 }, 401: { pp: 400, st: 'ready', prog: 'a.out', mem: '', line: 1 } }], [6, 'The parent exits immediately; the shell reaps it. The child is still sleeping.', { 401: { pp: 400, st: 'blocked (sleep)', prog: 'a.out', mem: '', line: 2 } }], [2, 'The child is now an <b>orphan</b>: the kernel re-parents it to init (PID 1) (or to a "subreaper" such as systemd --user).', { 1: { pp: 0, st: 'running', prog: 'systemd', mem: '', line: -1 }, 401: { pp: 1, st: 'blocked (sleep)', prog: 'a.out', mem: '', line: 2 } }], [3, 'getppid() returns 1, not 400!', { 1: { pp: 0, st: 'running', prog: 'systemd', mem: '', line: -1 }, 401: { pp: 1, st: 'running', prog: 'a.out', mem: '', line: 3 } }], [4, 'exit(0): init reaps it. No zombie remains.', { 1: { pp: 0, st: 'running', prog: 'systemd', mem: '', line: -1 } }]]
        },
        'fork() in a loop: how many processes?': {
          code: ['int main() {', '    for (int i = 0; i < 2; i++)', '        fork();', '    printf("hi\\n");', '}'],
          steps: [[0, 'One process, PID 500.', { 500: { pp: 100, st: 'running', prog: 'a.out', mem: 'i=0', line: 0 } }], [2, 'i = 0: fork. Now 2 processes, both with i = 0, both continue the loop.', { 500: { pp: 100, st: 'running', prog: 'a.out', mem: 'i=0', line: 2 }, 501: { pp: 500, st: 'ready', prog: 'a.out', mem: 'i=0', line: 2 } }], [2, 'i = 1: EACH of the 2 processes forks. 4 processes.', { 500: { pp: 100, st: 'running', prog: 'a.out', mem: 'i=1', line: 2 }, 501: { pp: 500, st: 'ready', prog: 'a.out', mem: 'i=1', line: 2 }, 502: { pp: 500, st: 'ready', prog: 'a.out', mem: 'i=1', line: 2 }, 503: { pp: 501, st: 'ready', prog: 'a.out', mem: 'i=1', line: 2 } }], [3, '"hi" is printed 4 times: n iterations of fork() give 2<sup>n</sup> processes. The order of the lines depends on the scheduler.', { 500: { pp: 100, st: 'running', prog: 'a.out', mem: 'i=2', line: 3 }, 501: { pp: 500, st: 'ready', prog: 'a.out', mem: 'i=2', line: 3 }, 502: { pp: 500, st: 'ready', prog: 'a.out', mem: 'i=2', line: 3 }, 503: { pp: 501, st: 'ready', prog: 'a.out', mem: 'i=2', line: 3 } }]]
        }
      };
      let sk = Object.keys(scen)[0];
      const sel = OS.select(Object.keys(scen), sk, () => { sk = sel.value; load(); });
      const P = OS.Player(L.controls, { render: rf });
      L.controls.append(h('div', { class: 'group' }, OS.field('program', sel)));
      function load() { P.load(scen[sk].steps.map(x => ({ line: x[0], msg: x[1], ps: x[2] }))); }
      const stCol = st => /running/.test(st) ? '#38c793' : /ready/.test(st) ? '#4f8cff' : /blocked/.test(st) ? '#ffc145' : /zombie/.test(st) ? '#ff5d6c' : '#8fa3c9';
      function rf(f) {
        clear(L.stage); const sc = scen[sk];
        const pids = Object.keys(f.ps).map(Number);
        // tree svg
        const sv = s('svg', { viewBox: '0 0 560 300', style: { width: '560px', maxWidth: '100%', background: '#0c111c', borderRadius: '8px' } });
        const all = [100].concat(pids.filter(p => p !== 100)); const depth = {}; const pos = {};
        const par = p => p === 100 ? null : (f.ps[p] ? f.ps[p].pp : null);
        const lvl = p => { let d = 0, q = p; while (par(q) != null && d < 6) { q = par(q); d++; } return d; };
        const byL = {}; all.forEach(p => { const d = (p === 1) ? 0 : lvl(p); (byL[d] = byL[d] || []).push(p); depth[p] = d; });
        Object.entries(byL).forEach(([d, ps]) => ps.forEach((p, i) => pos[p] = [ (i + 1) * 560 / (ps.length + 1), 40 + d * 80 ]));
        all.forEach(p => { const pp = par(p); if (pp != null && pos[pp]) sv.append(s('line', { x1: pos[pp][0], y1: pos[pp][1] + 22, x2: pos[p][0], y2: pos[p][1] - 22, stroke: '#4a5a85', 'stroke-width': 2 })); });
        all.forEach(p => { const [x, y] = pos[p]; const info = f.ps[p] || { st: 'running', prog: p === 100 ? 'bash' : '' }; sv.append(s('rect', { x: x - 64, y: y - 22, width: 128, height: 44, rx: 10, fill: '#1d2945', stroke: stCol(info.st), 'stroke-width': 2.5 }), s('text', { x, y: y - 4, 'text-anchor': 'middle', fill: '#fff', 'font-size': 13, 'font-weight': 700 }, `PID ${p}  ${p === 100 ? 'bash' : info.prog}`), s('text', { x, y: y + 13, 'text-anchor': 'middle', fill: stCol(info.st), 'font-size': 10.5 }, p === 100 ? 'blocked (wait)' : info.st)); });
        const pcb = OS.table(['PID', 'PPID', 'state', 'program', 'memory'], pids.map(p => [p, f.ps[p].pp, f.ps[p].st, f.ps[p].prog, f.ps[p].mem]), (ri, ci) => ci === 2 ? '' : '');
        L.stage.append(h('div', { class: 'row' }, h('div', { class: 'asm', style: { minWidth: '330px' } }, sc.code.map((l, i) => h('div', { class: i === f.line ? 'cur' : '' }, l))), h('div', { class: 'col' }, sv, h('h5', null, 'Process table (PCBs)'), pcb, h('div', { class: 'legend' }, ['running', 'ready', 'blocked', 'zombie'].map(x => h('span', null, h('i', { style: { background: stCol(x) } }), x))))));
        OS.msg(L.explain, 'Step', f.msg);
      }
      load();
    } });

  // ================= Context switch & syscall =================
  OS.register({ id: 'ctxswitch', cat: 'proc', icon: '🔀', title: 'Context switch & timer interrupt', desc: 'Two processes share one CPU. A timer interrupt fires, the kernel saves the registers of A into its PCB, picks B, restores B\'s registers and returns to user mode.', tags: 'context switch timer interrupt pcb kernel mode user mode registers save restore preemption',
    theory: '<p>A <b>context</b> is everything the CPU needs to resume a process: program counter, stack pointer, general registers, flags, and the page-table base (CR3 on x86). A context switch saves it into the PCB of the current process and loads the one of the next.</p><p>The kernel regains control through <b>interrupts</b> (the timer every few ms, devices) or <b>system calls</b>. The CPU switches to kernel mode, jumps to the handler through the interrupt vector, and the handler runs the scheduler.</p><p>A switch costs a few microseconds plus cache and TLB misses afterwards, so too-frequent switching wastes CPU time.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const steps = [
        { mode: 'user', run: 'A', cpu: { PC: '0x4012', SP: '0x7ff0', R0: 7, R1: 3 }, A: { st: 'running', saved: null }, B: { st: 'ready', saved: { PC: '0x5530', SP: '0x6fe0', R0: 42, R1: 1 } }, msg: 'Process A runs in <b>user mode</b>. Its registers live in the CPU. B is ready and its registers are saved in its PCB.' },
        { mode: 'user', run: 'A', cpu: { PC: '0x4014', SP: '0x7ff0', R0: 10, R1: 3 }, A: { st: 'running', saved: null }, B: { st: 'ready', saved: { PC: '0x5530', SP: '0x6fe0', R0: 42, R1: 1 } }, msg: 'A executes ADD R0, R1 → R0 = 10.', irq: false },
        { mode: 'user', run: 'A', cpu: { PC: '0x4014', SP: '0x7ff0', R0: 10, R1: 3 }, A: { st: 'running', saved: null }, B: { st: 'ready', saved: { PC: '0x5530', SP: '0x6fe0', R0: 42, R1: 1 } }, msg: '⏰ The <b>timer</b> (e.g. every 4 ms) raises its interrupt line. At the end of the current instruction the CPU checks for interrupts.', irq: true },
        { mode: 'kernel', run: 'kernel', cpu: { PC: 'irq_handler', SP: 'kstack A', R0: 10, R1: 3 }, A: { st: 'running', saved: { PC: '0x4014', SP: '0x7ff0' } }, B: { st: 'ready', saved: { PC: '0x5530', SP: '0x6fe0', R0: 42, R1: 1 } }, msg: 'Hardware: switch to <b>kernel mode</b>, switch to A\'s kernel stack, push the user PC, SP and flags, jump to the handler found in the interrupt vector table.' },
        { mode: 'kernel', run: 'kernel', cpu: { PC: 'schedule()', SP: 'kstack A', R0: 10, R1: 3 }, A: { st: 'ready', saved: { PC: '0x4014', SP: '0x7ff0', R0: 10, R1: 3 } }, B: { st: 'ready', saved: { PC: '0x5530', SP: '0x6fe0', R0: 42, R1: 1 } }, msg: 'The handler saves the remaining registers (R0 = 10, R1 = 3) into A\'s PCB. A\'s time slice is over: A goes back to <b>ready</b>. schedule() picks B.' },
        { mode: 'kernel', run: 'kernel', cpu: { PC: 'switch_to(B)', SP: 'kstack B', R0: 42, R1: 1 }, A: { st: 'ready', saved: { PC: '0x4014', SP: '0x7ff0', R0: 10, R1: 3 } }, B: { st: 'running', saved: { PC: '0x5530', SP: '0x6fe0' } }, msg: '<b>switch_to</b>: load B\'s kernel stack, restore B\'s registers (R0 = 42, R1 = 1), and load B\'s page table base (CR3) so B sees its own memory. The TLB entries of A are now useless.' },
        { mode: 'user', run: 'B', cpu: { PC: '0x5530', SP: '0x6fe0', R0: 42, R1: 1 }, A: { st: 'ready', saved: { PC: '0x4014', SP: '0x7ff0', R0: 10, R1: 3 } }, B: { st: 'running', saved: null }, msg: '<b>iret</b>: pop B\'s user PC and SP, return to <b>user mode</b>. B continues exactly where it was interrupted, unaware that anything happened.' }
      ];
      const P = OS.Player(L.controls, { render: rf });
      function rf(f) {
        clear(L.stage);
        const regs = o => OS.table(['reg', 'value'], Object.entries(o).map(([k, v]) => [k, String(v)]));
        const pcb = (n, p) => h('div', { class: 'box', style: { minWidth: '200px', borderColor: p.st === 'running' ? '#38c793' : 'var(--line)' } }, h('h5', null, `PCB of ${n}  ·  ${p.st}`), p.saved ? regs(p.saved) : h('div', { style: { color: '#8fa3c9' } }, 'registers are in the CPU'));
        L.stage.append(h('div', { class: 'row', style: { alignItems: 'stretch' } },
          h('div', { class: 'box', style: { minWidth: '230px', borderColor: f.mode === 'kernel' ? '#ff5d6c' : '#4f8cff', borderWidth: '2px' } }, h('h5', null, 'CPU'), h('div', { class: 'pill', style: { background: f.mode === 'kernel' ? '#6a2633' : '#22365e' } }, f.mode.toUpperCase() + ' MODE (ring ' + (f.mode === 'kernel' ? 0 : 3) + ')'), h('div', { style: { margin: '6px 0' } }, 'running: ', h('b', null, f.run)), regs(f.cpu), f.irq ? h('div', { class: 'pill miss', style: { marginTop: '6px' } }, 'IRQ 0 (timer) pending') : null),
          pcb('A', f.A), pcb('B', f.B),
          h('div', { class: 'box', style: { flex: 1 } }, h('h5', null, 'Timeline'), steps.map((x, i) => h('div', { style: { padding: '3px 6px', borderRadius: '4px', background: x === f ? '#22365e' : '', color: x.mode === 'kernel' ? '#ff9aa5' : '#9fc0ff', fontSize: '12.5px' } }, `${i + 1}. [${x.run}] ${x.msg.replace(/<[^>]+>/g, '')}`)))));
        OS.msg(L.explain, f.mode === 'kernel' ? 'Kernel mode' : 'User mode: ' + f.run, f.msg);
      }
      P.load(steps);
    } });

  // ================= Deadlock & Banker =================
  OS.register({ id: 'deadlock', cat: 'proc', icon: '🔒', title: 'Deadlock: resource graph & Banker\'s algorithm', desc: 'Build a resource allocation graph and detect cycles, then run the Banker\'s algorithm step by step to find a safe sequence (or show the state is unsafe).', tags: 'deadlock coffman conditions resource allocation graph cycle banker safe state avoidance detection',
    theory: '<p>A deadlock requires all four <b>Coffman conditions</b>: mutual exclusion, hold and wait, no preemption, circular wait. Breaking any one prevents deadlocks; the usual one is <b>lock ordering</b> (always acquire locks in the same global order), which forbids cycles.</p><p>With single-instance resources, a <b>cycle</b> in the resource allocation graph means deadlock.</p><p>The <b>Banker\'s algorithm</b> (avoidance) only grants a request if the resulting state is <b>safe</b>: there exists an order in which every process can obtain its maximum need and finish. Work = Available; repeatedly find a process with Need ≤ Work, let it finish, and add its allocation to Work.</p>',
    mount(el) {
      const L = OS.layout(el, this);
      const P = OS.Player(L.controls, { render: rf });
      const ta = h('textarea', { class: 'code', style: { minHeight: '150px', width: '280px' } });
      ta.value = '# resources A B C, available:\navail 3 3 2\n# proc  allocation  max\nP0  0 1 0   7 5 3\nP1  2 0 0   3 2 2\nP2  3 0 2   9 0 2\nP3  2 1 1   2 2 2\nP4  0 0 2   4 3 3';
      L.controls.append(h('div', { class: 'group' }, OS.btn('Run Banker', 'Look for a safe sequence', bank, 'primary'), OS.btn('Unsafe example', 'A state with no safe sequence', () => { ta.value = '# resources A B C, available:\navail 0 1 0\n# proc  allocation  max\nP0  1 0 1   2 1 2\nP1  1 1 0   2 2 1\nP2  0 1 1   1 2 2'; bank(); }), OS.btn('Dining deadlock graph', 'Show the resource graph of 3 threads each holding one lock and wanting the next', () => graph(true)), OS.btn('Ordered locks graph', 'Same threads, but locks acquired in a global order: no cycle', () => graph(false))));
      let mode = 'bank';
      function bank() {
        mode = 'bank';
        const lines = ta.value.split('\n').filter(l => l.trim() && !l.startsWith('#'));
        const av = lines[0].split(/\s+/).slice(1).map(Number); const n = av.length;
        const ps = lines.slice(1).map(l => { const t = l.trim().split(/\s+/); return { n: t[0], alloc: t.slice(1, 1 + n).map(Number), max: t.slice(1 + n, 1 + 2 * n).map(Number) }; });
        ps.forEach(p => p.need = p.max.map((m, i) => m - p.alloc[i]));
        let work = av.slice(); const fin = ps.map(() => false), seq = [], frames = [{ work: work.slice(), fin: fin.slice(), seq: [], ps, msg: `Need = Max − Allocation. Start with Work = Available = (${work}).` }];
        let progress = true;
        while (progress) { progress = false; for (let i = 0; i < ps.length; i++) { if (fin[i]) continue; const ok = ps[i].need.every((x, k) => x <= work[k]); frames.push({ work: work.slice(), fin: fin.slice(), seq: seq.slice(), ps, cur: i, ok, msg: `${ps[i].n}: Need (${ps[i].need}) ${ok ? '≤' : '>'} Work (${work}) → ${ok ? 'it can obtain everything it may ask for, finish, and release its allocation.' : 'cannot be sure to finish now, skip.'}` }); if (ok) { work = work.map((w, k) => w + ps[i].alloc[k]); fin[i] = true; seq.push(ps[i].n); progress = true; frames.push({ work: work.slice(), fin: fin.slice(), seq: seq.slice(), ps, cur: i, ok, msg: `${ps[i].n} finishes and releases (${ps[i].alloc}). Work = (${work}).` }); } } }
        const safe = fin.every(Boolean);
        frames.push({ work, fin, seq, ps, end: true, safe, msg: safe ? `<b>SAFE</b>: safe sequence &lt;${seq.join(', ')}&gt;. Requests leading to this state can be granted.` : `<b>UNSAFE</b>: ${ps.filter((_, i) => !fin[i]).map(p => p.n).join(', ')} can never be guaranteed to finish. The Banker would refuse the request that leads here (a deadlock is possible, not certain).` });
        P.load(frames);
      }
      function graph(cyc) {
        mode = 'graph';
        const fr = cyc ? [
          { e: [], msg: 'Three threads T1, T2, T3 and three mutexes L1, L2, L3. Circles are threads, squares are resources.' },
          { e: [['L1', 'T1'], ['L2', 'T2'], ['L3', 'T3']], msg: 'Each thread locks its "left" mutex: assignment edges resource → thread.' },
          { e: [['L1', 'T1'], ['L2', 'T2'], ['L3', 'T3'], ['T1', 'L2'], ['T2', 'L3'], ['T3', 'L1']], msg: 'Each now requests its "right" mutex (request edges thread → resource) and blocks.' },
          { e: [['L1', 'T1'], ['L2', 'T2'], ['L3', 'T3'], ['T1', 'L2'], ['T2', 'L3'], ['T3', 'L1']], cyc: true, msg: '<b>Cycle</b> T1 → L2 → T2 → L3 → T3 → L1 → T1: all four Coffman conditions hold. Deadlock: nobody will ever run again.' }] : [
          { e: [], msg: 'Same threads, but every thread locks the lower-numbered mutex first.' },
          { e: [['L1', 'T1'], ['L2', 'T2']], msg: 'T1 takes L1, T2 takes L2. T3 needs L1 and L3: it must take L1 first, so it blocks on L1 holding nothing.' },
          { e: [['L1', 'T1'], ['L2', 'T2'], ['T1', 'L2'], ['T2', 'L3'], ['T3', 'L1']], msg: 'T1 waits for L2, T3 waits for L1, but T2 can take L3 (free).' },
          { e: [['L1', 'T1'], ['L2', 'T2'], ['L3', 'T2'], ['T1', 'L2'], ['T3', 'L1']], msg: 'T2 holds L2 and L3, finishes, releases both; then T1 proceeds, then T3. <b>No cycle is possible</b>: lock ordering breaks circular wait.' }];
        P.load(fr);
      }
      function rf(f) {
        clear(L.stage);
        if (mode === 'graph') {
          const pos = { T1: [150, 60], T2: [450, 60], T3: [300, 300], L1: [150, 230], L2: [300, 60], L3: [450, 230] };
          const sv = s('svg', { viewBox: '0 0 600 360', style: { width: '100%', maxWidth: '600px', background: '#0c111c', borderRadius: '8px' } }, s('defs', null, s('marker', { id: 'ar', viewBox: '0 0 10 10', refX: 10, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' }, s('path', { d: 'M0,0 L10,5 L0,10 z', fill: '#cfd8ee' }))));
          f.e.forEach(([a, b]) => { const [x1, y1] = pos[a], [x2, y2] = pos[b]; const d = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / d, uy = (y2 - y1) / d; const req = a.startsWith('T'); sv.append(s('line', { x1: x1 + ux * 30, y1: y1 + uy * 30, x2: x2 - ux * 32, y2: y2 - uy * 32, stroke: f.cyc ? '#ff5d6c' : req ? '#ffc145' : '#38c793', 'stroke-width': 3, 'stroke-dasharray': req ? '7 5' : '', 'marker-end': 'url(#ar)' })); });
          Object.entries(pos).forEach(([k, [x, y]]) => sv.append(k.startsWith('T') ? s('circle', { cx: x, cy: y, r: 28, fill: '#22365e', stroke: '#7fb0ff', 'stroke-width': 2 }) : s('rect', { x: x - 26, y: y - 26, width: 52, height: 52, rx: 6, fill: '#3b2a5c', stroke: '#c9b6ff', 'stroke-width': 2 }), s('text', { x, y: y + 5, 'text-anchor': 'middle', fill: '#fff', 'font-weight': 700 }, k)));
          L.stage.append(sv, h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: '#38c793' } }), 'held (resource → thread)'), h('span', null, h('i', { style: { background: '#ffc145' } }), 'requested (thread → resource)')));
          OS.msg(L.explain, 'Resource allocation graph', f.msg); return;
        }
        const n = f.ps[0].alloc.length, R = 'ABCDEF'.slice(0, n).split('');
        L.stage.append(h('div', { class: 'row' }, ta, h('div', null, OS.table(['proc', 'Allocation', 'Max', 'Need', 'done'], f.ps.map((p, i) => [p.n, p.alloc.join(' '), p.max.join(' '), p.need.join(' '), f.fin[i] ? '✓' : '']), (ri) => ri === f.cur ? (f.ok ? 'hit' : 'miss') : ''), h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'pill' }, `Work (${R.join(' ')}) = ${f.work.join(' ')}`), h('span', { class: 'pill' }, 'sequence: ' + (f.seq.join(' → ') || '—')), f.end ? h('span', { class: 'pill ' + (f.safe ? 'hit' : 'miss') }, f.safe ? 'SAFE' : 'UNSAFE') : null))));
        OS.msg(L.explain, 'Banker\'s algorithm', f.msg);
      }
      bank();
    } });
})();
