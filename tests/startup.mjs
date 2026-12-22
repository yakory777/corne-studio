// Run the actual app entry point with a minimal DOM, without Electron or a serial port.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as bank from '../app/renderer/js/bank.js';
import * as layout from '../app/renderer/js/layout.js';
import * as effects from '../app/renderer/js/effects.js';
import * as hotkeys from '../app/renderer/js/hotkeys.js';
import { DEFAULT_LAYERS } from '../app/renderer/js/default-keymap.js';
import { buildGallery, names as fxNames } from '../app/renderer/js/builtin.js';
import { initPalette } from '../app/renderer/js/zmk-palette.js';
import { initPaint } from '../app/renderer/js/paint.js';

const html=readFileSync('app/renderer/index.html','utf8');
const source=readFileSync('app/renderer/js/app.js','utf8').replace(/^import .*$/gm,'');
const noop=()=>{};
function element(){
  return {
    children:[],style:{setProperty:noop},dataset:{},classList:{add:noop,toggle:noop,remove:noop},
    value:'',addEventListener:noop,setAttribute:noop,
    append(...items){this.children.push(...items)},
    replaceChildren(...items){this.children=items},
    querySelector:element,getContext:()=>({fillRect:noop,fillText:noop})
  };
}
const ids=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([,id])=>['#'+id,element()]));
const buttons=[...html.matchAll(/<button\b[^>]*\bdata-rgb="([^"]+)"/g)].map(([,rgb])=>({...element(),dataset:{rgb}}));
const all=q=>q==='[data-rgb]'?buttons:ids.has(q)?[ids.get(q)]:[];
globalThis.Option=class {};
globalThis.document={createElement:element,querySelector:q=>all(q)[0]??null,querySelectorAll:all};
const cs={
  store:{get:async()=>({}),set:noop},serial:{onPorts:noop},token:{has:()=>false},
  autostart:()=>false,tray:{onAction:noop,status:noop},onClaude:noop,onNotify:noop
};
const commands=[];
let reachedAutoConnect=false;
const context={
  audio:null,...bank,...layout,...effects,...hotkeys,DEFAULT_LAYERS,fxNames,buildGallery,initPalette,initPaint,
  document,window:{cs,addEventListener:noop},performance,structuredClone,Option,
  navigator:{serial:{addEventListener:noop,getPorts:async()=>{reachedAutoConnect=true;return []}}},
  Link:class extends EventTarget {connected=true;write(){} async request(c){commands.push(c);return 'OK RGB'}},
  renderKeyboard:()=>({setLabel:noop,setIndex:noop,setKeyColor:noop,setClass:noop,
    clearClass:noop,setLed:noop,onKeyClick:noop}),
  initLayers:noop,renderPicker:noop,initStats:noop,initBuild:noop,initTrainer:noop,
  initProfiles:noop,initDuo:noop,initGames:noop,initAchievements:noop,initTools:noop,
  setInterval:noop,clearInterval:noop,requestAnimationFrame:noop
};
await runInNewContext(source,context,{filename:'app/renderer/js/app.js'});
assert.ok(reachedAutoConnect,'init must reach the final autoConnect call');
assert.equal(ids.get('#zmkPresets').children.length,15);
assert.equal(typeof ids.get('#conSend').onclick,'function');
assert.equal(buttons.length,6);
runInNewContext("state.info={fw:'0.6.1',fx_count:'24'}",context);
for(const button of buttons)await button.onclick();
assert.deepEqual(commands,buttons.map(b=>'RGB '+b.dataset.rgb));
assert.doesNotMatch(source,/(?<!\$)\$\([^()\n]*\)\s*\.(?:forEach|map|filter|reduce|some|every|find)\(/);
console.log('PASS: init reached autoConnect, all RGB controls, presets and debug console wired');

ids.get('#bankSlot').value='0';
ids.get('#paintScope').value='all';
assert.equal(ids.get('#bankSave').disabled,true);
runInNewContext("state.info={side:'left',fw:'0.7.0',bank:'-1,-1,-1,-1',fx_count:'24'};refreshBank()",context);
assert.equal(ids.get('#bankSave').disabled,false);
const savedAt=commands.length;
await ids.get('#bankSave').onclick();
assert.equal(commands[savedAt],'LED FW',ids.get('#bankStatus').textContent);
assert.equal(commands.length,savedAt+10);
assert.match(commands.at(-1),/^BANK SAVE 0 255 4000 8$/);
assert.match(ids.get('#bankStatus').textContent,/Обе платы/);
runInNewContext("state.info.bank='255,-1,-1,-1';refreshBank()",context);
assert.equal(ids.get('#bankPlay').disabled,false);
await ids.get('#bankPlay').onclick();
assert.equal(commands.at(-1),'BANK PLAY 0');
runInNewContext("state.info.bank='-1,-1,-1,-1';link.request=async cmd=>{if(cmd.startsWith('BANK SAVE'))throw Error('ERR BANK peer')}",context);
await ids.get('#bankSave').onclick();
assert.match(ids.get('#bankStatus').textContent,/не подтвердила/);
assert.equal(ids.get('#bankSave').disabled,false);
console.log('PASS: save, play and missing peripheral acknowledgement in application UI');
