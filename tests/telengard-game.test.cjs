const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const Basic=require('../telengard/basic-runtime.js');
const {Host,WIDTH,HEIGHT,SAVE_KEY}=require('../telengard/host.js');
const source=JSON.parse(fs.readFileSync('telengard/game.json'));
const assets=JSON.parse(fs.readFileSync('telengard/assets.json'));

function game(keys=[],storage) {
  let now=0,steps=0;
  const host=new Host(assets,{now:()=>now,storage});
  const machine=new Basic(source,host);
  host.random=()=>.4;
  host.getKey=()=>keys.shift()||'';
  host.onLine=()=>{now+=40;if(++steps>100000)throw new Error('Test exceeded step budget');};
  host.yield=()=>{};
  host.quantum=100;
  host.peek=function(address){if(address===198)return keys.length;return Host.prototype.peek.call(this,address);};
  return {host,machine,keys};
}
async function created(storage) {
  const g=game(['S','\r','J','A','Y','\r','S'],storage);
  const line=g.host.onLine;
  g.host.onLine=(number)=>{line();if(number===8000)g.machine.stop();};
  await g.machine.run();
  return g;
}

test('original character creation paints the real map, sprites and stats through the native host',async()=>{
  const {host,machine}=await created();
  assert.equal(machine.get('NM$'),'JAY');
  assert.equal(machine.get('CH'),9);
  assert.equal(machine.get('CX'),25);assert.equal(machine.get('CY'),13);assert.equal(machine.get('CZ'),1);
  assert.match(host.text(),/JAY.*LVL/);
  assert.match(host.text(),/HP 9\/9/);
  assert.ok(host.memory.slice(49152,49952).includes(161),'Original wall glyph used');
  assert.equal(host.memory[50168],31,'Player sprite pointer');
  assert.equal(host.memory[53269]&1,1,'Player sprite enabled');
  const pixels=host.pixels();assert.equal(pixels.length,WIDTH*HEIGHT*4);
  assert.ok(pixels.some((value,i)=>i%4!==3&&value>0),'Bitmap screen has visible pixels');
});

test('the original F1 character save round trips all attributes and coordinates through browser storage',async()=>{
  const saved=new Map(),storage={getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)};
  const {host,machine}=await created(storage);
  host.onLine=()=>{};
  host.options.onSave=()=>machine.stop();
  await machine.run(8600);
  assert.ok(saved.has(SAVE_KEY));
  assert.ok(host.files['JAY.PLR']);
  assert.doesNotThrow(()=>Host.validateFiles(host.files));
  const reload=game(['R','J','A','Y','\r','S'],storage);
  const tick=reload.host.onLine;
  reload.host.onLine=number=>{tick();if(number===8000)reload.machine.stop();};
  await reload.machine.run();
  for(const name of ['NM$','LV','CH','HP','CX','CY','CZ','SU','CS','GD','EX'])assert.equal(reload.machine.get(name),machine.get(name),name);
  for(let i=0;i<6;i++)assert.equal(reload.machine.get('S',[i]),machine.get('S',[i]));
});

test('a missing character reports the disk error and returns to the title instead of loading corrupt state',async()=>{
  const {host,machine,keys}=game(['R','N','O','N','E','\r']);
  let message='';host.options.onPrint=text=>{message+=text;if(message.includes('NOT ON DISK'))machine.stop();};
  await machine.run();
  assert.match(message,/NOT ON DISK/);assert.equal(keys.length,0);
});

function dungeon(host) {
  return Array.from({length:20},(_,y)=>Array.from(host.memory.slice(49152+y*40,49152+y*40+22)));
}

test('a complete fight and XP/stat refresh preserve every dungeon wall tile',async()=>{
  const {host,machine,keys}=await created();
  const before=dungeon(host);
  machine.set('M',1);keys.push('F');
  const tick=host.onLine;let steps=0;host.onLine=line=>{tick(1);if(++steps>20000)throw Error('Fight did not finish');if(line===3900)machine.stop();};
  await machine.run(3007);
  assert.equal(machine.get('EX'),20);
  assert.deepEqual(dungeon(host),before);
});

test('picking up an object and refreshing inventory leaves dungeon tiles intact',async()=>{
  const {host,machine,keys}=await created();
  const before=dungeon(host);
  machine.set('C',0);machine.set('T',0);keys.push('\r');
  const tick=host.onLine;let steps=0;host.onLine=line=>{tick(1);if(++steps>20000)throw Error('Pickup did not finish');if(line===4900)machine.stop();};
  await machine.run(4200);
  assert.equal(machine.get('I',[5]),2);
  assert.deepEqual(dungeon(host),before);
});

test('repeated F1 saves at the inn replace prompt text without scrolling or accumulating it',async()=>{
  const {host,machine,keys}=await created();
  machine.set('CZ',0);
  const before=dungeon(host);
  let saves=0;
  host.options.onSave=()=>saves++;
  for(let attempt=1;attempt<=3;attempt++) {
    let steps=0;
    keys.push('\x85');
    host.onLine=(line,runtime)=>{
      if(++steps>20000)throw Error('Save did not finish');
      Host.prototype.onLine.call(host,line,runtime);
      if(saves===attempt&&line===16000)runtime.stop();
    };
    await machine.run(6125);
    const screen=host.text();
    assert.doesNotMatch(screen,/CASSETTE/);
    assert.equal((screen.match(/SAVE CHARACTER IN BROWSER/g)||[]).length,1);
    assert.deepEqual(dungeon(host),before);
  }
});

test('F1 from the actual command prompt saves and continues the same character without restarting',async()=>{
  const saved=new Map(),storage={getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)};
  const {host,machine,keys}=await created(storage);
  const before={name:machine.get('NM$'),hp:machine.get('CH'),x:machine.get('CX'),y:machine.get('CY')};
  let wrote=false,title=false;
  host.options.onSave=()=>{wrote=true;};
  host.onLine=line=>{if(line===1213)title=true;if(wrote&&line===8000)machine.stop();};
  keys.push('\x85');await machine.run(8000);
  assert.equal(wrote,true);assert.equal(title,false);
  assert.equal(machine.get('NM$'),before.name);assert.equal(machine.get('CH'),before.hp);
  assert.equal(machine.get('CX'),before.x);assert.equal(machine.get('CY'),before.y);
  const reloaded=new Host(assets,{storage});assert.ok(reloaded.files['JAY.PLR']);
  assert.deepEqual(Host.fileTokens(reloaded.files['JAY.PLR']).slice(0,2),['JAY','4.18']);
});

for(const animated of [false,true])test(`inactivity gets a fresh five-second window on each prompt (animated: ${animated})`,async()=>{
  let now=0;
  const host=new Host(assets,{now:()=>now,sleep:async delay=>{now+=delay;}});
  const input=source.filter(x=>x.line>=16000&&x.line<=16015||x.line>=40000&&x.line<=40500);
  const machine=new Basic([{line:10,text:'GOSUB16000:GOSUB16000:END'},...input],host);
  machine.set('NM$','JAY');machine.set('AN',animated?1:0);machine.set('AR',10);
  let count=0;const enter=host.onLine.bind(host);
  host.onLine=line=>{enter(line);if(line===16015&&machine.program.code[machine.pc-1].op==='LET'){count++;assert.equal(now,count*5000);}};
  host.yield=()=>{};await machine.run();assert.equal(count,2);assert.equal(now,10000);
});

test('a key interrupts the timed window immediately and the next prompt gets its full time',async()=>{
  let now=0,sent=false;
  const host=new Host(assets,{now:()=>now,sleep:async delay=>{now+=delay;if(!sent&&now>=1250){sent=true;host.enqueue('W');}}});
  const input=source.filter(x=>x.line>=16000&&x.line<=16015);
  const machine=new Basic([{line:10,text:'GOSUB16000:A$=C$:GOSUB16000:END'},...input],host);
  machine.set('NM$','JAY');host.yield=()=>{};
  await machine.run();assert.equal(machine.get('A$'),'W');assert.equal(now,6250);
});

test('pausing freezes both the input deadline and the game clock',async()=>{
  let now=0;const host=new Host(assets,{now:()=>now,sleep:async delay=>{now+=delay;}});
  host.onLine(16000);now=2000;const ticks=host.clock();host.setPaused(true);
  now=62000;assert.equal(host.clock(),ticks);host.setPaused(false);assert.equal(host.now(),2000);
  host.inputPolls=399;await host.getKey({line:16002});assert.equal(host.now(),5000);assert.equal(now,65000);
});

test('the recovered cure spell spends one spell unit and heals with its original formula',async()=>{
  const {host,machine,keys}=await created();
  const tick=host.onLine;host.onLine=()=>tick(1);
  machine.set('CH',1);machine.set('D',0);
  keys.push('1','3');
  host.onLine=line=>{tick(1);if(line===8000)machine.stop();};
  await machine.run(21000);
  assert.equal(machine.get('CS'),0);assert.equal(machine.get('CH'),5);
});

test('original stairway down action changes depth before the next turn',async()=>{
  const {host,machine,keys}=await created();
  machine.set('I',4);machine.set('J',4);keys.push('D');
  const tick=host.onLine;host.onLine=line=>{tick(1);if(line===2000)machine.stop();};
  await machine.run(6500);assert.equal(machine.get('CZ'),2);
});

test('screen helpers preserve the stats column and sprite pointers',()=>{
  const host=new Host(assets);
  host.memory.fill(42,49152,50152);host.memory.fill(7,55296,56296);
  host.memory[50168]=31;
  host.sys(39004);host.sys(39043);
  for(let y=0;y<20;y++){
    assert.equal(host.memory[49152+y*40],32);
    assert.equal(host.memory[49152+y*40+21],32);
    assert.equal(host.memory[49152+y*40+22],42);
    assert.equal(host.memory[55296+y*40+21],9);
    assert.equal(host.memory[55296+y*40+22],7);
  }
  host.sys(38991);assert.equal(host.memory[49952],32);assert.equal(host.memory[50151],32);assert.equal(host.memory[50168],31);
});

test('PETSCII print operations preserve colors, reverse text, cursor movement and clear',()=>{
  const host=new Host(assets);
  host.print('\x1cA\x12B\x92C');
  assert.equal(host.memory[49152],1);assert.equal(host.memory[49153],130);assert.equal(host.memory[55296],2);
  host.print('\x13\x11\x1dD');assert.equal(host.memory[49152+41],4);
  host.poke(214,20);host.print('HI');assert.equal(host.row,20);
  host.print('\x93');assert.equal(host.row,0);assert.equal(host.column,0);assert.equal(host.memory[49152],32);
});

test('blocked storage leaves a playable session and reports how to preserve character saves',()=>{
  const host=new Host(assets,{storage:{getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}}});
  assert.match(host.storageIssue,/Export/);
  host.open(1,8,2,'JAY.PLR,S,W');host.writeFile(1,'JAY\r');host.close(1);
  assert.equal(host.files['JAY.PLR'],'JAY\r');assert.match(host.storageIssue,/session only/);
});

test('character imports reject invalid names, data, oversized records and prototype keys',()=>{
  for(const invalid of [[],null,{'../BAD.PLR':'x'},{'JAY.PLR':'garbage'},JSON.parse('{"__proto__":"x"}')])assert.throws(()=>Host.validateFiles(invalid));
});
