import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseKeymap,serializeKeymap} from '../app/renderer/js/keymap.js';
import {appendLayer,removeLast,initLayers} from '../app/renderer/js/layer-lab.js';
import {starter} from '../app/renderer/js/starter.js';
import {initPaint,tinted,palettes} from '../app/renderer/js/paint.js';
import {buildLeds} from '../app/renderer/js/layout.js';
import {rotationFor} from '../app/renderer/js/screen-designer.js';
import {initDuo} from '../app/renderer/js/duo.js';
import {TEMPLATES,makePage,renderPage} from '../app/renderer/js/oled.js';
let m=parseKeymap(starter);
const count=m.layers.length;
assert.deepEqual(rotationFor([{onlyLayer:2},{},{onlyLayer:2}],2),[0,2]);
assert.deepEqual(rotationFor([{onlyLayer:2},{},{onlyLayer:2}],1),[1]);
for(const kind of ['blank','copy','Медиа','Навигация','Цифровой блок','КОМПАС / CAD','F1–F12','Монтаж']){
 const next=appendLayer(m,0,kind,'Новый слой');
 const x=parseKeymap(serializeKeymap(next));
 assert.equal(x.layers.length,count+1);
 assert.equal(x.layers.at(-1).bindings.length,42);
 assert.equal(x.layers.at(-1).name,'Новый слой');
 if(kind==='copy')assert.deepEqual(x.layers.at(-1).bindings,m.layers[0].bindings);
 assert.equal(removeLast(x).layers.length,count);
 x.layers[0].bindings[0]='&lt '+count+' TAB';
 assert.throws(()=>removeLast(x));
}
const html=fs.readFileSync('app/renderer/index.html','utf8');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(ids.length,new Set(ids).size);
const ticks=[],events=[];
let clock=2000;
globalThis.setInterval=fn=>ticks.push(fn);
globalThis.performance={now:()=>clock};
globalThis.window={addEventListener(){}};
const fakeCanvas=new Proxy({measureText:s=>({width:String(s).length*6}),getImageData:()=>({data:new Uint8Array(16384)}),createImageData:()=>({data:new Uint8Array(16384)})},{get:(t,k)=>t[k]??(()=>{})});
class Element {
 constructor(id=''){this.id=id;this.children=[];this.style={setProperty(){}};this.dataset={};this.classList={toggle(){},add(){},remove(){}};this.sub={};}
 set innerHTML(v){this.children=Array.from(v.matchAll(/<(?:span|button|input|label)\b/g),()=>new Element());}
 append(...e){this.children.push(...e);}
 appendChild(e){this.append(e);}
 replaceChildren(...e){this.children=e;}
 setAttribute(k,v){this[k]=v;}
 addEventListener(){}
 after(){}
 getContext(){return fakeCanvas;}
 cloneNode(){return new Element();}
 querySelectorAll(q){return q==='[id]'?ids.filter(x=>x.startsWith('sd')).map(x=>this.querySelector('#peer-'+x)):[];}
 querySelector(q){return this.sub[q]??=new Element(q.replace('#peer-',''));}
}
globalThis.document={createElement:()=>new Element()};
globalThis.Option=class{constructor(n,v){this.value=v;}};
const nodes=Object.fromEntries(ids.map(i=>['#'+i,new Element(i)]));
const $=q=>{assert.ok(nodes[q],q);return nodes[q];};
let params={brightness:.5,speed:1};
const kb={}, leds=buildLeds();
initPaint({$,kb:{onKeyClick:f=>kb.click=f},leds,params:()=>params,labels(){},active:()=>0,layers:()=>m.layers,save(){}});
assert.equal($('#paints').children.length,Object.keys(palettes).length);
for(const button of $('#paints').children)button.onclick();
assert.equal(Object.keys(params.paint.maps.all).length,54);
$('#paintScope').onchange({target:{value:'1'}});$('#brush').value='#ff0000';kb.click(0);
assert.deepEqual(tinted(leds[0],0,[0,0,0],params,1,new Set()),[127.5,0,0]);
$('#paintUndo').onclick();assert.ok(!params.paint.maps[1]);
const vars=()=>({time:'12:00',day:'вторник',layer:'BASE',layernum:0,bat:80,_pressed:new Set(),_keys:[],_audio:null,cpu:24,ram:31});
for(const k of Object.keys(TEMPLATES))assert.equal(renderPage(makePage(k),vars(),2).bits.length,512);
const settings={};
const info={fw:'0.6.0',oled2:'1',img:'1',oled_ack:'2'};
const km={model:parseKeymap(starter),cur:0,sel:null,dirty:false};
const responses=['Медиа','Мой слой','37','&lt 3 SPACE'];
const lab=initLayers({$,get:()=>km,render:()=>lab.refresh(),pick:async()=>responses.shift(),toast:s=>{throw Error(s)}});
lab.refresh();
await $('#kmAdd').onclick();
assert.equal(km.model.layers.length,4);
await $('#kmEnter').onclick();
assert.equal(km.model.layers[0].bindings[37],'&lt 3 SPACE');
$('#kmUndo').onclick();assert.notEqual(km.model.layers[0].bindings[37],'&lt 3 SPACE');
$('#kmRedo').onclick();assert.equal(km.model.layers[0].bindings[37],'&lt 3 SPACE');
const ctx={$,settings,saveSettings:p=>Object.assign(settings,p),toast:()=>{},link:{connected:true,write:t=>events.push(t),sendStream:(_,t)=>events.push(t)},side:()=> 'left',info:()=>info,currentTab:()=> 'screen',vars};
const d=initDuo(ctx);
assert.equal($('#duoPairs').children.length,7);
$('#duoPairs').children[0].onclick();
$('#bothOn').onclick();
assert.ok(settings.screenDesign.enabled && settings.secondDesign.enabled);
assert.notEqual(settings.screenDesign.pages.at(-1).name,settings.secondDesign.pages.at(-1).name);
for(let i=0;i<6;i++){clock+=400;ticks.forEach(fn=>fn());}
assert.ok(events.some(e=>/^DISP PEER 160 [0-9a-f]{1024}$/.test(e)),events.join('|').slice(0,100));
assert.ok(events.some(e=>/^DISP IMG [0-9a-f]{1024}$/.test(e)));
$('#copyPage').onclick();
assert.equal(settings.screenDesign.pages.at(-1).name,settings.secondDesign.pages.at(-1).name);
assert.notEqual(settings.screenDesign.pages.at(-1).id,settings.secondDesign.pages.at(-1).id);
$('#bothOff').onclick();assert.ok(events.includes('DISP PEER OFF'));
// The PC can be newer than the controller. Remember the request without
// emitting unsupported commands, then restart automatically on new INFO.
const advance=ms=>{clock+=ms;ticks.forEach(fn=>fn());};
const peerStatus=()=>$('#duo1').querySelector('small').textContent;
const peerFrames=()=>events.filter(e=>e.startsWith('DISP PEER ')).length;
const framesBefore=peerFrames();
ctx.link.connected=false;
$('#bothOn').onclick();
assert.ok(settings.screenDesign.enabled && settings.secondDesign.enabled);
advance(2400);
assert.equal(peerFrames(),framesBefore);
$('#bothOff').onclick();
ctx.link.connected=true;
info.fw='0.5.2';delete info.oled2;delete info.oled_ack;
$('#peerOn').onclick();
assert.equal(settings.screenDesign.enabled,false);
assert.equal(settings.secondDesign.enabled,true);
assert.match($('#peerNote').textContent,/0\.5\.2.*main-left/);
assert.equal($('#peerFirmware').hidden,false);
$('#bothOn').onclick();
assert.ok(settings.screenDesign.enabled && settings.secondDesign.enabled);
advance(2400);
assert.equal(peerFrames(),framesBefore);
Object.assign(info,{fw:'0.6.0',oled2:'1',oled_ack:'12',oled_err:'0',peer_rgb:'1'});
d.resend();advance(1200);
assert.equal(peerFrames(),framesBefore+1);
assert.match(peerStatus(),/Жду/);
info.oled_ack='13';advance(3000);
assert.match(peerStatus(),/Получено кадров · 13/);
$('#peerOn').onclick();
assert.match(peerStatus(),/Жду/);
advance(10000);assert.match(peerStatus(),/Нет подтверждения/);
info.oled_err='13';advance(900);assert.match(peerStatus(),/Ошибка BLE 13/);
info.oled_err='0';info.peer_rgb='0';advance(900);assert.match(peerStatus(),/Нет связи/);
ctx.side=()=> 'right';
$('#bothOff').onclick();assert.match($('#peerOn').textContent,/левый/);
console.log('PASS: offline and old firmware settings, independent peer switch, fresh ACK, timeout and BLE errors');
console.log('PASS: 8 layer variants, 54 LEDs, paint history, '+Object.keys(TEMPLATES).length+' OLED templates, dual routing, page copy, stop');
