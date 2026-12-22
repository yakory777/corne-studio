import assert from 'node:assert/strict';
import { captureBank, readSlots, writeBank } from '../app/renderer/js/bank.js';
import { EFFECTS, DEFAULT_PARAMS } from '../app/renderer/js/effects.js';
import { buildLeds } from '../app/renderer/js/layout.js';
import { Link, parseInfo } from '../app/renderer/js/serial.js';

const base={leds:buildLeds(),scope:'all',mode:'auto',cal:{r:1,g:1,b:1},now:10,
  context:{layer:0,pressed:new Set(),presses:[],audio:{bands:Array(14).fill(0.5),level:0.3}},
  params:{...DEFAULT_PARAMS,brightness:1,paint:{enabled:true,maps:{all:{L0:'#223344'},2:{R0:'#fedcba'}}}}};
for(const main of ['L','R'])for(const id of Object.keys(EFFECTS)){
  const profile=captureBank({...base,main,id,scope:'2'});
  assert.equal(profile.layer,2);
  assert.ok([1,8].includes(profile.frames.length));
  if(EFFECTS[id].audio||EFFECTS[id].reactive)assert.equal(profile.frames.length,1);
  for(const frame of profile.frames) {
    assert.match(frame,/^[0-9a-f]{324}$/);
    assert.equal(frame.slice(0,6),main==='L'?'223344':'fedcba');
    assert.equal(frame.slice(162,168),main==='L'?'fedcba':'223344');
  }
}
const data=captureBank({...base,id:'rainbow',main:'L'});
assert.equal(data.layer,255);
assert.equal(data.period,4000);
assert.equal(new Set(data.frames).size,8);
assert.equal(captureBank({...base,id:'rainbow',main:'L',mode:'still'}).frames[0],data.frames[0]);
assert.deepEqual(readSlots(parseInfo('INFO fw=0.7.0 bank=-1,2,255,1 slot=1 layer_name=TEST')),[-1,2,255,1]);
assert.equal(readSlots({fw:'0.6.1'}),null);
assert.equal(readSlots({bank:'1,2,255,32'}),null);

const link=new Link(),sent=[];
let fail=false;
link.write=async cmd=>{
  sent.push(cmd);
  queueMicrotask(()=>link.onLine(cmd.startsWith('BANK SAVE')?
    (fail?'ERR BANK peer':'OK BANK SAVE 2'):'OK BANK'));
};
await writeBank(link,2,data,()=>{});
assert.deepEqual(sent.slice(0,8),data.frames.map((f,i)=>'BANK FRAME '+i+' '+f));
assert.equal(sent[8],'BANK SAVE 2 255 4000 8');
fail=true;
await assert.rejects(writeBank(link,2,data,()=>{}),/ERR BANK peer/);
assert.equal(link.waiters.length,0);
await assert.rejects(writeBank(link,2,{...data,frames:data.frames.slice(0,7)},()=>{}));
assert.equal(sent.length,18);
console.log('PASS: offline slots, both main sides, capture, layer colors, ACK and failure');
