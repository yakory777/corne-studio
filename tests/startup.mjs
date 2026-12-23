// Run the actual app entry point with a minimal DOM, without Electron or a serial port.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { initComboEditor, parseCombos } from '../app/renderer/js/combos.js';
import { parseKeymap, serializeKeymap, keyLabel } from '../app/renderer/js/keymap.js';
import { initSlots } from '../app/renderer/js/slot-studio.js';
import * as bank from '../app/renderer/js/bank.js';
import * as layout from '../app/renderer/js/layout.js';
import * as effects from '../app/renderer/js/effects.js';
import * as platform from '../app/renderer/js/platform.js';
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
    append(...items){this.children.push(...items)},appendChild(item){this.children.push(item)},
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
  initComboEditor,parseKeymap,serializeKeymap,keyLabel,initSlots,audio:null,...bank,...layout,...effects,...hotkeys,...platform,DEFAULT_LAYERS,fxNames,buildGallery,initPalette,initPaint,
  document,window:{cs,addEventListener:noop},performance,structuredClone,Option,
  navigator:{serial:{addEventListener:noop,getPorts:async()=>{reachedAutoConnect=true;return []}}},
  Link:class extends EventTarget {connected=true;write(){} async request(c){commands.push(c);return 'OK RGB'}},
  renderKeyboard:el=>({setLabel:noop,setIndex:noop,setKeyColor:noop,setClass:noop,
    clearClass:noop,setLed:noop,onKeyClick:fn=>{el.keyClick=fn;}}),
  initLayers:()=>({mark:noop,refresh:noop}),renderPicker:noop,initStats:noop,initBuild:noop,initTrainer:noop,
  initProfiles:noop,initDuo:noop,initGames:noop,initAchievements:noop,initTools:noop,
  setTimeout:noop,setInterval:noop,clearInterval:noop,requestAnimationFrame:noop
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

const oledCommands=[];
context.track=c=>oledCommands.push(c);
runInNewContext(`
state.info={side:'left',fw:'0.8.0',bank:Array(16).fill(-1).join(','),bmeta:'000000'.repeat(16)};
link.request=async cmd=>{track(cmd);return cmd.startsWith('BANK SAVE')?'OK BANK SAVE 0 1234':'OK BANK';};
refreshBank();
`,context);
const press=q=>ids.get('#'+q).onclick();
const mode=ids.get('#bankMode');
mode.value='none';mode.onchange();
const panel=ids.get('#slotPanels').children[1].children[2];
panel.value='wave';panel.onchange();
await press('bankSave');
assert.equal(oledCommands[0],'BANK FRAME 0 '+'0'.repeat(324));
assert.equal(oledCommands.at(-1),'BANK SAVE 0 255 1000 1 0 6');
assert.ok(!oledCommands.some(s=>s.startsWith('LED ')));
runInNewContext("state.info.bank='255,'+Array(15).fill(-1).join(',');state.info.bmeta='611234'+'000000'.repeat(15);refreshBank()",context);
await press('bankPlay');
assert.equal(oledCommands.at(-1),'BANK PLAY 0');
assert.ok(!oledCommands.includes('LED FW'));
await press('librarySave');
assert.equal(ids.get('#librarySize').textContent,'1');
await press('bankCopy');
assert.equal(ids.get('#bankSlot').value,'1');
await press('movieCreate');
await press('movieCopy');
assert.equal(ids.get('#movieFrames').children.length,2);
ids.get('#moviePreset').onchange({target:{value:'pulse'}});
assert.equal(ids.get('#movieFrames').children.length,8);
await press('bankSave');
assert.equal(oledCommands.at(-1),'BANK SAVE 1 255 1600 8 0 2');
assert.equal(oledCommands.filter(s=>s==='LED FW').length,1);
globalThis.window=context.window;
context.window.confirm=()=>true;
ids.get('#bankSlot').value='0';
await press('bankDelete');
assert.equal(oledCommands.at(-1),'BANK DELETE 0');
console.log('PASS: independent OLED-only mode, saved copy, timeline editing, combined save and delete');

const scoped=[];
context.trackLayer=c=>scoped.push(c);
runInNewContext(`
state.info={side:'left',fw:'0.8.1',bank:'255,'+Array(15).fill(-1).join(','),bmeta:'011111'+'000000'.repeat(15),blayers:'ffff0000'.repeat(16)};
link.request=async cmd=>{trackLayer(cmd);return cmd.startsWith('BANK SAVE')?'OK BANK SAVE 0 '+(cmd.split(' ')[3]==='1'?'2222':'3333'):'OK BANK';};
refreshBank();
`,context);
ids.get('#bankSlot').value='0';
ids.get('#bankName').value='Multi';
ids.get('#paintScope').value='1';
mode.value='movie';
ids.get('#moviePreset').onchange({target:{value:'pulse'}});
await press('bankSave');
assert.equal(scoped.at(-1),'BANK SAVE 0 1 1600 8');
assert.ok(!scoped.some(c=>c.startsWith('BANK OLED')));
runInNewContext("state.info.blayers='00012222'+'ffff0000'.repeat(15);refreshBank()",context);
ids.get('#paintScope').value='2';
ids.get('#moviePreset').onchange({target:{value:'ping'}});
await press('bankSave');
assert.equal(scoped.at(-1),'BANK SAVE 0 2 1600 8 1 0');
runInNewContext("state.info.blayers='0001222200023333'+'ffff0000'.repeat(14);refreshBank()",context);
const variants=runInNewContext("settings.slotCopies.L0.layers",context);
assert.equal(variants[1].profile.layer,1);
assert.equal(variants[2].profile.layer,2);
assert.notDeepEqual(variants[1].profile.frames,variants[2].profile.frames);
assert.ok(ids.get('#bankLayerList').children.length>=3);
console.log('PASS: saving two distinct layers into one logical slot preserves both copies and OLED');

const auto=[];context.trackAuto=c=>auto.push(c);
runInNewContext(`
state.info={side:'left',fw:'0.8.2',bank:Array(16).fill(-1).join(','),bmeta:'000000'.repeat(16),blayers:'ffff0000'.repeat(16)};
link.request=async cmd=>{trackAuto(cmd);return cmd.startsWith('BANK SAVE')?'OK BANK SAVE 0 1234':'OK BANK';};
refreshBank();
`,context);
ids.get('#bankSlot').value='0';
ids.get('#layerAutoTarget').value='1';
ids.get('#layerAutoKind').value='digits';
ids.get('#layerAutoColor').value='#28bfff';
ids.get('#layerAutoBg').value='#000000';
ids.get('#layerAutoBright').value='40';
await press('layerAutoSave');
assert.equal(auto[0],'LED FW',ids.get('#bankStatus').textContent);
assert.equal(auto.filter(c=>c.startsWith('BANK SAVE')).length,2);
assert.match(auto.find(c=>c.startsWith('BANK SAVE')), /^BANK SAVE 0 255 /);
assert.equal(auto.at(-1),'BANK SAVE 0 1 1000 1');
assert.equal(ids.get('#bankFollow').checked,true);
assert.equal(ids.get('#livePaint').checked,false);
console.log('PASS: auto NUMBER profile saves base and overlay in same slot and returns control to firmware');

const manual=[];context.trackManual=c=>manual.push(c);
runInNewContext(`
state.info={side:'left',fw:'0.8.3',hotkeys:'1',mods:'0',slot:'0',bank:'255,'+Array(15).fill(-1).join(','),bmeta:'011234'+'000000'.repeat(15),blayers:'00011234'+'ffff0000'.repeat(15)};
link.request=async cmd=>{trackManual(cmd);return cmd.startsWith('BANK SAVE')?'OK BANK SAVE 0 4321':'OK BANK';};
refreshBank();
`,context);
await press('lightCustomTab');
assert.equal(ids.get('#lightReadyPane').hidden,true);
assert.equal(ids.get('#lightCustomPane').hidden,false);
ids.get('#layerAutoTarget').value='1';ids.get('#layerAutoTarget').onchange();
await press('paintClear');
ids.get('#brush').value='#ff0000';ids.get('#lightKb').keyClick(1);
ids.get('#brush').value='#00ff00';ids.get('#lightKb').keyClick(10);
let custom=runInNewContext("slotStudio.colors()",context);
const geom=layout.buildLeds(),ledAt=pos=>geom.findIndex(l=>l.pos===pos);
assert.deepEqual([...custom[ledAt(1)]],[255,0,0]);
assert.deepEqual([...custom[ledAt(10)]],[0,255,0]);
await press('paintUndo');
custom=runInNewContext("slotStudio.colors()",context);
assert.deepEqual([...custom[ledAt(10)]],[0,0,0]);
ids.get('#brush').value='#0000ff';ids.get('#lightKb').keyClick(10);
ids.get('#layerAutoTarget').value='2';ids.get('#layerAutoTarget').onchange();
ids.get('#brush').value='#fefefe';ids.get('#lightKb').keyClick(2);
ids.get('#layerAutoTarget').value='1';ids.get('#layerAutoTarget').onchange();
custom=runInNewContext("slotStudio.colors()",context);
assert.deepEqual([...custom[ledAt(1)]],[255,0,0]);assert.deepEqual([...custom[ledAt(10)]],[0,0,255]);
await press('layerAutoSave');
assert.equal(manual.at(-1),'BANK SAVE 0 1 1000 1');
const stored=runInNewContext("settings.slotCopies.L0.layers[1].profile.frames[0]",context);
const slice=pos=>{const l=geom[ledAt(pos)],i=(l.index+(l.half==='R'?27:0))*6;return stored.slice(i,i+6)};
assert.equal(slice(1),'ff0000');assert.equal(slice(10),'0000ff');
assert.equal(ids.get('#bankFollow').checked,true);
ids.get('#hotkeyChoices').children[0].onclick();
assert.equal(ids.get('#layerAutoTarget').value,'32');
assert.equal(ids.get('#paintScope').value,'32');
ids.get('#brush').value='#aa5500';ids.get('#lightKb').keyClick(26);
await press('layerAutoSave');
assert.equal(manual.at(-1),'BANK SAVE 0 32 1000 1');
runInNewContext("state.info.blayers='0001432100204321'+'ffff0000'.repeat(14);state.info.mods='1';refreshBank()",context);
assert.equal(runInNewContext("slotStudio.shownLayer()",context),32);
runInNewContext("state.info.mods='0';refreshBank()",context);
assert.equal(runInNewContext("slotStudio.shownLayer()",context),0);
await press('lightReadyTab');
assert.equal(ids.get('#lightReadyPane').hidden,false);
assert.equal(ids.get('#lightCustomPane').hidden,true);
console.log('PASS: simple two-tab UI, direct brush, erase/undo, independent drafts, exact saved RGB, modifier record and return to normal');

const combos=[];context.trackCombo=c=>combos.push(c);
runInNewContext(`
state.info={side:'left',fw:'0.8.4',hotkeys:'2',mods:'0',slot:'0',bank:'255,'+Array(15).fill(-1).join(','),bmeta:'011234'+'000000'.repeat(15),blayers:'0001432100204321'+'ffff0000'.repeat(14)};
link.request=async cmd=>{trackCombo(cmd);return cmd.startsWith('BANK SAVE')?'OK BANK SAVE 0 4321':'OK BANK';};
refreshBank();
`,context);
await press('lightCustomTab');
ids.get('#hkCtrl').checked=true;ids.get('#hkShift').checked=true;
ids.get('#hkAlt').checked=false;ids.get('#hkWin').checked=false;
ids.get('#hkKey').value=String(DEFAULT_LAYERS[0].bindings.indexOf('&kp S'));
ids.get('#brush').value='#ffee00';await press('hkAdd');
assert.equal(ids.get('#layerAutoTarget').value,'38'); // Ctrl+Shift
assert.equal(ids.get('#paintScope').value,'38');
const sPos=DEFAULT_LAYERS[0].bindings.indexOf('&kp S');
let chord=runInNewContext("slotStudio.colors()",context);
assert.deepEqual([...chord[ledAt(sPos)]],[255,238,0]);
ids.get('#hkKey').value=String(DEFAULT_LAYERS[0].bindings.indexOf('&kp C'));
ids.get('#brush').value='#ff00aa';await press('hkAdd');
chord=runInNewContext("slotStudio.colors()",context);
assert.deepEqual([...chord[ledAt(sPos)]],[255,238,0]);
assert.deepEqual([...chord[ledAt(DEFAULT_LAYERS[0].bindings.indexOf('&kp C'))]],[255,0,170]);
await press('layerAutoSave');
assert.equal(combos.at(-1),'BANK SAVE 0 38 1000 1');
runInNewContext("state.info.blayers='000143210020432100264321'+'ffff0000'.repeat(13);state.info.mods='3';refreshBank()",context);
assert.equal(runInNewContext("slotStudio.shownLayer()",context),38);
runInNewContext("state.info.mods='1';refreshBank()",context);
assert.equal(runInNewContext("slotStudio.shownLayer()",context),32);
await press('hkDrop');
assert.equal(combos.at(-1),'BANK DROP 0 38');
console.log('PASS: add keys to Ctrl+Shift profile, preserve colors, save and select most specific chord, delete only chord');
context.comboSource=readFileSync('config/corne.keymap','utf8');
runInNewContext("state.keymap={model:parseKeymap(comboSource),cur:0,sel:null,dirty:false};comboEditor.refresh()",context);
await press("layerViewCombos");assert.equal(ids.get("#comboFold").hidden,false);assert.equal(ids.get("#layerKeyPane").hidden,true);
ids.get('#comboKb').keyClick(1);ids.get('#comboKb').keyClick(2);ids.get('#comboBinding').value='&kp ESC';ids.get('#comboTimeout').value='50';ids.get('#comboLayer').value='0';
await press('comboApply');
const mapped=runInNewContext("serializeKeymap(state.keymap.model)",context);
const addedCombo=parseCombos(mapped).items.find(c=>c.binding==='&kp ESC'&&c.positions.join(',')==='1,2');
assert.ok(addedCombo);
assert.deepEqual(addedCombo.layers,[0]);
console.log('PASS: app combo editor generates Q+W → Escape scoped to QWERTY');
ids.get('#targetOS').value='macos';
ids.get('#targetOS').onchange();
assert.equal(ids.get('#hkWinLabel').textContent,'⌘ Cmd');
assert.equal(ids.get('#hkAltLabel').textContent,'⌥ Option');
assert.equal(ids.get('#hkSetTag').textContent,'macOS');
ids.get('#targetOS').value='windows';
ids.get('#targetOS').onchange();
assert.equal(ids.get('#hkWinLabel').textContent,'Win');
console.log('PASS: target platform switch in running app');
