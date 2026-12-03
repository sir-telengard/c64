const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const Basic=require('../telengard/basic-runtime.js');
const {Host}=require('../telengard/host.js');
const source=JSON.parse(fs.readFileSync('telengard/game.json'));
const assets=JSON.parse(fs.readFileSync('telengard/assets.json'));

function game(keys=[]) {
  let now=0,steps=0;
  const trace=[],printed=[];
  const host=new Host(assets,{now:()=>now,onPrint:text=>printed.push(text)});
  const machine=new Basic(source,host);
  host.getKey=()=>keys.shift()||'';
  host.peek=function(address){return address===198?keys.length:Host.prototype.peek.call(this,address);};
  host.random=()=>.4;
  host.yield=()=>{};
  host.onLine=line=>{now+=40;trace.push(line);if(++steps>75000)throw new Error('Step budget exceeded at '+line);};
  return {host,machine,keys,trace,printed};
}

let initialized;
async function baseline() {
  if(!initialized) {
    const g=game(['S','\r','J','A','Y','\r','S']);
    const tick=g.host.onLine;
    g.host.onLine=line=>{tick(line);if(line===8000)g.machine.stop();};
    await g.machine.run();
    initialized={machine:g.machine.snapshot(),memory:g.host.memory.slice()};
  }
  const g=game();
  g.machine.restore(initialized.machine);
  g.host.memory.set(initialized.memory);
  return g;
}

// Table follows the six ON S GOTO dispatchers at BASIC 22000..27000.
const spells=[
  ['MAGIC MISSLE',22100],['SLEEP',22200],['CURE LIGHT WOUNDS',22300],['LIGHT',22400],['TURN UNDEAD',22500],['PROT/EVIL',22600],
  ['WEB',23100],['LEVITATE',23200],['CAUSE LIGHT WNDS',23300],['DETECT TRAPS',23400],['CHARM',23500],['STRENGTH',23600],
  ['LIGHTNING BOLT',24100],['CURE SERIOUS WNDS',24200],['CONTINUAL LIGHT',24300],['INVISIBILITY',24400],['HOLD MONSTER',24500],['PHANTSML FORCES',24600],
  ['PASS WALL',25100],['FIREBALL',25200],['CAUSE SERIOUS WND',25300],['FLESH TO STONE',25400],['FEAR',25500],['FINGER OF DEATH',25600],
  ['TELEPORT',26100],['ASTRAL WALK',26200],['POWER WORD KILL',26300],['ICE STORM',26400],['WALL OF FIRE',26500],['PLAGUE',26600],
  ['TIME STOP',27100],['RAISE DEAD',27200],['HOLY SYMBOL',27300],['WORD OF RECALL',27400],['RESTORATION',27500],['PRISMATIC WALL',27600]
];

for(const [index,[name,route]] of spells.entries()) {
  test(`original spell ${index+1}: ${name} dispatches and resolves through the native host`,async()=>{
    const g=await baseline(),{machine,host,keys,trace,printed}=g;
    const level=Math.floor(index/6)+1,selection=index%6+1;
    machine.set('LV',18);machine.set('CS',100);machine.set('SU',100);machine.set('HP',100);machine.set('CH',1);
    for(let i=0;i<6;i++)machine.set('S',18,[i]);
    machine.set('M',1);machine.set('M$','GNOLL');machine.set('ML',2);machine.set('MH',1000);machine.set('UN',0);
    machine.set('D',[19,25,34].includes(index+1)?0:1);
    keys.push(String(level),String(selection));
    if(index+1===19)keys.push('W');
    else if(index+1===25)keys.push('1','\r','0','\r','0','\r');
    else keys.push('\r');
    const tick=host.onLine;
    let terminal;
    host.onLine=line=>{tick(line);if([8000,2000,3100,3300,3220,21920,4000,9000].includes(line)){terminal=line;machine.stop();}};
    await machine.run(21000);
    assert.ok(trace.includes(route),`Expected original BASIC route ${route}`);
    assert.ok(terminal,`Spell ${name} did not return to a game state`);
    assert.notEqual(terminal,9000,'This controlled spell scenario should not kill the player');
    assert.equal(machine.get('CS'),100-level,'Original spell level cost');
    assert.match(printed.join(''),new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
    assert.ok(Number.isFinite(machine.get('CH')));
    if(index+1===1)assert.equal(machine.get('MH'),992);
    if(index+1===3)assert.equal(machine.get('CH'),5);
    if(index+1===14)assert.equal(machine.get('CH'),11);
    if(index+1===19)assert.equal(machine.get('CY'),12);
    if(index+1===25)assert.equal(machine.get('CY'),12);
    if(index+1===28)assert.equal(machine.get('MH'),940);
    if(index+1===35)assert.equal(machine.get('CH'),100);
  });
}

test('insufficient spell units reject a cast without spending or applying its effect',async()=>{
  const {machine,host,keys,trace,printed}=await baseline();
  machine.set('LV',18);machine.set('CS',0);machine.set('D',0);machine.set('CH',1);
  keys.push('1','3');
  const tick=host.onLine;host.onLine=line=>{tick(line);if(line===8000)machine.stop();};
  await machine.run(21000);
  assert.equal(machine.get('CH'),1);assert.equal(machine.get('CS'),0);
  assert.ok(!trace.includes(22300));
  assert.match(printed.join(''),/DON'T HAVE ENOUGH SPELL UNITS/);
});

test('a combat-only spell outside melee spends its original cost and reports that it was wasted',async()=>{
  const {machine,host,keys,printed}=await baseline();
  machine.set('CS',10);machine.set('D',0);
  keys.push('1','1');
  const tick=host.onLine;host.onLine=line=>{tick(line);if(line===8000)machine.stop();};
  await machine.run(21000);
  assert.equal(machine.get('CS'),9);
  assert.match(printed.join(''),/WASTED A COMBAT SPELL/);
});

test('the original inn banks gold as XP, restores health and spell units, and clears effects',async()=>{
  const {machine,host,keys,printed}=await baseline();
  machine.set('GD',123);machine.set('TG',12);machine.set('EX',0);machine.set('CH',1);machine.set('CS',0);machine.set('SF',10,[1]);
  keys.push('\r');
  const tick=host.onLine;host.onLine=line=>{tick(line);if(line===2000)machine.stop();};
  await machine.run(6103);
  assert.equal(machine.get('GD'),0);assert.equal(machine.get('TG'),135);assert.equal(machine.get('EX'),123);
  assert.equal(machine.get('CH'),machine.get('HP'));assert.equal(machine.get('CS'),machine.get('SU'));assert.equal(machine.get('SF',[1]),0);
  assert.match(printed.join(''),/THEY CASH IN YOUR GOLD/);
});

for(const scenario of [
  {name:'pit descent',line:6300,keys:['Y'],expect:{CZ:2},message:/YOU SEE A PIT/},
  {name:'teleporter',line:6400,keys:[],expect:{CX:10,CY:195,CZ:2},message:/YOU'VE BEEN TELEPORTED/},
  {name:'altar donation',line:6600,keys:['\r','\r','1','0','0','\r'],expect:{GD:900},message:/THANK YOU FOR YOUR DONATION/},
  {name:'clear fountain healing',line:6700,keys:['\r'],expect:{CH:3},message:/YOU HEAL/},
  {name:'gray cube depth selection',line:6800,keys:['\r','5','\r'],expect:{CZ:5},message:/NUMBER FROM 1 TO 50/},
  {name:'throne jewel prying',line:6900,keys:['P'],expect:{GD:1401},message:/THEY POP INTO YOUR GREEDY HANDS/},
  {name:'four button treasure box',line:7100,keys:['P','Y','Y','Y','Y'],expect:{GD:9001},message:/IT OPENS/}
]) {
  test(`original special room: ${scenario.name}`,async()=>{
    const {machine,host,keys,printed}=await baseline();
    machine.set('CH',1);machine.set('HP',100);machine.set('GD',1000);
    keys.push(...scenario.keys);
    const tick=host.onLine;
    host.onLine=line=>{tick(line);if([8000,2000].includes(line))machine.stop();};
    await machine.run(scenario.line);
    for(const [name,value] of Object.entries(scenario.expect))assert.equal(machine.get(name),value,name);
    assert.match(printed.join(''),scenario.message);
  });
}

test('declining another game follows the original death branch and returns control through the host',async()=>{
  const {machine,host,keys,printed}=await baseline();
  keys.push('N');
  let ended=false;
  host.options.onEnd=()=>{ended=true;};
  await machine.run(9000);
  assert.equal(ended,true);
  assert.equal(machine.stopped,true);
  assert.match(printed.join(''),/YOU DIED/);
  assert.match(printed.join(''),/SO LONG/);
});
