import {MAC_SHORTCUTS,isMac,formatShortcut,getTargetPlatform} from './platform.js';
import {MAC_ACTION_GROUPS} from './mac-actions.js';
// Палитра клавиш для редактора слоёв: клик по кнопке — привязка для выбранной клавиши.
import { keyLabel } from './keymap.js';

const kp = (list) => list.map((k) => `&kp ${k}`);
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export const CATEGORIES = [
  { id:'shortcuts',name:'Комбинации',items:()=>kp(isMac()?MAC_SHORTCUTS:['LC(C)','LC(V)','LC(X)','LC(Z)','LC(LS(Z))','LC(S)','LC(A)','LC(F)','LC(W)','LC(T)','LC(LS(T))','LC(TAB)','LA(TAB)','LA(F4)','LG(D)','LG(E)','LG(L)','LG(LS(S))','LC(LS(ESC))']) },
  { id:'dual',name:'Тап / удержание',items:layers=>['&mt LCTRL ESC','&mt LSHFT SPACE','&mt LALT TAB','&mt LGUI RET',...layers.flatMap((l,i)=>['&lt '+i+' SPACE','&lt '+i+' RET','&lt '+i+' BSPC'])] },
  { id: 'letters', name: 'Буквы', items: () => kp(LETTERS) },
  { id: 'nums', name: 'Цифры и F', items: () => kp(['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N0', ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`)]) },
  { id: 'sym', name: 'Символы', items: () => kp(['MINUS', 'EQUAL', 'LBKT', 'RBKT', 'BSLH', 'SEMI', 'SQT', 'GRAVE', 'COMMA', 'DOT', 'FSLH', 'EXCL', 'AT', 'HASH', 'DOLLAR', 'PRCNT', 'CARET', 'AMPS', 'STAR', 'LPAR', 'RPAR', 'UNDER', 'PLUS', 'LBRC', 'RBRC', 'PIPE', 'COLON', 'DQT', 'LT', 'GT', 'QMARK', 'TILDE']) },
  { id: 'ctl', name: 'Управление', items: () => kp(['ESC', 'TAB', 'SPACE', 'RET', 'BSPC', 'DEL', 'CAPS', 'INS', 'PSCRN', 'LSHFT', 'RSHFT', 'LCTRL', 'RCTRL', 'LALT', 'RALT', 'LGUI', 'RGUI']) },
  { id: 'nav', name: 'Навигация', items: () => kp(['LEFT', 'DOWN', 'UP', 'RIGHT', 'HOME', 'END', 'PG_UP', 'PG_DN']) },
  { id:'keypad',name:'Цифровой блок',items:()=>kp([...Array.from({length:10},(_,i)=>'KP_N'+i),'KP_PLUS','KP_MINUS','KP_MULTIPLY','KP_DIVIDE','KP_DOT','KP_EQUAL','KP_ENTER','KP_CLEAR','KP_NUMLOCK']) },
  { id: 'media', name: 'Медиа', items: () => kp(['C_VOL_UP', 'C_VOL_DN', 'C_MUTE', 'C_PP', 'C_NEXT', 'C_PREV', 'C_BRI_UP', 'C_BRI_DN','C_STOP','C_EJECT']) },
  {
    id: 'layers', name: 'Слои',
    items: (layers) => layers.flatMap((l, i) => [`&mo ${i}`, `&tog ${i}`, `&to ${i}`]),
  },
  {
    id: 'sys', name: 'Bluetooth и система',
    items: () => [
      ...[0, 1, 2, 3, 4].map((i) => `&bt BT_SEL ${i}`), '&bt BT_CLR', '&bt BT_NXT', '&bt BT_PRV',
      '&out OUT_USB', '&out OUT_BLE', '&out OUT_TOG', '&bootloader', '&sys_reset',
    ],
  },
  {
    id: 'rgb', name: 'Подсветка',
    items: () => ['RGB_TOG', 'RGB_ON', 'RGB_OFF', 'RGB_EFF', 'RGB_EFR', 'RGB_HUI', 'RGB_HUD', 'RGB_SAI', 'RGB_SAD', 'RGB_BRI', 'RGB_BRD', 'RGB_SPI', 'RGB_SPD'].map((c) => `&csrgb ${c}`),
  },
  { id: 'slots', name: 'Слоты', items: () => Array.from({length:16},(_,i)=>'&csrgb 240 '+i) },
  { id: 'snip', name: 'Сниппеты', items: () => Array.from({ length: 12 }, (_, i) => `&kp F${13 + i}`) },
  { id: 'special', name: 'Особые', items: () => ['&trans', '&none', '&caps_word', '&key_repeat'] },
];

const TIPS = {
  '&trans': 'прозрачная — берёт клавишу с нижнего слоя', '&none': 'ничего не делает',
  '&caps_word': 'Caps до конца слова', '&key_repeat': 'повторить последнюю клавишу',
  '&bootloader': 'режим прошивки этой половины', '&sys_reset': 'перезагрузка',
  '&out OUT_USB': 'печатать по USB', '&out OUT_BLE': 'печатать по Bluetooth', '&out OUT_TOG': 'переключить USB/BT',
  '&bt BT_CLR': 'забыть текущее Bluetooth-устройство',
};

/** Добавляет модификаторы: &kp A + [LC, LS] → &kp LC(LS(A)) */
export function withMods(binding, mods) {
  if (!mods.length || !binding.startsWith('&kp ')) return binding;
  let k = binding.slice(4);
  for (const m of [...mods].reverse()) k = `${m}(${k})`;
  return `&kp ${k}`;
}

/** Нужные #include для использованных поведений. */
export function ensureIncludes(text) {
  const need = [
    ['&kp ', 'dt-bindings/zmk/keys.h'],
    ['&bt ', 'dt-bindings/zmk/bt.h'],
    ['&csrgb ', 'dt-bindings/zmk/rgb.h'],
    ['&rgb_ug ', 'dt-bindings/zmk/rgb.h'],
    ['&out ', 'dt-bindings/zmk/outputs.h'],
  ];
  if (text.includes('&csrgb ') && !/\bcsrgb\s*:/.test(text)) {
    text = text.replaceAll('&csrgb ', '&rgb_ug ');
  }
  const add = need.filter(([b, h]) => text.includes(b) && !text.includes(`<${h}>`)).map(([, h]) => `#include <${h}>`);
  if (!add.length) return text;
  const idx = text.indexOf('#include <behaviors.dtsi>');
  if (idx >= 0) {
    const end = text.indexOf('\n', idx) + 1;
    return text.slice(0, end) + add.join('\n') + '\n' + text.slice(end);
  }
  return add.join('\n') + '\n' + text;
}

// A ready-made shortcut is a complete action, not an extra modifier target.
// The modifier builder operates only on plain standard keyboard HID keys.
export function isModifierTarget(binding){
  return /^&kp [A-Z][A-Z0-9_]*$/.test(binding)&&!/^&kp (?:C_|[LR](?:GUI|CTRL|ALT|SHFT|SHIFT)$)/.test(binding);
}
export function pickerEntries(category,layers=[],os=getTargetPlatform()){
  if(category==='mac')return MAC_ACTION_GROUPS.flatMap(g=>g.items.map(a=>({...a,group:g.name,groupId:g.id,os:'macos'})));
  const c=CATEGORIES.find(c=>c.id===category);
  if(!c)return [];
  return c.items(layers).map(binding=>({binding,label:keyLabel(binding,layers,os),group:c.name,groupId:c.id,note:TIPS[binding]||'',os}));
}
function searchText(s){return String(s).toLowerCase().replace(/ё/g,'е');}
export function searchEntries(entries,query,layers=[]){
  const terms=searchText(query).trim().split(/\s+/).filter(Boolean);
  return entries.filter(a=>{
    const shortcut=keyLabel(a.binding,layers,a.os);
    const aliases=[shortcut.includes('⌘')?'command cmd':'',shortcut.includes('⌥')?'option alt':''];
    const hay=searchText([a.label,a.binding,a.note,a.group,a.os==='macos'?'mac macos':'windows',shortcut,...aliases].join(' '));
    return terms.every(t=>hay.includes(t));
  });
}

export function renderPicker(container, { getLayers, onPick, mode='key' }) {
  let cat=isMac()?'mac':'letters', prevOS=getTargetPlatform(), macGroup='modifiers';
  const mods=new Set();
  const categories=[{id:'mac',name:'⌘ macOS'},...CATEGORIES].filter(c=>mode!=='combo'||!['dual','special'].includes(c.id));
  const el=(tag,cls,label)=>{
    const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n;
  };
  const button=(label,cls,fn)=>{const b=el('button',cls,label);b.type='button';b.onclick=fn;return b;};
  const header=el('div','row wrap picker-header');
  const title=el('b','',mode==='combo'?'Выбери действие комбо':'Назначь действие выбранной клавише');
  const search=el('input','grow picker-search');search.type='search';search.placeholder='Поиск: Command, Spotlight, копировать, F12…';search.setAttribute('aria-label','Поиск действий');
  const resetSearch=button('Очистить','btn',()=>{search.value='';draw();});
  header.append(title,search,resetSearch);
  const cats=el('div','row wrap picker-cats');
  const groups=el('div','row wrap picker-groups');
  const modBar=el('div','row wrap picker-mods');
  modBar.append(el('span','muted','Добавить модификаторы:'));
  const checkboxes=[['LC','Ctrl'],['LS','Shift'],['LA','Alt'],['LG','Win']].map(([m,n])=>{
    const wrap=el('label','check picker-mod'),cb=el('input'),name=el('span');cb.type='checkbox';
    cb.onchange=()=>{cb.checked?mods.add(m):mods.delete(m);drawResults();};
    wrap.append(cb,name);modBar.append(wrap);return {cb,name,m,n};
  });
  modBar.append(button('Сбросить','btn',()=>{mods.clear();checkboxes.forEach(x=>x.cb.checked=false);drawResults();}));
  const explanation=el('p','hint picker-explanation');
  const grid=el('div','picker-grid');
  container.replaceChildren(header,cats,groups,modBar,explanation,grid);
  container.classList.add('action-picker');
  search.oninput=draw;
  function activeOS(){return cat==='mac'?'macos':getTargetPlatform();}
  function drawResults(){
    const os=activeOS(),layers=getLayers(),query=(search.value||'').trim();
    const entries=query?searchEntries(categories.flatMap(c=>pickerEntries(c.id,layers,os)),query,layers):
      pickerEntries(cat,layers,os).filter(a=>cat!=='mac'||a.groupId===macGroup);
    const named=(cat==='mac'&&macGroup!=='custom')||!!query;
    grid.className='picker-grid'+(named?' picker-grid-named':'');
    const items=entries.map(a=>{
      const modifiable=isModifierTarget(a.binding);
      const binding=modifiable?withMods(a.binding,[...mods]):a.binding;
      const shortcut=keyLabel(binding,layers,a.os);
      const b=button('', 'pk'+(named?' pk-named':''),()=>onPick(binding));
      b.title=[a.label,shortcut,a.note,binding].filter(Boolean).join(' — ');
      if(named){b.append(el('span','pk-name',a.label),el('span','pk-shortcut',shortcut));}
      else b.textContent=shortcut;
      b.setAttribute('aria-label',a.label+' — '+shortcut);
      return b;
    });
    grid.replaceChildren(...(items.length?items:[el('p','hint','Ничего не найдено. Попробуй другое название.')]));
    explanation.textContent=mods.size?'Модификаторы добавляются к обычным клавишам. Готовые системные сочетания и медиа-клавиши назначаются без изменений.':
      cat==='mac'&&macGroup==='custom'?'Отметь Command, Option, Control или Shift сверху, затем выбери букву, цифру или другую клавишу.':
      cat==='mac'?'Клавиши Command и Option работают как стандартные HID. Действия зависят от настроек macOS и активного приложения. Fn/Globe и Touch ID не эмулируются.':
      'Выбери модификаторы и любую обычную клавишу, чтобы создать своё сочетание.';
  }
  function draw(){
    const os=getTargetPlatform();
    if(os!==prevOS){prevOS=os;cat=os==='macos'?'mac':'letters';macGroup='modifiers';mods.clear();checkboxes.forEach(x=>x.cb.checked=false);}
    const active=activeOS();
    checkboxes.forEach(x=>x.name.textContent=active==='macos'?({LC:'⌃ Control',LS:'⇧ Shift',LA:'⌥ Option',LG:'⌘ Command'})[x.m]:formatShortcut(x.n,active));
    cats.replaceChildren(...categories.map(c=>{
      const b=button(c.name,'picker-tab btn'+(c.id===cat?' active':''),()=>{cat=c.id;search.value='';draw();});
      b.setAttribute('aria-pressed',String(c.id===cat));return b;
    }));
    groups.hidden=cat!=='mac'||!!(search.value||'').trim();
    groups.replaceChildren(...MAC_ACTION_GROUPS.map(g=>{
      const b=button(g.name,'picker-tab btn'+(g.id===macGroup?' active':''),()=>{macGroup=g.id;draw();});
      b.setAttribute('aria-pressed',String(g.id===macGroup));return b;
    }));
    resetSearch.hidden=!(search.value||'').trim();
    drawResults();
  }
  draw();
  return { redraw: draw };
}
