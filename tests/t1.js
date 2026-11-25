globalThis.window=globalThis;
require('../js/core.js');require('../js/machine/isa.js');require('../js/machine/cpu.js');require('../js/machine/compiler.js');
for (const [name,ex] of Object.entries(OS.EXAMPLES)){
  try{
    const asm = ex.lang==='c'? OS.compileC(ex.src).asm : ex.src;
    const img = OS.assemble(asm);
    if(!img.ok){console.log('ASM ERR',name,img.errors);continue;}
    const M = OS.Machine(img);
    if(name.includes('echo')){ 'hi q'.split('').forEach(c=>M.key(c.charCodeAt(0))); }
    if(name.includes('interrupts (isr)')){ M.runFast(300); 'ab'.split('').forEach(c=>M.key(c.charCodeAt(0))); }
    if(name.includes('Mouse')){ M.runFast(50); M.key(65); M.runFast(400); M.click(3,2); }
    M.runFast(20000);
    const scr = String.fromCharCode(...M.s.dev.screen).replace(/ +$/,'');
    console.log(name,'| end',OS.hex(img.seg.heap[0]),'| halted',M.s.halted,'| trap',M.s.trap,'| screen:',JSON.stringify(scr.trim()),'| R',M.s.R, 'instr',M.s.instrCount);
  }catch(e){console.log('ERR',name,e.message)}
}
