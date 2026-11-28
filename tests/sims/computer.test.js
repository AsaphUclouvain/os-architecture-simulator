/* Known answers for the von Neumann machine (assembler + CPU + C compiler). Each example program is run to the end
   and its result compared with what the program computes by hand. */
function run(OS, name, keys) {
  const ex = OS.EXAMPLES[name];
  if (!ex) throw new Error('example not found: ' + name);
  const M = OS.Machine(OS.assemble(ex.lang === 'c' ? OS.compileC(ex.src).asm : ex.src));
  (keys || '').split('').forEach(c => M.key(c.charCodeAt(0)));
  M.runFast(20000);
  return { s: M.s, screen: String.fromCharCode(...M.s.dev.screen).trim() };
}
module.exports = {
  id: 'computer',
  cases: {
    'shift-and-add multiply: 13 x 11 = 143 in R2, multiplicand shifted 4 times = 208': (OS, assert) => {
      const { s } = run(OS, 'ASM: Multiply by shift-and-add');
      assert.ok(s.halted);
      assert.strictEqual(s.R[2], 143);
      assert.strictEqual(s.R[0], 13 << 4);
    },
    'ALU tour ends with R0 = 200, R1 = 100, R2 = 3, R3 = 0 and Z set by XOR R3, R3': (OS, assert) => {
      const { s } = run(OS, 'ASM: ALU tour (flags)');
      assert.deepStrictEqual(Array.from(s.R), [200, 100, 3, 0]);
      assert.strictEqual(s.FL & 1, 1);
    },
    'C: recursion and globals print sum=6; hello prints the string': (OS, assert) => {
      assert.strictEqual(run(OS, 'C: All the segments (data, bss, heap, stack, recursion)').screen, 'sum=6');
      assert.strictEqual(run(OS, 'C: Hello screen (strings, .rodata, loop)').screen, 'Hi Swampi!');
    },
    'faults: a write to .text traps as a segfault, deep recursion as a stack overflow': (OS, assert) => {
      assert.match(run(OS, 'C: Segfault (write to read-only text)').s.trap, /^Segmentation fault/);
      assert.match(run(OS, 'C: Stack overflow (heap meets stack)').s.trap, /^Stack overflow/);
    },
    'keyboard echo (polling) echoes typed keys until q': (OS, assert) => {
      const r = run(OS, 'C: Keyboard echo (polling)', 'hi q');
      assert.ok(r.s.halted);
      assert.strictEqual(r.screen, 'hi');
    }
  }
};
