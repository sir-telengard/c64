/* Browser-native execution of the recovered Telengard BASIC rules.
 * No 6510 CPU, ROM, disk drive, or emulator is involved. Hardware operations
 * are explicit host callbacks. Inputs are the locally recovered BASIC lines.
 */
(function (root) {
  'use strict';
  const WORDS = ('RESTORE RETURN GOSUB INPUT# PRINT# INPUT PRINT VERIFY CLOSE CLEAR DIM READ DATA DEF NEXT STEP THEN STOP POKE PEEK OPEN SAVE LOAD CONT LIST WAIT GOTO RUN FOR LET REM END GET NEW CLR CMD SYS TAB SPC TO FN IF ON NOT AND OR SGN INT ABS USR FRE POS SQR RND LOG EXP COS SIN TAN ATN LEN STR$ VAL ASC CHR$ LEFT$ RIGHT$ MID$ GO').split(' ').sort((a,b)=>b.length-a.length);
  const FUNCTIONS = new Set('SGN INT ABS USR FRE POS SQR RND LOG EXP COS SIN TAN ATN PEEK LEN STR$ VAL ASC CHR$ LEFT$ RIGHT$ MID$ TAB SPC'.split(' '));
  const PRECEDENCE = { OR:1, AND:2, '=':4, '<':4, '>':4, '<=':4, '>=':4, '<>':4, '><':4, '=>':4, '=<':4, '+':5, '-':5, '*':6, '/':6, '^':8 };
  const petscii = text => text.replace(/\{([0-9a-f]{2})\}/gi, (_,h)=>String.fromCharCode(parseInt(h,16)));
  const variable = name => { const m = name.match(/^([A-Z][A-Z0-9]*)([$%]?)$/); if(!m)throw new Error('BAD VARIABLE '+name);return m[1].slice(0,2)+m[2]; };
  function number(value) {
    if (!Number.isFinite(value)) throw new Error('ILLEGAL QUANTITY');
    if (value === 0) return 0;
    const exponent = Math.floor(Math.log2(Math.abs(value)));
    if(exponent < -128)return 0;
    if(exponent > 126)throw new Error('OVERFLOW');
    const scale = 2 ** (31-exponent);
    return Math.sign(value)*Math.round(Math.abs(value)*scale)/scale;
  }
  function lex(source) {
    const tokens=[];let i=0;
    while(i<source.length){
      const c=source[i];if(/\s/.test(c)){i++;continue;}
      if(c==='"') {let value='';i++;while(i<source.length&&source[i]!=='"')value+=source[i++];if(source[i]==='"')i++;tokens.push({type:'string',value:petscii(value)});continue;}
      if(/[0-9.]/.test(c)) {const match=source.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?/);if(!match)throw new Error('BAD NUMBER '+source.slice(i));tokens.push({type:'number',value:Number(match[0])});i+=match[0].length;continue;}
      if(/[A-Z]/.test(c)){
        const word=WORDS.find(w=>source.startsWith(w,i));
        if(word){
          i+=word.length;tokens.push({type:'word',value:word});
          if(word==='REM')break;
          if(word==='DATA'){
            let value='',quoted=false;
            while(i<source.length){const d=source[i];if(d==='"')quoted=!quoted;if(d===':'&&!quoted)break;value+=d;i++;}
            tokens.push({type:'data',value});
          }
          continue;
        }
        let name=c;i++;
        while(i<source.length&&/[A-Z0-9]/.test(source[i])&&!WORDS.some(w=>source.startsWith(w,i)))name+=source[i++];
        if(source[i]==='$'||source[i]==='%')name+=source[i++];
        tokens.push({type:'variable',value:variable(name)});continue;
      }
      const pair=source.slice(i,i+2);
      if(['<=','>=','<>','><','=>','=<'].includes(pair)){tokens.push({type:'symbol',value:pair});i+=2;continue;}
      if('+-*/^=<>(),:;#'.includes(c)){tokens.push({type:'symbol',value:c});i++;continue;}
      throw new Error('UNEXPECTED CHARACTER '+c);
    }
    tokens.push({type:'end',value:null});return tokens;
  }
  class Parser {
    constructor(tokens){this.tokens=tokens;this.at=0;}
    peek(value){const token=this.tokens[this.at];return value===undefined?token:(token.type==='word'||token.type==='symbol')&&token.value===value;}
    take(value){const t=this.tokens[this.at];if(value!==undefined&&t.value!==value)throw new Error('EXPECTED '+value+', GOT '+t.value);this.at++;return t;}
    accept(value){if(this.peek(value)){this.at++;return true;}return false;}
    expression(min=0){
      let left;const t=this.take();
      if(t.type==='number'||t.type==='string')left={type:'literal',value:t.value};
      else if(t.value==='+'||t.value==='-'||t.value==='NOT')left={type:'unary',operator:t.value,value:this.expression(t.value==='NOT'?3:7)};
      else if(t.value==='('){left=this.expression();this.take(')');}
      else if(t.value==='FN'){const name=this.take().value;this.take('(');const argument=this.expression();this.take(')');left={type:'fn',name,argument};}
      else if(FUNCTIONS.has(t.value)){
        this.take('(');const args=[];if(!this.peek(')')){do{args.push(this.expression());}while(this.accept(','));}this.take(')');left={type:'call',name:t.value,args};
      } else if(t.type==='variable')left=this.reference(t.value);
      else throw new Error('EXPECTED EXPRESSION, GOT '+t.value);
      while((this.peek().type==='word'||this.peek().type==='symbol')&&PRECEDENCE[this.peek().value]!==undefined&&PRECEDENCE[this.peek().value]>=min){const op=this.take().value;left={type:'binary',operator:op,left,right:this.expression(PRECEDENCE[op]+1)};}
      return left;
    }
    reference(name){const indices=[];if(this.accept('(')){do{indices.push(this.expression());}while(this.accept(','));this.take(')');}return {type:'variable',name,indices};}
    target(){const t=this.take();if(t.type!=='variable')throw new Error('EXPECTED VARIABLE');return this.reference(t.value);}
    expressions(){const values=[];do{values.push(this.expression());}while(this.accept(','));return values;}
    print(){const pieces=[];while(!this.peek(':')&&this.peek().type!=='end'){if(this.peek(';')||this.peek(','))pieces.push(this.take().value);else pieces.push(this.expression());}return pieces;}
    statement(){
      const token=this.take(), op=token.value;
      if(token.type==='variable'){this.at--;const target=this.target();this.take('=');return {op:'LET',target,value:this.expression()};}
      switch(op){
      case 'LET':{const target=this.target();this.take('=');return {op,target,value:this.expression()};}
      case 'IF':{const test=this.expression();if(this.accept('GOTO'))return {op,test,target:this.expression()};this.take('THEN');if(this.peek().type==='number')return {op,test,target:this.expression()};return {op,test};}
      case 'FOR':{const target=this.target();this.take('=');const start=this.expression();this.take('TO');const end=this.expression();const step=this.accept('STEP')?this.expression():{type:'literal',value:1};return {op,target,start,end,step};}
      case 'NEXT':{const targets=[];if(this.peek().type==='variable'){do{targets.push(this.target());}while(this.accept(','));}return {op,targets};}
      case 'ON':{const value=this.expression();let kind=this.take().value;if(kind==='GO'){this.take('TO');kind='GOTO';}if(!['GOTO','GOSUB'].includes(kind))throw new Error('EXPECTED GOTO/GOSUB');return {op,value,kind,targets:this.expressions()};}
      case 'GO':this.take('TO');return {op:'GOTO',target:this.expression()};
      case 'GOTO':case 'GOSUB':return {op,target:this.expression()};
      case 'RETURN':case 'END':case 'STOP':case 'CLR':case 'RESTORE':case 'NEW':case 'REM':return {op};
      case 'RUN':return {op,target:this.peek().type==='end'||this.peek(':')?null:this.expression()};
      case 'PRINT':return {op,pieces:this.print()};
      case 'PRINT#':{const channel=this.expression();this.take(',');return {op,channel,pieces:this.print()};}
      case 'INPUT':{
        let prompt='? ';if(this.peek().type==='string'){prompt=this.take().value;this.take(';');prompt+='? ';}
        const targets=[];do{targets.push(this.target());}while(this.accept(','));return {op,prompt,targets};
      }
      case 'INPUT#':{const channel=this.expression();this.take(',');const targets=[];do{targets.push(this.target());}while(this.accept(','));return {op,channel,targets};}
      case 'GET':{let channel=null;if(this.accept('#')){channel=this.expression();this.take(',');}const targets=[];do{targets.push(this.target());}while(this.accept(','));return {op,channel,targets};}
      case 'DIM':{const targets=[];do{targets.push(this.target());}while(this.accept(','));return {op,targets};}
      case 'READ':{const targets=[];do{targets.push(this.target());}while(this.accept(','));return {op,targets};}
      case 'DATA':return {op,source:this.take().value};
      case 'DEF':{this.take('FN');const name=this.take().value;this.take('(');const argument=this.take().value;this.take(')');this.take('=');return {op,name,argument,value:this.expression()};}
      case 'POKE':{const address=this.expression();this.take(',');return {op,address,value:this.expression()};}
      case 'SYS':return {op,address:this.expression()};
      case 'OPEN':return {op,args:this.expressions()};
      case 'CLOSE':return {op,channel:this.expression()};
      case 'LOAD':case 'SAVE':case 'VERIFY':return {op,args:this.expressions()};
      default:throw new Error('UNSUPPORTED STATEMENT '+op);
      }
    }
    line(){const out=[];while(this.peek().type!=='end'){if(this.accept(':'))continue;out.push(this.statement());if(this.peek().type==='end')break;if(!this.accept(':')&&out[out.length-1].op!=='IF')throw new Error('EXPECTED COLON, GOT '+this.peek().value);}return out;}
  }
  function csv(text){const out=[];let part='',quoted=false;for(const c of text){if(c==='"')quoted=!quoted;else if((c===','||c==='\r'||c==='\n')&&!quoted){out.push(part.trim());part='';}else part+=c;}if(part||!out.length)out.push(part.trim());return out;}
  function compile(lines){
    if(typeof lines==='string')lines=lines.split(/\r?\n/).filter(Boolean).map(line=>{const m=line.match(/^(\d+)\s?(.*)$/);if(!m)throw new Error('MISSING LINE NUMBER');return {line:+m[1],text:m[2]};});
    const code=[],lineMap=new Map(),data=[];
    for(const line of [...lines].sort((a,b)=>a.line-b.line)){
      lineMap.set(line.line,code.length);
      try{
        const statements=new Parser(lex(line.text)).line();
        for(const statement of statements){statement.line=line.line;code.push(statement);if(statement.op==='DATA')data.push(...csv(petscii(statement.source)));}
      }catch(error){throw new Error(`BASIC ${line.line}: ${error.message}`,{cause:error});}
    }
    for(let i=0;i<code.length;i++){let end=i+1;while(end<code.length&&code[end].line===code[i].line)end++;code[i].nextLine=end;}
    return {code,lineMap,data};
  }
  class TelengardBasic {
    constructor(lines,host={}){this.program=compile(lines);this.host=host;this.memory=new Uint8Array(65536);this.stopped=false;this.running=false;this.pc=0;this.clear();}
    clear(){
      this.variables=new Map();this.arrays=new Map();this.functions=new Map();this.stack=[];this.loops=[];this.dataAt=0;
      // CLR and RUN clear BASIC variables; they do not reset the machine's
      // jiffy clock or random generator. Start native sessions at the host's
      // current tick so the original RND(-TI*SC) seed varies between visits.
      if(this.timerBase===undefined){this.timerBase=this.clock();this.timerOffset=this.host.initialTicks??this.timerBase%5184000;}
      if(this.lastRandom===undefined)this.lastRandom=.5;
      if(this.seed===undefined)this.seed=1;
    }
    clock(){return this.host.clock?this.host.clock():Date.now()*.06;}
    get(name,indices=[]){
      name=variable(name);
      if(indices.length){let array=this.arrays.get(name);if(!array){array={dimensions:indices.map(()=>10),values:new Map()};this.arrays.set(name,array);}const key=this.arrayKey(array,indices);return array.values.get(key)??(name.endsWith('$')?'':0);}
      if(name==='TI')return Math.floor(this.clock()-this.timerBase+this.timerOffset)%5184000;
      if(name==='TI$'){const seconds=Math.floor(this.get('TI')/60);return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(x=>String(x).padStart(2,'0')).join('');}
      if(name==='ST')return this.host.status?.()??0;
      return this.variables.get(name)??(name.endsWith('$')?'':0);
    }
    set(name,value,indices=[]){
      name=variable(name);
      if(name.endsWith('$')){if(typeof value!=='string')throw new Error('TYPE MISMATCH');if(value.length>255)throw new Error('STRING TOO LONG');}
      else {if(typeof value!=='number')throw new Error('TYPE MISMATCH');value=this.round(value);if(name.endsWith('%')){value=Math.trunc(value);if(value < -32768||value>32767)throw new Error('OVERFLOW');}}
      if(indices.length){let array=this.arrays.get(name);if(!array){array={dimensions:indices.map(()=>10),values:new Map()};this.arrays.set(name,array);}array.values.set(this.arrayKey(array,indices),value);}
      else if(name==='TI$'){if(!/^\d{6}$/.test(value))throw new Error('ILLEGAL QUANTITY');this.timerBase=this.clock();this.timerOffset=(Number(value.slice(0,2))*3600+Number(value.slice(2,4))*60+Number(value.slice(4,6)))*60;}
      else this.variables.set(name,value);
      return value;
    }
    arrayKey(array,indices){if(array.dimensions.length!==indices.length)throw new Error('BAD SUBSCRIPT');return indices.map((x,i)=>{x=Math.trunc(x);if(x<0||x>array.dimensions[i])throw new Error('BAD SUBSCRIPT');return x;}).join(',');}
    round(x){return this.host.number?this.host.number(x):number(x);}
    value(node){
      switch(node.type){
      case 'literal':return typeof node.value==='number'?this.round(node.value):node.value;
      case 'variable':return this.get(node.name,node.indices.map(x=>this.value(x)));
      case 'unary':{const x=this.value(node.value);if(node.operator==='NOT')return ~Math.trunc(x);return node.operator==='-'?this.round(-x):x;}
      case 'binary':{
        const a=this.value(node.left),b=this.value(node.right),both=typeof a===typeof b;
        switch(node.operator){
        case '+':if(!both)throw new Error('TYPE MISMATCH');return typeof a==='string'?a+b:this.round(a+b);
        case '-':return this.round(a-b);case '*':return this.round(a*b);case '/':if(!b)throw new Error('DIVISION BY ZERO');return this.round(a/b);case '^':return this.round(a**b);
        case 'AND':return Math.trunc(a)&Math.trunc(b);case 'OR':return Math.trunc(a)|Math.trunc(b);
        case '=':return both&&a===b?-1:0;case '<>':case '><':return !both||a!==b?-1:0;
        case '<':return a<b?-1:0;case '>':return a>b?-1:0;case '<=':case '=<':return a<=b?-1:0;case '>=':case '=>':return a>=b?-1:0;
        }break;
      }
      case 'fn':{
        const fn=this.functions.get(node.name);if(!fn)throw new Error('UNDEF FN');const argument=this.value(node.argument),had=this.variables.has(fn.argument),old=this.variables.get(fn.argument);this.set(fn.argument,argument);let result;try{result=this.value(fn.value);}finally{if(had)this.variables.set(fn.argument,old);else this.variables.delete(fn.argument);}return result;
      }
      case 'call':return this.call(node.name,node.args.map(x=>this.value(x)));
      }
      throw new Error('BAD EXPRESSION');
    }
    call(name,args){
      const [a,b,c]=args;
      switch(name){
      case 'INT':return Math.floor(a);case 'ABS':return Math.abs(a);case 'SGN':return Math.sign(a);case 'SQR':return this.round(Math.sqrt(a));case 'LOG':return this.round(Math.log(a));case 'EXP':return this.round(Math.exp(a));case 'COS':return this.round(Math.cos(a));case 'SIN':return this.round(Math.sin(a));case 'TAN':return this.round(Math.tan(a));case 'ATN':return this.round(Math.atan(a));
      case 'LEN':return a.length;case 'ASC':if(!a.length)throw new Error('ILLEGAL QUANTITY');return a.charCodeAt(0);case 'CHR$':if(a<0||a>255)throw new Error('ILLEGAL QUANTITY');return String.fromCharCode(Math.trunc(a));
      case 'VAL':return this.round(parseFloat(a)||0);case 'STR$':return this.formatNumber(a,false);case 'LEFT$':return a.slice(0,Math.max(0,Math.trunc(b)));case 'RIGHT$':return b<=0?'':a.slice(-Math.trunc(b));case 'MID$':if(b<1)throw new Error('ILLEGAL QUANTITY');return a.slice(Math.trunc(b)-1,c===undefined?undefined:Math.trunc(b)-1+Math.max(0,Math.trunc(c)));
      case 'PEEK':return this.peek(a);case 'POS':return this.host.position?.()??this.column??0;case 'FRE':return 30000;
      case 'TAB':return {tab:Math.max(0,Math.trunc(a))};case 'SPC':return {space:Math.max(0,Math.trunc(a))};
      case 'RND':if(a===0)return this.lastRandom;if(a<0)this.seed=(Math.abs(Math.trunc(a*1000000))>>>0)||1;this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.lastRandom=this.round(this.host.random?this.host.random():this.seed/4294967296);
      case 'USR':return this.host.usr?this.host.usr(a,this):0;
      }
      throw new Error('UNKNOWN FUNCTION '+name);
    }
    peek(address){address=Math.trunc(address);if(address<0||address>65535)throw new Error('ILLEGAL QUANTITY');const result=this.host.peek?.(address,this);return result===undefined?this.memory[address]:result;}
    poke(address,value){address=Math.trunc(address);value=Math.trunc(value);if(address<0||address>65535||value<0||value>255)throw new Error('ILLEGAL QUANTITY');this.memory[address]=value;this.host.poke?.(address,value,this);}
    assign(target,value){return this.set(target.name,value,target.indices.map(x=>this.value(x)));}
    jump(line){line=Math.trunc(line);if(!this.program.lineMap.has(line))throw new Error('UNDEF STATEMENT '+line);this.pc=this.program.lineMap.get(line);}
    formatNumber(value,trailing=true){let text=Number(value.toPrecision(9)).toString().toUpperCase();if(text.startsWith('0.'))text=text.slice(1);if(text.startsWith('-0.'))text='-'+text.slice(2);return (value<0?'':' ')+text+(trailing?' ':'');}
    async print(pieces,channel){
      let output='';let column=this.host.position?.()??this.column??0;
      for(const piece of pieces){
        if(piece===';')continue;
        if(piece===','){const spaces=10-column%10;output+=' '.repeat(spaces);column+=spaces;continue;}
        const value=this.value(piece);let text;
        if(value&&typeof value==='object'){if(value.tab!==undefined){if(value.tab<column){output+='\r';column=0;}text=(channel===undefined?'\x1d':' ').repeat(Math.max(0,value.tab-column));}else text=' '.repeat(value.space);}
        else text=typeof value==='number'?this.formatNumber(value):value;
        output+=text;for(const c of text){const byte=c.charCodeAt(0);if(byte===13||byte===10||byte===19||byte===147)column=0;else if(byte===157)column=(column+39)%40;else if(byte===29||byte>=32&&!(byte>=128&&byte<160))column=(column+1)%40;}
      }
      if(!pieces.length||![';',','].includes(pieces[pieces.length-1])){output+='\r';column=0;}
      this.column=column;
      if(channel!==undefined)await this.host.writeFile?.(channel,output,this);else await this.host.print?.(output,this);
    }
    stop(){this.stopped=true;}
    snapshot({retryStatement=false}={}){
      return JSON.parse(JSON.stringify({version:1,pc:this.pc-(retryStatement?1:0),line:this.line,variables:[...this.variables],arrays:[...this.arrays].map(([name,array])=>[name,{dimensions:array.dimensions,values:[...array.values]}]),functions:[...this.functions],stack:this.stack,loops:this.loops,dataAt:this.dataAt,ticks:this.get('TI'),seed:this.seed,lastRandom:this.lastRandom,column:this.column,memory:Array.from(this.memory)}));
    }
    restore(snapshot){
      if(snapshot.version!==1||!Number.isInteger(snapshot.pc)||snapshot.pc<0||snapshot.pc>this.program.code.length||!Array.isArray(snapshot.memory)||snapshot.memory.length!==65536)throw new Error('INVALID CHECKPOINT');
      this.pc=snapshot.pc;this.line=snapshot.line;this.variables=new Map(snapshot.variables);this.arrays=new Map(snapshot.arrays.map(([name,array])=>[name,{dimensions:array.dimensions,values:new Map(array.values)}]));this.functions=new Map(snapshot.functions);this.stack=structuredClone(snapshot.stack);this.loops=structuredClone(snapshot.loops);this.dataAt=snapshot.dataAt;this.timerBase=this.clock();this.timerOffset=snapshot.ticks;this.seed=snapshot.seed;this.lastRandom=snapshot.lastRandom;this.column=snapshot.column;this.memory.set(snapshot.memory);this.stopped=false;return this;
    }
    async run(startLine){
      if(this.running)throw new Error('ALREADY RUNNING');this.running=true;this.stopped=false;if(startLine!==undefined)this.jump(startLine);let quantum=0;
      try{
        while(!this.stopped&&this.pc<this.program.code.length){
          const statement=this.program.code[this.pc++];this.line=statement.line;
          this.host.onLine?.(statement.line,this);
          await this.execute(statement);
          if(++quantum>=(this.host.quantum??1000)){quantum=0;if(this.host.yield)await this.host.yield(this);else await new Promise(resolve=>setTimeout(resolve,0));}
        }
      }catch(error){error.message=`${error.message} IN ${this.line}`;throw error;}finally{this.running=false;}
      return this;
    }
    async execute(s){
      const v=n=>this.value(n);
      switch(s.op){
      case 'LET':this.assign(s.target,v(s.value));break;
      case 'IF':if(!v(s.test))this.pc=s.nextLine;else if(s.target)this.jump(v(s.target));break;
      case 'GOTO':this.jump(v(s.target));break;
      case 'GOSUB':this.stack.push({pc:this.pc,loopDepth:this.loops.length});this.jump(v(s.target));break;
      case 'RETURN':{if(!this.stack.length)throw new Error('RETURN WITHOUT GOSUB');const frame=this.stack.pop();this.pc=frame.pc;this.loops.length=frame.loopDepth;break;}
      case 'ON':{const index=Math.trunc(v(s.value));if(index<1||index>s.targets.length)break;if(s.kind==='GOSUB')this.stack.push({pc:this.pc,loopDepth:this.loops.length});this.jump(v(s.targets[index-1]));break;}
      case 'FOR':{
        const name=s.target.name,start=v(s.start),end=v(s.end),step=v(s.step);this.assign(s.target,start);
        const scope=this.stack.length?this.stack[this.stack.length-1].loopDepth:0;
        const existing=this.loops.findIndex((loop,i)=>i>=scope&&loop.name===name);if(existing>=0)this.loops.splice(existing);
        this.loops.push({name,target:s.target,end,step,pc:this.pc});break;
      }
      case 'NEXT':{
        const targets=s.targets.length?s.targets:[null];
        for(const target of targets){let index=this.loops.length-1;if(target)while(index>=0&&this.loops[index].name!==target.name)index--;if(index<0)throw new Error('NEXT WITHOUT FOR');this.loops.splice(index+1);const loop=this.loops[index];const current=this.assign(loop.target,this.get(loop.name)+loop.step);if(loop.step>=0?current<=loop.end:current>=loop.end){this.pc=loop.pc;break;}this.loops.pop();}break;
      }
      case 'PRINT':await this.print(s.pieces);break;
      case 'PRINT#':await this.print(s.pieces,v(s.channel));break;
      case 'GET':for(const target of s.targets){const key=s.channel?await this.host.getFileKey?.(v(s.channel),this):await this.host.getKey?.(this);this.assign(target,target.name.endsWith('$')?(key??''):Number(key)||0);}break;
      case 'INPUT':{
        const response=await this.host.input?.(s.prompt,this);if(this.stopped)break;const values=Array.isArray(response)?response:csv(String(response??''));for(let i=0;i<s.targets.length;i++){const target=s.targets[i],value=values[i]??'';this.assign(target,target.name.endsWith('$')?String(value):Number(value)||0);}break;
      }
      case 'INPUT#':for(const target of s.targets){const value=await this.host.readFile?.(v(s.channel),this);this.assign(target,target.name.endsWith('$')?String(value??''):Number(value)||0);}break;
      case 'DIM':for(const target of s.targets){if(this.arrays.has(target.name))throw new Error('REDIMD ARRAY');this.arrays.set(target.name,{dimensions:target.indices.map(x=>Math.trunc(v(x))),values:new Map()});}break;
      case 'READ':for(const target of s.targets){if(this.dataAt>=this.program.data.length)throw new Error('OUT OF DATA');const value=this.program.data[this.dataAt++];this.assign(target,target.name.endsWith('$')?value:Number(value)||0);}break;
      case 'RESTORE':this.dataAt=0;break;
      case 'DEF':this.functions.set(s.name,s);break;
      case 'POKE':this.poke(v(s.address),v(s.value));break;
      case 'SYS':await this.host.sys?.(Math.trunc(v(s.address)),this);break;
      case 'OPEN':await this.host.open?.(...s.args.map(v),this);break;
      case 'CLOSE':await this.host.close?.(v(s.channel),this);break;
      case 'LOAD':case 'SAVE':case 'VERIFY':if(this.host[s.op.toLowerCase()])await this.host[s.op.toLowerCase()](...s.args.map(v),this);else throw new Error('UNSUPPORTED '+s.op);break;
      case 'CLR':this.clear();break;
      case 'RUN':{if(await this.host.beforeRun?.(this)===false)break;const start=s.target?v(s.target):undefined;this.clear();this.pc=0;if(start!==undefined)this.jump(start);this.host.onRestart?.(this);break;}
      case 'NEW':case 'END':case 'STOP':this.stopped=true;break;
      case 'REM':case 'DATA':break;
      default:throw new Error('UNSUPPORTED STATEMENT '+s.op);
      }
    }
  }
  TelengardBasic.compile=compile;TelengardBasic.number=number;TelengardBasic.cbmFloat=number;TelengardBasic.lex=lex;
  if(typeof module!=='undefined'&&module.exports)module.exports=TelengardBasic;
  root.TelengardBasic=TelengardBasic;
})(typeof globalThis!=='undefined'?globalThis:this);
