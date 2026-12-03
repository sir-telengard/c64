const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const nativeHost=require('../telengard/host.js');

function fixture(fetch) {
  const listeners={},classes=new Set(),all=[];
  class Node {
    constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.style={};this.hidden=false;all.push(this);}
    append(...items){this.children.push(...items);}
    appendChild(item){this.append(item);return item;}
    setAttribute(){}
    addEventListener(name,fn){this.listeners[name]=fn;}
    focus(){}
    getContext(){return {};}
    closest(){return null;}
    click(){this.listeners.click?.({currentTarget:this});}
  }
  const screen=new Node('main');
  const document={createElement:tag=>new Node(tag),querySelector:()=>screen,addEventListener:(name,fn)=>listeners[name]=fn,body:{classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}}};
  let starts=0,stops=0,finish;
  class Machine {
    constructor(){starts++;}
    run(){return new Promise(resolve=>finish=resolve);}
    stop(){stops++;finish?.();}
  }
  const window={addEventListener(){},localStorage:{getItem(){},setItem(){}}};
  const context=vm.createContext({window,document,TelengardBasic:Machine,TelengardHost:nativeHost,fetch,console,setTimeout,clearTimeout,requestAnimationFrame:()=>1,cancelAnimationFrame(){},Blob,URL,Event,Math});
  vm.runInContext(fs.readFileSync('telengard/telengard.js','utf8'),context);
  const key=key=>listeners.keydown({key,preventDefault(){},stopImmediatePropagation(){}});
  return {api:window.Telengard,screen,classes,key,all,get starts(){return starts;},get stops(){return stops;}};
}
const assets=JSON.parse(fs.readFileSync('telengard/assets.json'));
const fetchAssets=async url=>({ok:true,json:async()=>url.includes('assets.json')?assets:[]});
const turn=()=>new Promise(resolve=>setImmediate(resolve));

test('LOAD mounts the native game inside the existing screen and Escape returns once to BASIC',async()=>{
  const f=fixture(fetchAssets);let exits=0;const output=[];
  const boot=f.api.boot({output:x=>output.push(x),onExit:()=>exits++});await turn();
  assert.equal(f.api.active,true);assert.equal(f.starts,1);
  assert.equal(f.screen.children[0].className,'telengard-shell');assert.equal(f.screen.children[0].hidden,false);
  assert.ok(f.classes.has('telengard-active'));assert.deepEqual(output,['SEARCHING FOR TELENGARD','FOUND TELENGARD','LOADING']);
  assert.equal(f.all.some(node=>node.tagName==='iframe'||node.tagName==='script'),false);
  f.key('Escape');await boot;assert.equal(f.api.active,false);assert.equal(exits,1);assert.equal(f.stops,1);
  assert.equal(f.screen.children[0].hidden,true);
});

test('Escape while loading cancels a late fetch without starting a hidden game',async()=>{
  const pending=[];const f=fixture(url=>new Promise(resolve=>{pending.push(()=>resolve({ok:true,json:async()=>url.includes('assets.json')?assets:[]}));}));
  let exits=0;const boot=f.api.boot({onExit:()=>exits++});f.key('Escape');pending.forEach(resolve=>resolve());await boot;
  assert.equal(f.starts,0);assert.equal(f.api.active,false);assert.equal(exits,1);
});

test('a canceled launch cannot replace a newer launch when its download finishes late',async()=>{
  const pending=[];const f=fixture(url=>new Promise(resolve=>{pending.push(()=>resolve({ok:true,json:async()=>url.includes('assets.json')?assets:[]}));}));
  const first=f.api.boot();f.key('Escape');const second=f.api.boot();
  pending[2]();pending[3]();await turn();assert.equal(f.starts,1);
  pending[0]();pending[1]();await first;assert.equal(f.starts,1);
  f.key('Escape');await second;
});
