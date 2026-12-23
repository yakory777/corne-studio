import {parseKeymap,serializeKeymap} from './keymap.js';
import {parseCombos} from './combos.js';

const templates = {
  'macOS · команды':{1:'LG(SPACE)',2:'LG(TAB)',3:'LG(GRAVE)',4:'LG(Q)',5:'LG(H)',13:'LG(C)',14:'LG(V)',15:'LG(X)',16:'LG(Z)',17:'LG(LS(Z))',19:'LC(UP)',20:'LC(DOWN)',21:'LG(LS(N4))',22:'LG(LS(N5))',31:'LG(S)',32:'LG(W)',33:'LG(COMMA)'},
  'macOS · редактор':{1:'LG(Z)',2:'LG(LS(Z))',3:'LG(S)',4:'LG(A)',5:'LG(F)',13:'LG(X)',14:'LG(C)',15:'LG(V)',16:'LG(D)',17:'DEL',19:'LEFT',20:'SPACE',21:'RIGHT',31:'HOME',32:'C_PP',33:'END'},
  'Навигация': {7:'HOME',8:'UP',9:'END',10:'PG_UP',19:'LEFT',20:'DOWN',21:'RIGHT',22:'PG_DN',31:'INS',32:'DEL',33:'BSPC'},
  'Цифровой блок':{7:'N7',8:'N8',9:'N9',10:'PLUS',19:'N4',20:'N5',21:'N6',22:'MINUS',31:'N1',32:'N2',33:'N3',34:'RET',39:'N0',40:'DOT'},
  'Монтаж':{1:'LC(Z)',2:'LC(LS(Z))',3:'LC(S)',4:'LC(A)',5:'LC(F)',13:'LC(X)',14:'LC(C)',15:'LC(V)',16:'LC(D)',17:'DEL',19:'LEFT',20:'SPACE',21:'RIGHT',31:'HOME',32:'C_PP',33:'END'},
  'Медиа':{7:'C_PREV',8:'C_PP',9:'C_NEXT',13:'C_BRI_DN',14:'C_BRI_UP',19:'C_VOL_DN',20:'C_MUTE',21:'C_VOL_UP'},
  'F1–F12':Object.fromEntries(Array.from({length:12},(_,i)=>[i,'F'+(i+1)])),
  'КОМПАС / CAD':{1:'LC(N)',2:'LC(O)',3:'LC(S)',4:'LC(P)',13:'LC(Z)',14:'LC(Y)',15:'LC(C)',16:'LC(V)',17:'DEL',19:'LEFT',20:'DOWN',21:'RIGHT',8:'UP',31:'ESC',32:'RET',33:'F5'}
};
export function appendLayer(model,cur,kind,name){
  if (model.layers.length>=32) throw Error('Доступно до 32 слоёв');
  if(model.layers.some(l=>l.bindings.length!==42)) throw Error('Нужна раскладка на 42 клавиши');
  const text=serializeKeymap(model), last=parseKeymap(text).layers.at(-1);
  const keys=kind==='copy'?[...model.layers[cur].bindings]:Array(42).fill('&trans');
  for(const [p,key] of Object.entries(templates[kind]||{})) keys[p]='&kp '+key;
  let i=model.layers.length;
  while(text.includes('cs_layer_'+i+' ')) i++;
  const at=last.nodeEnd;
  const block='\n\n        cs_layer_'+i+' {\n            display-name = "'+cleanName(name)+'";\n            bindings = <'+keys.join(' ')+'>;\n        };';
  const next=parseKeymap(text.slice(0,at)+block+text.slice(at));
  if(next.layers.length!==model.layers.length+1) throw Error('Не удалось создать слой');
  return next;
}
export function cleanName(v){
  const n=v.replace(/["\\;{}<>\r\n]/g,'').trim().slice(0,30);
  if(!n) throw Error('Укажите название слоя');
  return n;
}
export function removeLast(model){
  const text=serializeKeymap(model), layers=parseKeymap(text).layers;
  if(/:\s*$/.test(text.slice(0,layers.at(-1).nodeStart))) throw Error('Именованный узел с меткой нельзя удалить автоматически');
  if(layers.length<2) throw Error('Базовый слой нужен клавиатуре');
  const last=layers.at(-1), n=layers.length-1;
  if(parseCombos(text).items.some(c=>c.layers.includes(n)))throw Error('Сначала убери ссылки на этот слой в комбо-нажатиях.');
  const rest=text.slice(0,last.nodeStart)+text.slice(last.nodeEnd);
  const mask=rest.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,'');
  if(new RegExp('&(?:mo|lt|tog|to|sl|sk_layer)\\s+'+n+'(?![0-9])').test(mask)||/if-layers|then-layer|#define\s+\w+\s+\d+/.test(mask))
    throw Error('Сначала уберите ссылки на этот слой. Для условных слоёв проверьте файл вручную.');
  return parseKeymap(rest);
}
export function initLayers({$,get,render,pick,toast,select,load}){
  let history=[], redo=[], owner;
  const snap=km=>({text:serializeKeymap(km.model),cur:km.cur,sel:km.sel});
  function refresh(){
    const km=get();
    if(km!==owner){owner=km;history=[];redo=[];}
    $('#layerLab').hidden=!km;
    $('#kmUndo').disabled=!history.length;
    $('#kmRedo').disabled=!redo.length;
    if(!km)return;
    const n=km.cur;
    $('#kmDrop').disabled=n===0||n!==km.model.layers.length-1;
    $('#kmEnter').disabled=n===0;
    $('#kmPos').textContent=km.sel===null?'Выберите клавишу':'№ '+km.sel;
    $('#kmBinding').value=km.sel===null?'':km.model.layers[n].bindings[km.sel];
    const refs=km.model.layers.filter((l,i)=>i!==n&&l.bindings.some(b=>new RegExp('^&(?:mo|to|tog|lt|sl) '+n+'(?: |$)').test(b)));
    $('#kmReach').textContent=!n?'Базовый слой':refs.length?'Переход из '+refs.map(l=>l.name).join(', '):'Переход не назначен. Нажмите «Вход на слой».';
  }
  function mark(){
    const km=get(); if(!km)return;
    history.push(snap(km)); if(history.length>50)history.shift(); redo=[];
  }
  function restore(from,to){
    const km=get(); if(!km||!from.length)return;
    to.push(snap(km)); const s=from.pop();
    Object.assign(km,{model:parseKeymap(s.text),cur:s.cur,sel:s.sel,dirty:true});render();
  }
  $('#kmUndo').onclick=()=>restore(history,redo);
  $('#kmRedo').onclick=()=>restore(redo,history);
  $('#kmAdd').onclick=async()=>{
    const km=get(); if(!km)return;
    const kind=await pick('Создать слой',[{label:'Прозрачный',sub:'Наследует нижние слои',value:'blank'},{label:'Копия текущего',value:'copy'},...Object.keys(templates).map(label=>({label,value:label}))]);
    if(!kind)return;
    const name=await pick('Название слоя',[],{input:kind==='copy'?km.model.layers[km.cur].name+' 2':kind==='blank'?'Слой '+km.model.layers.length:kind});
    if(!name||get()!==km)return;
    try{const model=appendLayer(km.model,km.cur,kind,name);mark(); Object.assign(km,{model,cur:model.layers.length-1,dirty:true,sel:null}); render();}
    catch(e){toast(e.message,true);}
  };
  $('#kmDrop').onclick=async()=>{
    const km=get();if(!km||km.cur!==km.model.layers.length-1)return;
    if(!await pick('Удалить «'+km.model.layers[km.cur].name+'»?',[{label:'Удалить последний слой',value:true}]))return;
    try{const model=removeLast(km.model);mark();Object.assign(km,{model,cur:km.cur-1,dirty:true,sel:null});render();}catch(e){toast(e.message,true);}
  };
  $('#kmEnter').onclick=async()=>{
    const km=get();if(!km||!km.cur)return;
    const n=km.cur, key=await pick('Клавиша входа на базовом слое',km.model.layers[0].bindings.map((v,i)=>({label:'№ '+i+'   '+v,sub:/^&kp \w+$/.test(v)?'Короткое нажатие сохраняется':'Удержание заменит действие',value:String(i)})));
    if(key===null)return;
    const old=km.model.layers[0].bindings[key];
    const options=[{label:'Удерживать для входа',value:'&mo '+n},{label:'Переключать нажатием',value:'&tog '+n}];
    if(/^&kp \w+$/.test(old))options.unshift({label:'Тап — '+old.slice(4)+', удержание — слой '+n,value:'&lt '+n+' '+old.slice(4)});
    const binding=await pick('Заменить '+old+' на клавише № '+key+'?',options);
    if(!binding)return;
    if(binding.startsWith('&tog') && km.model.layers[n].bindings[key]!=='&trans'){
      const replace=await pick('Заменить и действие на новом слое для выхода?', [{label:km.model.layers[n].bindings[key]+' → '+binding,value:true}]);
      if(!replace)return;
    }
    mark(); km.model.layers[0].bindings[key]=binding;
    if(binding.startsWith('&tog'))km.model.layers[n].bindings[key]='&tog '+n;
    km.dirty=true; render();
  };
  $('#kmNew').onclick=async()=>{
    if(get()?.dirty&&!await pick('Открыть шаблон и потерять несохранённые правки?',[{label:'Открыть шаблон без сохранения',value:true}]))return;
    const {starter}=await import('./starter.js');load({text:starter,path:null});
    get().dirty=true;render();
  };
  return {mark,refresh};
}
