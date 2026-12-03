(function () {
  'use strict';
  let active=false,starting=false,host,runtime,shell,canvas,context,frame,callbacks;
  let assets,lines,keyboard,message,transcript,paused=false,pauseButton,generation=0;
  let audio,voices=[],muted=true,lastText='',lastAnnounce=0;
  const keyMap={Enter:'\r',Backspace:'\x14',Delete:'\x14',ArrowUp:'W',ArrowDown:'X',ArrowLeft:'A',ArrowRight:'D',F1:'\x85',F3:'\x86',F5:'\x87',F7:'\x88'};
  const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;};
  function tell(text) { message.textContent=text; }
  function button(label,action) { const b=el('button','',label);b.type='button';b.addEventListener('click',event=>{action(event);if(active&&label!=='Keyboard'&&label!=='Import')canvas.focus({preventScroll:true});});return b; }
  function enqueue(key) { if(host&&!paused)host.enqueue(key); }
  function setPaused(value) {
    paused=value;host?.setPaused(value);pauseButton.textContent=value?'Resume':'Pause';
    if(value){tell('Paused.');silence();}else tell('W X A D: move · F: fight · C: cast · H: help');
  }
  function setup() {
    if(shell)return;
    shell=el('section','telengard-shell');shell.hidden=true;shell.setAttribute('aria-label','Telengard');
    const display=el('div','telengard-display');
    canvas=el('canvas');canvas.width=TelengardHost.WIDTH;canvas.height=TelengardHost.HEIGHT;canvas.tabIndex=0;canvas.setAttribute('aria-label','Telengard game screen. Use W X A D to move, F to fight, C to cast, H for help.');context=canvas.getContext('2d');
    display.appendChild(canvas);
    transcript=el('pre','telengard-transcript');transcript.setAttribute('aria-label','Game screen text');
    const actions=el('nav','telengard-actions');actions.setAttribute('aria-label','Game controls');
    pauseButton=button('Pause',()=>setPaused(!paused));
    actions.append(
      button('BASIC',leave),
      pauseButton,
      button('Sound off',event=>{muted=!muted;event.currentTarget.textContent=muted?'Sound off':'Sound on';if(!muted)enableAudio();else silence();}),
      button('Save F1',()=>enqueue('\x85')),
      button('Export',exportCharacters),button('Import',()=>picker.click())
    );
    const picker=el('input');picker.type='file';picker.accept='.json,application/json';picker.hidden=true;
    picker.addEventListener('change',async()=>{
      const file=picker.files?.[0],targetHost=host,ticket=generation;picker.value='';if(!file)return;
      try {
        if(file.size>2000000)throw new Error('Character backup is too large.');
        const backup=JSON.parse(await file.text());
        if(!active||host!==targetHost||ticket!==generation)return;
        if(backup.format!=='telengard-characters'||backup.version!==1)throw new Error('Choose a Telengard character backup.');
        const imported=TelengardHost.Host.validateFiles(backup.files);
        const merged=TelengardHost.Host.validateFiles({...host.files,...imported});
        host.files=merged;host.persist();tell('Characters imported. Choose R at the title screen to read a character.');
      } catch(error){if(active&&host===targetHost&&ticket===generation)tell('Import failed: '+error.message);}
    });
    const touch=el('nav','telengard-touch');touch.setAttribute('aria-label','Game keyboard');
    for(const [label,key] of [['N','W'],['W','A'],['S','X'],['E','D'],['Stay','S'],['Fight','F'],['Cast','C'],['Evade','E'],['Enter','\r'],['Help','H']])touch.appendChild(button(label,()=>enqueue(key)));
    touch.appendChild(button('Keyboard',()=>keyboard.focus({preventScroll:true})));
    keyboard=el('textarea','telengard-keyboard');keyboard.setAttribute('aria-label','Telengard keyboard input');keyboard.setAttribute('autocapitalize','characters');keyboard.setAttribute('autocomplete','off');keyboard.setAttribute('spellcheck','false');keyboard.value=' ';
    keyboard.addEventListener('input',event=>{
      if(event.isComposing)return;
      const value=keyboard.value.startsWith(' ')?keyboard.value.slice(1):keyboard.value;
      keyboard.value=' ';
      for(const c of value.toUpperCase())enqueue(c==='\n'?'\r':c);
    });
    keyboard.addEventListener('compositionend',()=>keyboard.dispatchEvent(new Event('input')));
    keyboard.addEventListener('beforeinput',event=>{if(event.inputType==='deleteContentBackward'){event.preventDefault();enqueue('\x14');}});
    keyboard.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key==='Backspace'){event.preventDefault();event.stopPropagation();enqueue(keyMap[event.key]);}});
    message=el('p','telengard-status','');message.setAttribute('role','status');
    shell.append(display,actions,touch,keyboard,picker,message,transcript);
    document.querySelector('.screen').appendChild(shell);
    canvas.addEventListener('click',()=>canvas.focus({preventScroll:true}));
  }
  function exportCharacters() {
    const files=host.files;
    if(!Object.keys(files).length){tell('No stored characters yet. Use F1 at the dungeon prompt to save your character first.');return;}
    const url=URL.createObjectURL(new Blob([JSON.stringify({format:'telengard-characters',version:1,files},null,2)],{type:'application/json'}));
    const a=el('a');a.href=url;a.download='telengard-characters.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    tell('Character backup downloaded.');
  }
  function enableAudio() {
    if(!audio) {
      const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;
      audio=new Audio();
      for(let i=0;i<3;i++){
        const oscillator=audio.createOscillator(),gain=audio.createGain();
        oscillator.type='triangle';gain.gain.value=0;oscillator.connect(gain);gain.connect(audio.destination);oscillator.start();voices.push({oscillator,gain});
      }
    }
    audio.resume().catch(()=>{});
  }
  function silence(){for(const voice of voices)voice.gain.gain.value=0;}
  function sound() {
    if(!audio||muted||paused||!host)return;
    for(let i=0;i<3;i++){
      const base=54272+i*7,mem=host.memory,voice=voices[i],control=mem[base+4];
      const frequency=(mem[base]+256*mem[base+1])*985248/16777216;
      const type=control&64?'square':control&32?'sawtooth':'triangle';
      if(voice.oscillator.type!==type)voice.oscillator.type=type;
      voice.oscillator.frequency.setTargetAtTime(Math.max(1,Math.min(16000,frequency)),audio.currentTime,.008);
      voice.gain.gain.setTargetAtTime((control&1)?(mem[54296]&15)/15*.025:0,audio.currentTime,.025);
    }
  }
  function draw(time) {
    if(!active)return;
    if(host?.dirty){context.putImageData(new ImageData(host.pixels(),TelengardHost.WIDTH,TelengardHost.HEIGHT),0,0);host.dirty=false;}
    if(host&&time-lastAnnounce>300){const text=host.text();if(text!==lastText){transcript.textContent=text;lastText=text;}lastAnnounce=time;}
    sound();frame=requestAnimationFrame(draw);
  }
  function leave() {
    if(!active)return;
    active=false;starting=false;paused=false;generation++;runtime?.stop();host?.stop();silence();cancelAnimationFrame(frame);
    if(shell)shell.hidden=true;
    document.body.classList.remove('telengard-active');
    callbacks?.onExit?.();
  }
  async function boot(options={}) {
    if(active)return;
    active=starting=true;callbacks=options;const ticket=++generation;setup();pauseButton.textContent='Pause';
    options.output?.('SEARCHING FOR TELENGARD');
    try {
      if(!assets||!lines){
        const result=await Promise.all(['assets.json','game.json'].map(async name=>{
          const response=await fetch('telengard/'+name+'?v=native-1');if(!response.ok)throw new Error(name+' HTTP '+response.status);return response.json();
        }));[assets,lines]=result;
      }
      if(!active||ticket!==generation)return;
      options.output?.('FOUND TELENGARD');options.output?.('LOADING');
      let storage;try{storage=window.localStorage;}catch(_){}
      host=new TelengardHost.Host(assets,{storage,onSave:()=>tell(host.storageIssue||runtime.get('NM$')+' saved in this browser. You can keep playing. R at the title restores your saved character.'),onEnd:leave});
      host.random=Math.random;
      const originalYield=async()=>{while(paused&&active)await new Promise(r=>setTimeout(r,50));await new Promise(r=>setTimeout(r,4));};
      host.yield=originalYield;
      const originalKey=host.getKey.bind(host);host.getKey=async machine=>{while(paused&&active)await new Promise(r=>setTimeout(r,50));const key=await originalKey(machine);while(paused&&active)await new Promise(r=>setTimeout(r,50));return key;};
      runtime=new TelengardBasic(lines,host);
      host.runtime=runtime;
      shell.hidden=false;document.body.classList.add('telengard-active');
      starting=false;lastText='';lastAnnounce=0;
      tell('S: new character · R: read stored character · Enter: accept stats · Esc: return to BASIC');
      if(host.storageIssue)tell(host.storageIssue);
      canvas.focus({preventScroll:true});frame=requestAnimationFrame(draw);
      await runtime.run();
    } catch(error) {
      if(active&&ticket===generation){console.error('Telengard:',error);if(starting){leave();options.output?.('?TELENGARD LOAD ERROR: '+error.message);}else tell('Game stopped: '+error.message+'. Return to BASIC to restart.');}
    }
  }
  document.addEventListener('keydown',event=>{
    if(!active)return;
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();leave();return;}
    if(event.target===keyboard)return;
    if(event.key==='Tab'||event.target?.closest?.('button,input,textarea'))return;
    const key=keyMap[event.key]||(event.key.length===1?event.key.toUpperCase():null);
    if(key){event.preventDefault();event.stopImmediatePropagation();if(!starting)enqueue(key);}
  },true);
  // A direct /telengard/ link arrives here without leaving the site's monitor.
  window.Telengard={boot,get active(){return active;}};
  document.addEventListener('visibilitychange',()=>{if(active&&!starting&&document.hidden)setPaused(true);});
  window.addEventListener('pagehide',()=>{runtime?.stop();host?.stop();silence();});
})();
