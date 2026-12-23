import {isMac,canonicalCombo} from './platform.js';
import {allSets} from './hotkeys.js';
import {encodeFrame} from './split-rgb.js';
import {hexToRgb} from './effects.js';
const singleHotkeys=[
  {id:32,name:'Ctrl',mask:0x11,bits:1,keys:'C V X Z A S F Y P N O W T R B I U H G D'},
  {id:33,name:'Alt',mask:0x44,bits:2,keys:'TAB F4 LEFT RIGHT SPACE'},
  {id:34,name:'Win',mask:0x88,bits:4,keys:'E R D L S TAB LEFT RIGHT UP DOWN'},
  {id:35,name:'Shift',mask:0x22,bits:8,keys:'HOME END LEFT RIGHT UP DOWN TAB DEL INS'}
];
const multiBits=[3,5,9,6,10,12,7,11,13,14,15];
export const HOTKEYS=[...singleHotkeys,...multiBits.map((bits,i)=>({
  id:36+i,bits,mask:singleHotkeys.filter(h=>bits&h.bits).reduce((m,h)=>m|h.mask,0),
  name:[1,8,2,4].filter(b=>bits&b).map(b=>singleHotkeys.find(h=>h.bits===b).name).join('+'),
  keys:'',
}))];
export const hotkeyFromBits=bits=>HOTKEYS.find(h=>h.bits===bits);
export const hotkeyFor=id=>HOTKEYS.find(h=>h.id===id);
export function modifierProfile(mods,available){
  const bits=singleHotkeys.reduce((b,h)=>b|((Number(mods)&h.mask)?h.bits:0),0);
  const weight=v=>v.toString(2).replace(/0/g,'').length;
  return HOTKEYS.filter(h=>available.includes(h.id)&&(bits&h.bits)===h.bits)
    .sort((a,b)=>weight(b.bits)-weight(a.bits)||a.id-b.id)[0]?.id;
}
const normalized=s=>String(s||'').trim().replace(/\s+/g,' ');
const symbols=new Set('EXCL EXCLAMATION AT HASH POUND DLLR DOLLAR PRCNT PERCENT CARET AMPS AMPERSAND ASTRK ASTERISK LPAR RPAR LEFT_PARENTHESIS RIGHT_PARENTHESIS MINUS EQUAL LBKT RBKT LBRC RBRC LEFT_BRACKET RIGHT_BRACKET LEFT_BRACE RIGHT_BRACE BSLH BACKSLASH GRAVE TILDE UNDER UNDERSCORE PLUS PIPE COLON SEMI SEMICOLON SQT SINGLE_QUOTE DQT DOUBLE_QUOTE COMMA DOT PERIOD FSLH SLASH QMARK QUESTION LESS GREATER LT GT KP_PLUS KP_MINUS KP_MULTIPLY KP_DIVIDE KP_DOT KP_EQUAL'.split(' '));
export function bindingKind(binding) {
  const b=normalized(binding);
  if(!b || b==='&trans' || b==='&none')return 'inactive';
  const m=/^&kp\s+(.+)$/.exec(b) || /^&(?:mt|lt)\s+\S+\s+(.+)$/.exec(b);
  if(!m)return 'other';
  const code=m[1].toUpperCase();
  if(/^(?:N|NUMBER_|KP_N|KP_NUMBER_|KP_)[0-9]$/.test(code))return 'digits';
  if(/^F(?:[1-9]|1\d|2[0-4])$/.test(code))return 'function';
  if(symbols.has(code)||/^(?:LS|RS)\((?:N[0-9]|NUMBER_[0-9]|MINUS|EQUAL|LBKT|RBKT|BSLH|GRAVE|SEMI|SQT|COMMA|DOT|FSLH)\)$/.test(code))return 'symbols';
  if(/^(?:LEFT|RIGHT|UP|DOWN|HOME|END|PG_UP|PG_DN|PAGE_UP|PAGE_DOWN|INS|INSERT|DEL|DELETE)$/.test(code))return 'nav';
  return 'other';
}
export function smartKind(layer) {
  const name=String(layer?.name||'').toUpperCase();
  if(/NUMBER|NUMPAD|ЦИФР/.test(name))return 'digits';
  if(/SYMBOL|СИМВОЛ/.test(name))return 'symbols';
  if(/\bF1\b|FUNCTION|ФУНКЦ/.test(name))return 'function';
  const kinds=(layer?.bindings||[]).map(bindingKind);
  for(const kind of ['digits','symbols','function','nav'])
    if(kinds.filter(x=>x===kind).length>=6)return kind;
  return 'changed';
}
export function layerPositions(layers,index,kind='smart') {
  const hotkey=hotkeyFor(index);
  if(hotkey){
    const keys=new Set(isMac()?Object.keys(allSets().macos.combos[canonicalCombo(hotkey.name)]||{}):hotkey.keys.split(' ')),positions=new Set();
    (layers[0]?.bindings||[]).forEach((b,pos)=>{const m=/^&(?:kp|mt\s+\S+|lt\s+\S+)\s+(\S+)$/.exec(normalized(b));if(m&&keys.has(m[1].toUpperCase()))positions.add(pos);});
    return {positions,kind:'hotkeys'};
  }
  const layer=layers[index];
  if(!layer?.bindings)throw Error('Открой актуальную раскладку и выбери слой');
  const resolved=kind==='smart'?smartKind(layer):kind;
  const positions=new Set();
  layer.bindings.forEach((b,pos)=>{
    const type=bindingKind(b);
    if(type==='inactive')return;
    if(resolved==='active'||(resolved==='changed'&&normalized(b)!==normalized(layers[0]?.bindings?.[pos]))||type===resolved)positions.add(pos);
  });
  return {positions,kind:resolved};
}
export function layerProfile({layers,leds,index,kind='smart',color='#28bfff',background='#000000',brightness=40}) {
  if(!Number.isInteger(index)||index<0||(index>=32&&!hotkeyFor(index)))throw Error('Выбери конкретный слой');
  const {positions,kind:resolved}=layerPositions(layers,index,kind);
  if(!positions.size)throw Error('На выбранном слое нет таких клавиш. Измени фильтр или загрузи актуальную раскладку.');
  if(!/^#[\da-f]{6}$/i.test(color)||!/^#[\da-f]{6}$/i.test(background))throw Error('Проверь цвета');
  const scale=Math.min(100,Math.max(1,Number(brightness)||40))/100;
  const fg=hexToRgb(color).map(v=>v*scale),bg=hexToRgb(background).map(v=>v*scale);
  const frames=[encodeFrame(leds,leds.map(l=>positions.has(l.pos)?fg:bg),'L',{r:1,g:1,b:1},true)];
  return {profile:{frames,period:1000,hold:false,layer:index,panels:[null,null],only:false},positions,kind:resolved};
}