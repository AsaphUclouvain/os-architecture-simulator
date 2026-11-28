/* Known answers for CPU scheduling. Each expected value was worked out by hand; the textbook ones are the
   standard examples of Silberschatz, Operating System Concepts, ch. 5 (FCFS 17, SJF 7, SRTF 6.5, RR 17/3). */
const P = (n, a, b, p = 1) => ({ n, a, b, p, c: 0 });
// order in which processes ran, consecutive ticks merged: 'P1,P2,P3,P1'
const runs = f => f[f.length - 1].gantt.map(g => g.p || '.').filter((p, i, a) => i === 0 || p !== a[i - 1]).join(',');
module.exports = {
  id: 'scheduler',
  cases: {
    'RR bug: quantum ends with an empty queue -> fresh quantum (AAAAAAAABBAA)': (OS, assert) => {
      const f = OS.logic.schedule('RR', [P('A', 0, 10), P('B', 5, 2)], 4);
      assert.strictEqual(OS.logic.ganttString(f), 'AAAAAAAABBAA');
      assert.deepStrictEqual(OS.logic.schedStats(f).finish, { A: 12, B: 10 });
    },
    'no tick cap: one process with burst 250 finishes at 250': (OS, assert) => {
      const f = OS.logic.schedule('RR', [P('A', 0, 250)], 4);
      assert.strictEqual(OS.logic.schedStats(f).finish.A, 250);
      assert.ok(f[f.length - 1].end);
    },
    'workloads above the limit are refused with a message, not cut short': (OS, assert) => {
      const f = OS.logic.schedule('FCFS', [P('A', 0, 1500), P('B', 0, 600)], 1);
      assert.ok(f[0].tooLong && /2100/.test(f[0].why));
    },
    'FCFS convoy (24, 3, 3): average wait 17': (OS, assert) => {
      const st = OS.logic.schedStats(OS.logic.schedule('FCFS', [P('P1', 0, 24), P('P2', 0, 3), P('P3', 0, 3)], 1));
      assert.strictEqual(st.wait, 17);
    },
    'FCFS idle gap is drawn as idle ticks': (OS, assert) => {
      assert.strictEqual(OS.logic.ganttString(OS.logic.schedule('FCFS', [P('A', 0, 2), P('B', 5, 1)], 1)), 'AA...B');
    },
    'SJF (6, 8, 7, 3 at t=0): order P4 P1 P3 P2, average wait 7': (OS, assert) => {
      const f = OS.logic.schedule('SJF', [P('P1', 0, 6), P('P2', 0, 8), P('P3', 0, 7), P('P4', 0, 3)], 1);
      assert.strictEqual(runs(f), 'P4,P1,P3,P2');
      assert.deepStrictEqual(OS.logic.schedStats(f).finish, { P4: 3, P1: 9, P3: 16, P2: 24 });
      assert.strictEqual(OS.logic.schedStats(f).wait, 7);
    },
    'SRTF (0/8, 1/4, 2/9, 3/5): average wait 6.5': (OS, assert) => {
      const f = OS.logic.schedule('SRTF', [P('P1', 0, 8), P('P2', 1, 4), P('P3', 2, 9), P('P4', 3, 5)], 1);
      assert.deepStrictEqual(OS.logic.schedStats(f).finish, { P1: 17, P2: 5, P3: 26, P4: 10 });
      assert.strictEqual(OS.logic.schedStats(f).wait, 6.5);
    },
    'RR q=4 (24, 3, 3): Gantt and average wait 17/3': (OS, assert) => {
      const f = OS.logic.schedule('RR', [P('P1', 0, 24), P('P2', 0, 3), P('P3', 0, 3)], 4);
      assert.strictEqual(runs(f), 'P1,P2,P3,P1');
      assert.deepStrictEqual(OS.logic.schedStats(f).finish, { P1: 30, P2: 7, P3: 10 });
      assert.strictEqual(OS.logic.schedStats(f).wait.toFixed(4), (17 / 3).toFixed(4));
    },
    'preemptive priority: B (priority 1) preempts A (priority 2) -> ABBAAA': (OS, assert) => {
      assert.strictEqual(OS.logic.ganttString(OS.logic.schedule('PRIO', [P('A', 0, 4, 2), P('B', 1, 2, 1)], 1)), 'ABBAAA');
    },
    'MLFQ (A 4, B 4, quanta 1, 2, 4): ABAABBAB': (OS, assert) => {
      assert.strictEqual(OS.logic.ganttString(OS.logic.schedule('MLFQ', [P('A', 0, 4), P('B', 0, 4)], 1)), 'ABAABBAB');
    },
    'parser rejects bad lines and duplicate names': (OS, assert) => {
      const r = OS.logic.parseProcs('A 0 5\nB x 3\nA 1 2\nC 0 0');
      assert.strictEqual(r.procs.length, 1);
      assert.strictEqual(r.errors.length, 3);
    }
  }
};
