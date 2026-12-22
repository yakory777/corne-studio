import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { hueSat, palettePoint, initPalette } from '../app/renderer/js/zmk-palette.js';
import { hsv, rgbToHex } from '../app/renderer/js/effects.js';
import { buildLeds } from '../app/renderer/js/layout.js';
import { encodeFrame } from '../app/renderer/js/split-rgb.js';
import { tinted } from '../app/renderer/js/paint.js';
import { buildGallery } from '../app/renderer/js/builtin.js';

const html=readFileSync('app/renderer/index.html','utf8');
const make=()=>({
  style:{},dataset:{},children:[],classList:{add(){},remove(){}},
  setAttribute(k,v){this[k]=v},append(...nodes){this.children.push(...nodes)},
  querySelector(){return this.marker??=make()},setPointerCapture(){},
  getBoundingClientRect(){return {left:0,top:0,width:360,height:100}}
});
const nodes=new Map();
const $=q=>{
  assert.ok(html.includes('id="'+q.slice(1)+'"'),q);
  if(!nodes.has(q))nodes.set(q,make());
  return nodes.get(q);
};
globalThis.document={createElement:make};
assert.ok(!html.includes('id="hsbH"'));
for(let hue=0;hue<360;hue++){
  const color=rgbToHex(hsv(hue,1));
  assert.deepEqual(hueSat(color),[hue,100]);
}
assert.deepEqual(hueSat('ffffff',240),[240,0]);
assert.deepEqual(hueSat('#006600'),[120,100]);
assert.deepEqual(palettePoint(1.02,-.1),[359,100]);
assert.equal(hueSat('?'),null);
const sent=[];
const drawGallery=buildGallery($('#fxGallery'),()=>{});
const galleryColor=()=>$('#fxGallery').children[0].children[1].children[0].style.background;
const wait=()=>new Promise(resolve=>setTimeout(resolve,125));
const palette=initPalette({$,send:async cmd=>{sent.push(cmd);return 'OK RGB'},ready:()=>true,drawGallery});
assert.equal($('#zmkPresets').children.length,15);
const oldColor=galleryColor();
palette.sync({fx_h:'212',fx_s:'100',fx_b:'19'});
assert.notEqual(galleryColor(),oldColor);
$('#zmkPresets').children[0].onclick();
$('#zmkPresets').children[10].onclick();
await wait();
assert.deepEqual(sent,['HSB 240 100 19']);
palette.sync({fx_h:'212',fx_s:'100',fx_b:'19'});
assert.equal($('#zmkHex').value,'#0000FF');
const wheel=$('#zmkWheel');
wheel.onpointerdown({button:0,pointerId:1,clientX:240,clientY:20});
wheel.onpointermove({pointerId:1,clientX:315,clientY:0});
wheel.onlostpointercapture();
$('#hsbB').value='35';$('#hsbB').oninput();
$('#zmkSolid').onclick();
await wait();
assert.deepEqual(sent.slice(-2),['EFS 0','HSB 315 100 35']);
$('#zmkHex').value='#00ff00';$('#zmkHex').onchange();
await wait();
assert.equal(sent.at(-1),'HSB 120 100 35');
$('#zmkPresets').children[0].onclick();palette.cancel();
await wait();assert.equal(sent.at(-1),'HSB 120 100 35');

$('#zmkHex').value='#000000';$('#zmkHex').onchange();
await wait();assert.equal(sent.at(-1),'HSB 120 100 0');
$('#zmkPresets').children[0].onclick();await wait();
assert.equal(sent.at(-1),'HSB 0 100 35');
const source=readFileSync('app/renderer/js/app.js','utf8').replace(/\r\n/g,'\n');
function section(a,b){
  const start=source.indexOf(a),end=source.indexOf(b,start);
  assert.ok(start>=0&&end>start,a);return source.slice(start,end);
}
const leds=buildLeds();
const state={layer:0,pressed:new Set(),presses:[],info:{fw:'0.6.1',split_rgb:'1',peer_rgb:'1',rgb_ack:'12'}};
const ops=[],frames=[];
let tick,finish;
const ctx={
  $,state,leds,tinted,encodeFrame,palette,currentTab:'lighting',audio:null,tools:null,demo:null,
  streaming:false,frames:0,walkTimer:null,performance:{now:()=>2000},
  setInterval:cb=>{tick=cb},setTimeout:cb=>{finish=cb;return 1},clearTimeout:()=>{},
  renderFn:()=>[0,0,0],paint:{scope:()=>1},MH:()=> 'L',
  light:{params:{brightness:1,paint:{enabled:true,maps:{1:{R0:'#1234ff'},0:{R0:'#ff0000'}}}}},
  link:{connected:true,write:t=>ops.push(t),request:async t=>ops.push(t),sendFrame:t=>frames.push(t)},
  requireLink:()=>true,stopWalk(){},toast:m=>assert.fail(m)
};
$('#paintScope').selectedOptions=[{textContent:'1'}];
runInNewContext(section('const overlays =','let lastDemoPaint')+
  section('setInterval(async () => {\n  const want =','/** Короткая вспышка'),ctx);
$('#livePaint').checked=false;ctx.liveEdit();await tick();
assert.deepEqual(ops,[]);
$('#livePaint').checked=true;ctx.liveEdit();await tick();await tick();
assert.equal(ops[0],'LED HOST');
assert.equal(frames[0].length,324);
assert.equal(frames[0].slice(162,168),'1234ff');
assert.deepEqual(ctx.computeFrame(false),ctx.computeFrame(true));
ctx.currentTab='overview';await tick();
assert.equal(frames.at(-1).slice(162,168),'ff0000');
ctx.currentTab='lighting';ctx.stopStream();await tick();assert.equal(ops.at(-1),'LED FW');
ctx.testSplit();await tick();await tick();
assert.equal(frames.at(-1),'240000'.repeat(27)+'000024'.repeat(27));
state.info.rgb_ack='16';finish();await tick();
assert.match($('#testResult').textContent,/4/);
assert.equal(ops.at(-1),'LED FW');
console.log('PASS: 360 hues, palette, 15 presets, HEX, stale INFO, live layer routing, two-side test and restore');
