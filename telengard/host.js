/* Browser-native replacements for Telengard's screen, keyboard and disk calls.
 * Addresses here are an interface to the recovered BASIC, not a CPU emulator.
 */
(function (root) {
  'use strict';
  const WIDTH = 384, HEIGHT = 272, LEFT = 32, TOP = 36;
  const PALETTE = ['#000000','#ffffff','#813338','#75cec8','#8e3c97','#56ac4d','#2e2c9b','#edf171','#8e5029','#553800','#c46c71','#4a4a4a','#7b7b7b','#a9ff9f','#706deb','#b2b2b2'];
  const RGB = PALETTE.map(hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)));
  const COLORS = {144:0,5:1,28:2,159:3,156:4,30:5,31:6,158:7,129:8,149:9,150:10,151:11,152:12,153:13,154:14,155:15};
  const SAVE_KEY = 'telengard-characters-v1';
  function petsciiCode(byte) {
    if (byte < 32) return byte + 128;
    if (byte < 64) return byte;
    if (byte < 96) return byte - 64;
    if (byte < 128) return byte - 32;
    if (byte < 160) return byte + 64;
    if (byte < 192) return byte - 64;
    if (byte < 255) return byte - 128;
    return 94;
  }
  class Host {
    constructor(assets, options = {}) {
      this.options = options;
      this.memory = new Uint8Array(65536);
      for (const segment of assets.segments) this.memory.set(segment.bytes,segment.address);
      this.keys = [];
      this.channels = new Map();
      this.files = Object.create(null);
      this.error = 0;
      this.active = true;
      this.color = 1;
      this.reverse = false;
      this.column = 0;
      this.row = 0;
      this.dirty = true;
      this.storageIssue = '';
      this.inputStarted = null;
      this.inputPolls = 0;
      this.pausedAt = null;
      this.pausedTime = 0;
      this.memory[53280] = 0;
      this.memory[53281] = 0;
      this.memory[646] = 1;
      this.memory[648] = 192;
      this.clear();
      try {
        const raw = options.storage?.getItem(SAVE_KEY);
        if (raw) this.files = Host.validateFiles(JSON.parse(raw));
      } catch (_) { this.storageIssue = 'Browser saves unavailable. Export characters for backup.'; }
    }
    static validateFiles(files) {
      if (!files || typeof files !== 'object' || Array.isArray(files)) throw new Error('Invalid character backup.');
      const safe = Object.create(null);
      if (Object.keys(files).length > 100) throw new Error('Too many character files.');
      for (const [name,text] of Object.entries(files)) {
        if (!/^[A-Z0-9]{1,30}\.PLR$/.test(name) || typeof text !== 'string' || text.length > 20000) throw new Error('Invalid character file.');
        const tokens = Host.fileTokens(text);
        if (tokens.length < 150 || !/^[A-Z0-9]{1,30}$/.test(tokens[0]) || !tokens.slice(1).every(x => x.trim() !== '' && Number.isFinite(Number(x)))) throw new Error('Invalid character data.');
        if (Number(tokens[8]) < 1 || Number(tokens[8]) > 1000 || Number(tokens[14]) < 1 || Number(tokens[14]) > 200 || Number(tokens[15]) < 1 || Number(tokens[15]) > 200 || Number(tokens[16]) < 0 || Number(tokens[16]) > 50) throw new Error('Character coordinates or level are invalid.');
        safe[name] = text;
      }
      return safe;
    }
    static fileTokens(text) { return text.split(/[\r\n,]+/).map(x => x.trim()).filter(Boolean).map(x => x.replace(/^"(.*)"$/,'$1')); }
    persist() {
      try {
        if (!this.options.storage) throw new Error('Storage unavailable');
        this.options.storage.setItem(SAVE_KEY,JSON.stringify(this.files));
      }
      catch (_) { this.storageIssue = 'Save is session only. Export characters before leaving.'; }
      this.options.onSave?.();
    }
    clear() {
      this.memory.fill(32,49152,50152);
      this.memory.fill(this.color,55296,56296);
      this.row = this.column = 0;
      this.dirty = true;
    }
    position() { return this.column; }
    now() { return (this.pausedAt ?? (this.options.now?.() ?? Date.now())) - this.pausedTime; }
    setPaused(paused) {
      if (paused && this.pausedAt === null) this.pausedAt = this.options.now?.() ?? Date.now();
      else if (!paused && this.pausedAt !== null) { this.pausedTime += (this.options.now?.() ?? Date.now()) - this.pausedAt;this.pausedAt = null; }
    }
    clock() { return Math.floor(this.now() * 60 / 1000); }
    onLine(line,runtime) {
      // Both ordinary and animated input enter through this one routine.
      if (line === 16000) { this.inputStarted = this.now();this.inputPolls = 0; }
      if (line === 8600 && runtime?.program.code[runtime.pc-1].op === 'PRINT') this.clearMessages();
    }
    clearMessages() {
      this.sys(38991);
      this.row=20;this.column=0;this.reverse=false;
    }
    beforeRun(runtime) {
      if (runtime.line !== 8665) return;
      // The disk game saves then RUNs. Browser saves keep the current game open.
      this.clearMessages();
      runtime.jump(runtime.get('CZ') === 0 ? 6125 : 8000);
      return false;
    }
    peek(address) {
      address = Math.floor(address) & 65535;
      if (address === 198) return this.keys.length;
      if (address === 214) return this.row;
      if (address === 211) return this.column;
      if (address === 646) return this.color;
      return this.memory[address];
    }
    poke(address,value) {
      address = Math.floor(address) & 65535;
      value = Math.trunc(value) & 255;
      if (address === 214) this.row = Math.min(24,value);
      else if (address === 211) this.column = Math.min(39,value);
      else if (address === 646) this.color = value & 15;
      else if (address === 198 && value === 0) this.keys = [];
      this.memory[address] = value;
      this.dirty = true;
    }
    sys(address,runtime) {
      address = Math.round(address);
      if (address === 38914) return; // Charset/bank initialization already supplied as assets.
      if (address === 38991) this.memory.fill(32,49952,50152); // Clear five message rows.
      else if (address === 39004 || address === 39043) {
        const base = address === 39004 ? 49151 : 55295;
        for (let y=0;y<20;y++) for (let x=1;x<=22;x++) this.memory[base+y*40+x] = address === 39004 ? 32 : 9;
      } else {
        runtime?.stop();
        this.options.onEnd?.();
      }
      this.dirty = true;
    }
    newline() {
      this.reverse = false;
      this.column = 0;
      this.row++;
      if (this.row > 24) {
        this.memory.copyWithin(49152,49192,50152);
        this.memory.copyWithin(55296,55336,56296);
        this.memory.fill(32,50112,50152);
        this.memory.fill(this.color,56256,56296);
        this.row = 24;
      }
    }
    print(text) {
      text=String(text).replace('<F1> SAVE CHARACTER ON CASSETTE:','<F1> SAVE CHARACTER IN BROWSER:');
      for (const char of String(text)) {
        const byte = char.charCodeAt(0) & 255;
        if (Object.hasOwn(COLORS,byte)) { this.color = COLORS[byte]; continue; }
        if (byte === 147) { this.clear(); continue; }
        if (byte === 19) { this.row = this.column = 0; continue; }
        if (byte === 13 || byte === 10) { this.newline(); continue; }
        if (byte === 17) { this.row = Math.min(24,this.row+1); continue; }
        if (byte === 145) { this.row = Math.max(0,this.row-1); continue; }
        if (byte === 29) { if (++this.column > 39) { this.column=0; this.row=Math.min(24,this.row+1); } continue; }
        if (byte === 157) { if (--this.column < 0) { this.column=39; this.row=Math.max(0,this.row-1); } continue; }
        if (byte === 18) { this.reverse=true; continue; }
        if (byte === 146) { this.reverse=false; continue; }
        if (byte === 20) {
          if (this.column) this.column--;
          this.memory[49152+this.row*40+this.column] = 32;
          continue;
        }
        if (byte === 14 || byte === 142) continue;
        if (byte < 32 || (byte>=128 && byte<160)) continue;
        const cell = this.row*40+this.column;
        this.memory[49152+cell] = petsciiCode(byte) ^ (this.reverse ? 128 : 0);
        this.memory[55296+cell] = this.color;
        if (++this.column >= 40) { this.column=0; this.row++; if (this.row>24) { this.row=24; this.newline(); } }
      }
      this.dirty = true;
      this.options.onPrint?.(text);
    }
    enqueue(key) { if (this.active && this.keys.length < 64) this.keys.push(key); }
    async getKey(runtime) {
      if (!this.keys.length) {
        const timed = this.inputStarted !== null && (runtime?.line === 16002 || runtime?.line === 40005);
        // The original routine polls 400 times. Schedule those polls across a
        // real five-second window, independent of JavaScript execution speed.
        const delay = timed ? Math.max(0,this.inputStarted + (++this.inputPolls)*(this.options.turnMilliseconds ?? 5000)/400 - this.now()) : this.options.keyDelay ?? 6;
        if (delay > 0) await (this.options.sleep ? this.options.sleep(delay) : new Promise(resolve => setTimeout(resolve,delay)));
      }
      return this.keys.shift() || '';
    }
    async input(prompt) {
      this.print(prompt || '');
      let value = '';
      while (this.active) {
        const key = await this.getKey();
        if (key === '\r') { this.print('\r'); return value; }
        if (key === '\x14') { if (value.length) { value=value.slice(0,-1);this.print('\x9d \x9d'); } }
        else if (/^[A-Z0-9 .+\-]$/.test(key) && value.length<60) { value+=key;this.print(key); }
      }
      return value;
    }
    open(channel,device,secondary,name) {
      if (channel === 15) {
        this.channels.set(channel,{tokens:[String(this.error),this.error ? 'FILE NOT FOUND' : 'OK'],cursor:0});
        return;
      }
      const file = String(name).toUpperCase().replace(/^@?0:/,'').split(',')[0];
      const write = /,W$/i.test(name);
      const text = this.files[file];
      this.error = write || text !== undefined ? 0 : 62;
      this.channels.set(channel,{name:file,write,text:'',tokens:Host.fileTokens(text || ''),cursor:0});
    }
    close(channel) {
      const file = this.channels.get(channel);
      if (file?.write && /^[A-Z0-9]{1,30}\.PLR$/.test(file.name)) { this.files[file.name]=file.text;this.persist(); }
      this.channels.delete(channel);
    }
    readFile(channel) { const file=this.channels.get(channel);return file?.tokens[file.cursor++] ?? ''; }
    writeFile(channel,text) { const file=this.channels.get(channel);if(file?.write)file.text+=text; }
    text() {
      const lines=[];
      for(let y=0;y<25;y++) {
        let line='';
        for(let x=0;x<40;x++) { const c=this.memory[49152+y*40+x]&127;line+= c<32?String.fromCharCode(c+64):c<96?String.fromCharCode(c):' '; }
        lines.push(line.trimEnd());
      }
      return lines.join('\n');
    }
    pixels() {
      const mem=this.memory, data=new Uint8ClampedArray(WIDTH*HEIGHT*4);
      function pixel(x,y,color) {
        if(x<0||y<0||x>=WIDTH||y>=HEIGHT)return;
        const offset=(y*WIDTH+x)*4,rgb=RGB[color&15];data[offset]=rgb[0];data[offset+1]=rgb[1];data[offset+2]=rgb[2];data[offset+3]=255;
      }
      const border=mem[53280]&15,background=mem[53281]&15;
      for(let y=0;y<HEIGHT;y++)for(let x=0;x<WIDTH;x++)pixel(x,y,border);
      for(let row=0;row<25;row++)for(let col=0;col<40;col++) {
        const index=row*40+col,code=mem[49152+index],color=mem[55296+index];
        for(let y=0;y<8;y++) { const bits=mem[51200+code*8+y];for(let x=0;x<8;x++)pixel(LEFT+col*8+x,TOP+row*8+y,bits&(128>>x)?color:background); }
      }
      // VIC sprite data is decoded directly to pixels; no emulated chip or CPU.
      for(let i=7;i>=0;i--) {
        const mask=1<<i;if(!(mem[53269]&mask))continue;
        const x0=mem[53248+i*2]+((mem[53264]&mask)?256:0)-24+LEFT;
        const y0=mem[53249+i*2]-50+TOP;
        const base=49152+mem[50168+i]*64,multi=!!(mem[53276]&mask);
        const sx=(mem[53277]&mask)?2:1,sy=(mem[53271]&mask)?2:1;
        for(let y=0;y<21;y++)for(let x=0;x<24;x+=multi?2:1) {
          const byte=mem[base+y*3+(x>>3)],bits=multi?(byte>>(6-(x&7)))&3:(byte>>(7-(x&7)))&1;
          if(!bits)continue;
          const color=multi?[0,mem[53285],mem[53287+i],mem[53286]][bits]:mem[53287+i];
          for(let dy=0;dy<sy;dy++)for(let dx=0;dx<sx*(multi?2:1);dx++)pixel(x0+x*sx+dx,y0+y*sy+dy,color);
        }
      }
      return data;
    }
    stop() { this.active=false;this.keys=[]; }
  }
  const api={Host,WIDTH,HEIGHT,PALETTE,SAVE_KEY,petsciiCode};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.TelengardHost=api;
})(typeof window!=='undefined'?window:globalThis);
