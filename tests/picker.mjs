import assert from 'node:assert/strict';
import {setTargetPlatform} from '../app/renderer/js/platform.js';
import {renderPicker,searchEntries,pickerEntries,isModifierTarget} from '../app/renderer/js/picker.js';
import {parseKeymap,serializeKeymap,keyLabel} from '../app/renderer/js/keymap.js';
import {saveCombo,parseCombos} from '../app/renderer/js/combos.js';
import {readFileSync} from 'node:fs';

class Element {
  constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.checked=false;this.attrs={};this.classList={add:()=>{}};}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(name,value){this.attrs[name]=value;}
}
globalThis.document={createElement:tag=>new Element(tag)};
const find=(node,txt)=>{if(node.textContent===txt)return node;for(const c of node.children){const found=find(c,txt);if(found)return found;}};
const select=(node,label)=>{const b=find(node,label);assert.ok(b,label);b.onclick?b.onclick():null;};
const namedClick=(grid,label)=>{const b=grid.children.find(n=>n.children[0]?.textContent===label);assert.ok(b,label);b.onclick();};
const root=new Element(),selected=[];
const layers=parseKeymap(readFileSync('config/corne.keymap','utf8')).layers;
setTargetPlatform('windows');
const picker=renderPicker(root,{getLayers:()=>layers,onPick:v=>selected.push(v)});
const [header,cats,groups,mods,explain,grid]=root.children;
assert.ok(find(cats,'⌘ macOS'),'macOS category visible independent of actual OS');
select(cats,'⌘ macOS');
assert.equal(find(groups,'Клавиши').attrs['aria-pressed'],'true');
namedClick(grid,'⌘ Command · левая');
assert.equal(selected.at(-1),'&kp LGUI');
namedClick(grid,'⌥ Option · правая');
assert.equal(selected.at(-1),'&kp RALT');
select(groups,'Редактирование');namedClick(grid,'Копировать');
assert.equal(selected.at(-1),'&kp LG(C)');
assert.equal(keyLabel(selected.at(-1),layers,'macos'),'⌘ Cmd+C');
// Own combination via the Mac-specific action builder.
select(groups,'Своё сочетание');
const shift=mods.children[2].children[0],cmd=mods.children[4].children[0];
shift.checked=true;shift.onchange();cmd.checked=true;cmd.onchange();
select(grid,'⇧+⌘ Cmd+S');assert.equal(selected.at(-1),'&kp LS(LG(S))');
// Ready-made actions are not modified accidentally.
select(groups,'Система и окна');namedClick(grid,'Spotlight');
assert.equal(selected.at(-1),'&kp LG(SPACE)');
// Search independent of category, matches descriptions and supports Cyrillic.
header.children[1].value='снимок области';header.children[1].oninput();
namedClick(grid,'Снимок области');assert.equal(selected.at(-1),'&kp LG(LS(N4))');
assert.ok(searchEntries(pickerEntries('mac',layers),'mission control').some(x=>x.binding==='&kp LC(UP)'));
assert.equal(isModifierTarget('&kp C_VOL_UP'),false);
assert.equal(isModifierTarget('&kp LGUI'),false);
assert.equal(isModifierTarget('&kp A'),true);
// Switching OS opens Mac palette automatically, resets stale modifiers.
header.children[1].value='';setTargetPlatform('macos');picker.redraw();
assert.equal(find(cats,'⌘ macOS').attrs['aria-pressed'],'true');
assert.equal(cmd.checked,false);
assert.equal(shift.checked,false);
// Combo uses the same palette and output is valid ZMK in serialized source.
const comboRoot=new Element();
let comboBinding='';
renderPicker(comboRoot,{getLayers:()=>layers,onPick:b=>comboBinding=b,mode:'combo'});
select(comboRoot.children[2],'Система и окна');namedClick(comboRoot.children[5],'Spotlight');
assert.equal(comboBinding,'&kp LG(SPACE)');
const model=parseKeymap(readFileSync('config/corne.keymap','utf8'));
const result=saveCombo(model,{positions:[1,2],binding:comboBinding,timeout:50,layers:[0]});
assert.ok(parseCombos(serializeKeymap(result)).items.some(c=>c.binding===comboBinding));
assert.deepEqual(result.layers.map(l=>l.bindings),model.layers.map(l=>l.bindings));
console.log('PASS: Mac category on Windows, left/right modifier assignment, named shortcuts, custom Cmd+Shift, search, OS switching and combo output');
