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

const {slotMeta}=await import('../app/renderer/js/bank.js');
const {clipPreset,blank,paintMovie,frameColors,panelPreset,toDevice}=await import('../app/renderer/js/slot-media.js');
const {keyLabel}=await import('../app/renderer/js/keymap.js');
const slots=Array(16).fill(-1);slots[15]=255;
assert.deepEqual(readSlots({bank:slots.join(',')}),slots);
assert.deepEqual(slotMeta({bmeta:'000000'.repeat(15)+'71beef'},15),{count:1,mask:7,crc:'beef'});
assert.equal(keyLabel('&csrgb 240 15'),'Слот 16');
const f=paintMovie(blank,{L0:'#ff0000',R0:'#00ff00'});
const anim={frames:[blank,f],layer:255,period:1000,panels:[panelPreset('scan'),panelPreset('wave')]};
assert.equal(new Set(clipPreset('wave',base.leds).frames).size,8);
const led=[{half:'L',index:0}];
assert.deepEqual(frameColors(anim,led,250),[[128,0,0]]);
assert.deepEqual(frameColors({...anim,hold:true},led,250),[[0,0,0]]);
const wire=toDevice(anim,base.leds,'R');
assert.equal(wire.frames[1].slice(0,6),'00ff00');
assert.equal(wire.panels[0],anim.panels[1]);
const log=[];
const device={request:async c=>{log.push(c);return 'OK BANK SAVE 15 beef';}};
assert.equal(await writeBank(device,15,wire,()=>{},16),'beef');
assert.equal(log.length,19);
assert.match(log[2],/^BANK OLED 0 0 1200 [0-9a-f]{256}$/);
assert.equal(log.at(-1),'BANK SAVE 15 255 1000 2 0 3');
await writeBank(device,15,{...wire,only:true,frames:[blank],panels:[null,wire.panels[1]]},()=>{},16);
assert.equal(log.at(-1),'BANK SAVE 15 255 1000 1 0 6');
await assert.rejects(writeBank(device,15,wire,()=>{},4));
console.log('PASS: 16 slots, independent OLED, both roles, animated keys and direct bindings');

const {decodePanel}=await import('../app/renderer/js/slot-media.js');
const decoded=[];let closed=0;
globalThis.document={createElement:()=>({getContext:()=>({
  drawImage(){},fillRect(){},getImageData(){return {data:new Uint8Array(64*16*4).fill(decoded.at(-1)%4?255:0)};}
})})};
globalThis.ImageDecoder=class {
  tracks={ready:Promise.resolve(),selectedTrack:{frameCount:16}};
  async decode({frameIndex}){
    decoded.push(frameIndex);
    return {image:{duration:100000,displayWidth:128,displayHeight:32,close(){closed++;}}};
  }
  close(){closed++;}
};
const movie=await decodePanel({size:100,type:'image/gif',arrayBuffer:async()=>new ArrayBuffer(100)});
assert.deepEqual(decoded,[0,2,4,6,8,10,12,14]);
assert.equal(movie.period,1600);
assert.equal(movie.frames[0],'0'.repeat(256));
assert.equal(movie.frames[1],'f'.repeat(256));
assert.equal(closed,9);
console.log('PASS: mocked GIF decoder, frame sampling, bit packing and resource cleanup');
const {layerEntries}=await import('../app/renderer/js/bank.js');
assert.deepEqual(layerEntries({blayers:'0001abcd0101dcba'+'ffff0000'.repeat(14)}).map(v=>[v.slot,v.layer,v.crc]),[[0,1,'abcd'],[1,1,'dcba']]);
assert.equal(layerEntries({fw:'0.8.0'}),null);
const general=captureBank({...base,context:{...base.context,layer:2},id:'solid',main:'L',mode:'still'});
const actual=captureBank({...base,context:{...base.context,layer:0},id:'solid',main:'L',mode:'still'});
assert.deepEqual(general,actual);
console.log('PASS: shared layer numbers are isolated by slot; general capture ignores the active layer');
