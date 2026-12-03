const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const Basic=require('../telengard/basic-runtime.js');

async function execute(source,host={}) {
  const output=[];
  const machine=new Basic(source,{print(text){output.push(text);},...host});
  await machine.run();
  return {machine,output:output.join('')};
}

test('both recovered programs parse completely, including unclosed PETSCII strings',()=>{
  const main=Basic.compile(JSON.parse(fs.readFileSync('telengard/game.json')));
  const loader=Basic.compile(fs.readFileSync('telengard/research/D-TELENGARD.bas','utf8'));
  assert.equal(main.code.length,2554);
  assert.equal(loader.code.length,343);
  assert.equal(main.data.length,103);
  assert.equal(loader.data.length,2394);
});

test('IF skips the complete remaining line and ON GOSUB resumes after its statement',async()=>{
  const {machine,output}=await execute('10 A=1:IF0THENPRINT"BAD":A=100\n20 ON2GOSUB100,200:A=A+1:PRINTA:END\n100 A=10:RETURN\n200 A=20:RETURN');
  assert.equal(machine.get('A'),21);
  assert.equal(output,' 21 \r');
});

test('FOR NEXT lists, nested loops, DATA RESTORE, and DEF FN retain original BASIC semantics',async()=>{
  const {machine}=await execute('10 DIMP(2,2):FORI=0TO2:FORJ=0TO2:P(I,J)=I*10+J:NEXTJ,I\n20 DEFFNR(H)=INT(H/4)AND3:A=FNR(P(2,1))\n30 READX$,Y:RESTORE:READZ$:END\n40 DATA"A,B",17');
  assert.equal(machine.get('P',[2,1]),21);
  assert.equal(machine.get('A'),1);
  assert.equal(machine.get('X$'),'A,B');
  assert.equal(machine.get('Y'),17);
  assert.equal(machine.get('Z$'),'A,B');
});

test('PETSCII control bytes and literal colon print intact; PRINT formatting preserves prompts',async()=>{
  const {output}=await execute('10 PRINT"{93}START:";:PRINT"->";:PRINTCHR$(13);:END');
  assert.equal(output,'\x93START:->\r');
});

test('TAB moves the cursor without overwriting existing screen content; SPC still writes blanks',async()=>{
  const {Host}=require('../telengard/host.js');
  const host=new Host({segments:[]});
  host.memory.fill(161,49152,49175);
  const machine=new Basic('10 PRINTTAB(23);"XP";:END',host);
  await machine.run();
  assert.deepEqual(Array.from(host.memory.slice(49152,49175)),Array(23).fill(161));
  assert.equal(host.memory[49175],24);assert.equal(host.memory[49176],16);
  host.print('\x13');await new Basic('10 PRINTSPC(3);:END',host).run();
  assert.deepEqual(Array.from(host.memory.slice(49152,49155)),[32,32,32]);
});

test('two-letter variables, integer arrays, and C64 bitwise true values',async()=>{
  const {machine}=await execute('10 A%=3.8:ALPHA=7:AL=ALPHA+1:A=NOT0:B=2<3:C=1+2*3:D=-2^2:END');
  assert.equal(machine.get('A%'),3);
  assert.equal(machine.get('AL'),8);
  assert.equal(machine.get('A'),-1);
  assert.equal(machine.get('B'),-1);
  assert.equal(machine.get('C'),7);
  assert.equal(machine.get('D'),-4);
});

test('OPEN/PRINT#/INPUT#/CLOSE host protocol preserves sequential character records',async()=>{
  const writes=[],reads=['JAY','18'];let opened;
  const {machine}=await execute('10 OPEN1,8,2,"JAY.PLR,S,W":PRINT#1,"JAY";CHR$(13);:CLOSE1\n20 OPEN1,8,2,"JAY.PLR,S,R":INPUT#1,NM$:INPUT#1,S:CLOSE1:END',{
    open(...args){opened=args.slice(0,-1);},writeFile(channel,text){writes.push([channel,text]);},readFile(){return reads.shift();},close(){}
  });
  assert.deepEqual(opened,[1,8,2,'JAY.PLR,S,R']);
  assert.deepEqual(writes,[[1,'JAY\r']]);
  assert.equal(machine.get('NM$'),'JAY');
  assert.equal(machine.get('S'),18);
});

test('GET permits asynchronous host input; TI jiffies reset with TI$',async()=>{
  let tick=100;
  const {machine}=await execute('10 TI$="000000":GETC$:A=TI:B$=TI$:END',{clock(){return tick;},async getKey(){tick+=120;return 'W';}});
  assert.equal(machine.get('C$'),'W');
  assert.equal(machine.get('A'),120);
  assert.equal(machine.get('B$'),'000002');
});

test('CLR preserves the C64 clock and RNG state while clearing BASIC variables',async()=>{
  let tick=4200;
  const machine=new Basic('10 A=RND(1):CLR:B=TI:C=RND(0):END',{clock(){return tick;}});
  const initial=machine.get('TI');
  machine.seed=123;
  tick+=60;
  await machine.run();
  assert.equal(machine.get('A'),0);
  assert.equal(machine.get('B'),initial+60);
  assert.equal(machine.get('C'),machine.lastRandom);
  assert.notEqual(machine.seed,1);
});

test('RUN preserves a deliberately set TI$ instead of resetting the jiffy clock',async()=>{
  let tick=100;
  const machine=new Basic('10 A=TI:END',{clock(){return tick;}});
  machine.set('TI$','010203');
  machine.clear(); // RUN uses the same variable reset operation.
  tick+=60;
  await machine.run();
  assert.equal(machine.get('A'),(3600+120+4)*60);
});

test('quantum yields make a polling loop cancellable',async()=>{
  let yields=0;
  const machine=new Basic('10 GOTO10',{quantum:10,yield(runtime){if(++yields===3)runtime.stop();}});
  await machine.run();
  assert.equal(yields,3);
  assert.equal(machine.running,false);
});

test('floating point has C64-sized significand instead of JavaScript precision',async()=>{
  assert.equal(Basic.cbmFloat(2**32+.5),2**32);
  const {machine}=await execute('10 A=1.6915:B=A+1:C=B/3:END');
  assert.equal(machine.get('A'),Basic.cbmFloat(1.6915));
  assert.equal(machine.get('C'),Basic.cbmFloat(Basic.cbmFloat(Basic.cbmFloat(1.6915)+1)/3));
});

test('checkpoint at keyboard input retries input while retaining arrays, FOR/GOSUB stacks, and DATA cursor',async()=>{
  const source='10 DIMA(2):FORI=1TO2:READA(I):GOSUB100:NEXT:END\n100 GETC$:A(I)=A(I)+ASC(C$):RETURN\n200 DATA10,20';
  let checkpoint;
  const first=new Basic(source,{getKey(runtime){checkpoint=runtime.snapshot({retryStatement:true});runtime.stop();return '';}});
  // The first pending GET was canceled; checkpoint retains its pre-input PC.
  await first.run().catch(()=>{});
  const restored=new Basic(source,{getKey(){return 'A';}}).restore(checkpoint);
  await restored.run();
  assert.equal(restored.get('A',[1]),75);
  assert.equal(restored.get('A',[2]),85);
  assert.equal(restored.dataAt,2);
});

test('the original rules reach character creation, starting stairway, and movement prompt',async()=>{
  const source=JSON.parse(fs.readFileSync('telengard/game.json'));
  const keys=['S','\r','J','A','Y','\r','S'];let tick=0,reached=false,printed='';
  const machine=new Basic(source,{
    clock(){return tick+=10;},random(){return .4;},peek(address){if(address===198)return keys.length?1:0;},
    print(text){printed+=text;},getKey(runtime){if(keys.length)return keys.shift();runtime.stop();return '';},
    onLine(line,runtime){if(line===8000){reached=true;runtime.stop();}}
  });
  await machine.run();
  assert.equal(reached,true);
  assert.equal(machine.get('NM$'),'JAY');
  assert.equal(machine.get('CX'),25);
  assert.equal(machine.get('CY'),13);
  assert.equal(machine.get('CZ'),1);
  assert.equal(machine.get('CH'),9);
  assert.match(printed,/YOU HAVE FOUND A STAIRWAY/);
});

test('original fight formula kills a gnoll and awards its exact experience',async()=>{
  const source=JSON.parse(fs.readFileSync('telengard/game.json'));
  const printed=[];
  const machine=new Basic(source,{random(){return .5;},print(text){printed.push(text);},onLine(line,runtime){if(line===3225&&runtime.get('EX')>0)runtime.stop();}});
  machine.set('LV',1);machine.set('S',18,[0]);machine.set('M',1);machine.set('ML',2);machine.set('MH',1);machine.set('EX',0);
  await machine.run(3200);
  assert.equal(machine.get('EX'),20);
  assert.match(printed.join(''),/IT DIED/);
});
