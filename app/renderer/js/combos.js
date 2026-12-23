import {parseKeymap,serializeKeymap,keyLabel,tokenize} from './keymap.js';

const mask=s=>s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,c=>c.replace(/[^\n]/g,' '));
function closeBrace(s,start){
  let depth=0;
  for(let i=start;i<s.length;i++){
    if(s[i]==='{')depth++;
    else if(s[i]==='}'&&--depth===0)return i;
  }
  throw Error('Не закрыт узел combos');
}
function numberList(s){
  if(!s||!/^\s*\d+(?:\s+\d+)*\s*$/.test(s))return null;
  return s.trim().split(/\s+/).map(Number);
}
function property(body,name){
  return new RegExp('\\b'+name+'\\s*=\\s*<([^>]*)>\\s*;').exec(body);
}
export function parseCombos(text){
  const masked=mask(text),blocks=[],items=[];
  const compat=/compatible\s*=\s*"zmk,combos"\s*;/g;
  for(const m of masked.matchAll(compat)){
    const start=masked.lastIndexOf('{',m.index),end=closeBrace(masked,start);
    if(blocks.some(b=>b.start===start))continue;
    const block={start,end};blocks.push(block);
    const inner=masked.slice(start+1,end);
    const re=/(?:(\w+)\s*:\s*)?([A-Za-z_][\w-]*)\s*\{/g;
    let n;
    while((n=re.exec(inner))){
      const open=start+1+n.index+n[0].lastIndexOf('{'),close=closeBrace(masked,open);
      if(close>end)throw Error('Неверная структура combos');
      const body=masked.slice(open+1,close),pos=property(body,'key-positions'),bind=property(body,'bindings'),time=property(body,'timeout-ms'),layer=property(body,'layers');
      const positions=numberList(pos?.[1]),bindings=bind?tokenize(bind[1]):[],timeout=time?numberList(time[1]):[50],scope=layer?numberList(layer[1]):[];
      const finish=close+1+(masked.slice(close+1).match(/^\s*;/)?.[0].length||0);
      if(pos||bind){
        items.push({id:items.length,node:n[2],start:start+1+n.index,end:finish,open,close,positions:positions||[],binding:bindings[0]||'',
          timeout:timeout?.[0]??50,layers:scope||[],editable:!!positions&&positions.length>=2&&bindings.length===1&&!!timeout&&timeout.length===1&&!!scope});
      }
      re.lastIndex=close-start;
    }
  }
  return {blocks,items};
}
function cleanCombo(input,model){
  const positions=[...new Set(input.positions.map(Number))].sort((a,b)=>a-b);
  const max=model.layers[0].bindings.length;
  if(positions.length<2||positions.length>max||positions.some(p=>!Number.isInteger(p)||p<0||p>=max))throw Error('Выбери минимум две клавиши на схеме');
  const timeout=Number(input.timeout);
  if(!Number.isInteger(timeout)||timeout<10||timeout>500)throw Error('Интервал должен быть от 10 до 500 мс');
  const layers=[...new Set(input.layers.map(Number))].sort((a,b)=>a-b);
  if(layers.some(l=>!Number.isInteger(l)||l<0||l>=model.layers.length))throw Error('Выбран неизвестный слой');
  const binding=String(input.binding||'').trim().replace(/\s+/g,' ');
  if(!/^&[A-Za-z_][\w-]*(?: [A-Za-z0-9_()+-]+)*$/.test(binding))throw Error('Укажи одно действие ZMK, например &kp ESC или &kp LC(C)');
  let depth=0;for(const c of binding){if(c==='(')depth++;else if(c===')'&&--depth<0)throw Error('Проверь скобки в действии');}
  if(depth)throw Error('Проверь скобки в действии');
  return {positions,timeout,layers,binding};
}
const overlaps=(a,b)=>!a.length||!b.length||a.some(x=>b.includes(x));
export function saveCombo(model,input,id=null){
  const value=cleanCombo(input,model);
  const text=serializeKeymap(model),parsed=parseCombos(text);
  if(parsed.items.some(c=>c.id!==id&&c.editable&&[...c.positions].sort((a,b)=>a-b).join(',')===value.positions.join(',')&&overlaps(c.layers,value.layers)))
    throw Error('Такое комбо уже действует на выбранном слое');
  const props=[
    ['timeout-ms',String(value.timeout)],['key-positions',value.positions.join(' ')],
    ['bindings',value.binding],['layers',value.layers.length?value.layers.join(' '):null]
  ];
  if(id!==null){
    const c=parsed.items[id];if(!c?.editable)throw Error('Это комбо нельзя редактировать автоматически');
    let body=text.slice(c.open+1,c.close);
    for(const [name,v] of props){
      const p=property(mask(body),name),line=v===null?'':name+' = <'+v+'>;';
      if(p)body=body.slice(0,p.index)+line+body.slice(p.index+p[0].length);
      else if(v!==null)body+='\n            '+line+'\n        ';
    }
    return parseKeymap(text.slice(0,c.open+1)+body+text.slice(c.close));
  }
  let n=1;while(new RegExp('\\bcs_combo_'+n+'\\s*\\{').test(mask(text)))n++;
  const node='\n        cs_combo_'+n+' {\n'+props.filter(([,v])=>v!==null).map(([k,v])=>'            '+k+' = <'+v+'>;').join('\n')+'\n        };\n    ';
  const b=parsed.blocks[0];
  const next=b?text.slice(0,b.end)+node+text.slice(b.end):text+'\n/ {\n    combos {\n        compatible = "zmk,combos";\n'+node+'};\n};\n';
  return parseKeymap(next);
}
export function deleteCombo(model,id){
  const text=serializeKeymap(model),item=parseCombos(text).items[id];
  if(!item?.editable)throw Error('Это комбо нельзя удалить автоматически');
  return parseKeymap(text.slice(0,item.start)+text.slice(item.end));
}
export function initComboEditor({$,get,render,mark,renderKeyboard,toast,pick}){
  const keyboard=renderKeyboard($('#comboKb'),{showLeds:false});
  // Common ZMK keycodes and normal keyboard keys, without requiring users to type bindings.
  const keyGroups=[
    ['Буквы',Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ')],
    ['Цифры',Array.from({length:10},(_,i)=>'N'+i)],
    ['Функциональные клавиши',Array.from({length:24},(_,i)=>'F'+(i+1))],
    ['Навигация и управление',['SPACE','HOME','END','PG_UP','PG_DN','LEFT','RIGHT','UP','DOWN','INS','CAPS','PSCRN','LCTRL','LSHFT','LALT','LGUI']],
    ['Символы',['MINUS','EQUAL','LBKT','RBKT','BSLH','SEMI','SQT','GRAVE','COMMA','DOT','FSLH']],
    ['Медиа',['C_VOL_UP','C_VOL_DN','C_MUTE','C_PREV','C_NEXT']]
  ];
  for(const [name,keys] of keyGroups){
    const group=document.createElement('optgroup');group.label=name;
    group.append(...keys.map(k=>new Option(keyLabel('&kp '+k),'&kp '+k)));
    $('#comboPreset').append(group);
  }
  let owner=null,modelRef=null,editing=null,positions=new Set(),layerSig='';
  const msg=(s,err=false)=>{$('#comboStatus').textContent=s;$('#comboStatus').dataset.error=String(err);};
  function selectedLayers(){
    if($('#comboLayer').value==='keep')return parseCombos(get().model.text).items[editing]?.layers||[];
    return $('#comboLayer').value==='all'?[]:[Number($('#comboLayer').value)];
  }
  function labels(){
    const km=get();if(!km)return [];
    const scope=selectedLayers(),l=km.model.layers[scope[0]??0]||km.model.layers[0];
    return l.bindings.map((b,i)=>keyLabel(b==='&trans'?km.model.layers[0].bindings[i]:b,km.model.layers));
  }
  function drawKeys(){
    const names=labels();
    names.forEach((v,i)=>{keyboard.setLabel(i,v);keyboard.setClass(i,'combo-selected',positions.has(i));});
    $('#comboKeys').textContent=positions.size?[...positions].sort((a,b)=>a-b).map(i=>names[i]||'№ '+i).join(' + '):'Выбери клавиши на схеме';
    $('#comboApply').disabled=positions.size<2;
  }
  function reset(){
    editing=null;positions.clear();$('#comboBinding').value='&kp ESC';$('#comboTimeout').value='50';
    $('#comboLayer').value='all';$('#comboApply').textContent='Добавить комбо';
  }
  function load(item){
    if(!item.editable){msg('В этом комбо есть нестандартные выражения. Измени их непосредственно в keymap.',true);return;}
    if(item.layers.length>1){msg('Комбо ограничено несколькими слоями. При изменении выбери один слой или все.',true);}
    else msg('Изменение комбо '+item.node);
    editing=item.id;positions=new Set(item.positions);$('#comboBinding').value=item.binding;$('#comboTimeout').value=String(item.timeout);
    $('#comboLayer').value=item.layers.length===1?String(item.layers[0]):item.layers.length>1?'keep':'all';
    if(item.layers.length>1){
      $('#comboLayer').append(new Option('Сохранить текущие слои','keep'));$('#comboLayer').value='keep';
    }
    $('#comboApply').textContent='Сохранить комбо';drawKeys();
  }
  function refresh(){
    const km=get();$('#comboEditor').hidden=!km;$('#comboNoMap').hidden=!!km;
    if(!km)return;
    if(owner!==km||modelRef!==km.model){owner=km;modelRef=km.model;reset();}
    const sig=JSON.stringify(km.model.layers.map(l=>l.name));
    if(sig!==layerSig){layerSig=sig;
      $('#comboLayer').replaceChildren(new Option('Все слои','all'),...km.model.layers.map((l,i)=>new Option(l.name,String(i))));
      $('#comboLayer').value='all';
    }
    try{
      const items=parseCombos(km.model.text).items;
      $('#comboList').replaceChildren(...items.map(item=>{
        const row=document.createElement('div');row.className='combo-item row wrap';
        const desc=document.createElement('span');desc.className='grow';
        const l=km.model.layers[item.layers[0]??0]||km.model.layers[0];
        desc.textContent=item.editable?item.positions.map(p=>keyLabel(l.bindings[p]||'',km.model.layers)).join(' + ')+' → '+item.binding+' · '+item.timeout+' мс · '+(item.layers.length?item.layers.map(i=>km.model.layers[i]?.name||i).join(', '):'все слои'):item.node+' · нестандартное комбо';
        const edit=document.createElement('button');edit.className='btn';edit.textContent='Изменить';edit.disabled=!item.editable;edit.onclick=()=>load(item);
        const remove=document.createElement('button');remove.className='btn';remove.textContent='Удалить';remove.disabled=!item.editable;remove.onclick=async()=>{
          if(!await pick('Удалить это комбо из раскладки?',[{label:'Удалить',value:true}])||get()!==km)return;
          try{const next=deleteCombo(km.model,item.id);mark();km.model=next;km.dirty=true;render();msg('Комбо удалено. Сохрани файл и собери прошивку.');}
          catch(e){msg(e.message,true);}
        };
        row.append(desc,edit,remove);return row;
      }));
      $('#comboEmpty').hidden=items.length>0;
    }catch(e){msg(e.message,true);}
    drawKeys();
  }
  keyboard.onKeyClick(pos=>{if(!get())return;positions.has(pos)?positions.delete(pos):positions.add(pos);drawKeys();});
  $('#comboLayer').onchange=drawKeys;
  $('#comboNew').onclick=()=>{reset();drawKeys();msg('Выбери клавиши для нового комбо.');};
  $('#comboPreset').onchange=e=>{if(e.target.value)$('#comboBinding').value=e.target.value;e.target.value='';};
  $('#comboApply').onclick=()=>{
    const km=get();if(!km)return;
    try{
      const preserved=editing!==null?parseCombos(km.model.text).items[editing]?.layers:[];
      const next=saveCombo(km.model,{positions:[...positions],binding:$('#comboBinding').value,timeout:$('#comboTimeout').value,
        layers:$('#comboLayer').value==='keep'?preserved:selectedLayers()},editing);
      mark();km.model=next;km.dirty=true;render();msg('Комбо добавлено в раскладку. Сохрани файл и собери прошивку.');
    }catch(e){msg(e.message,true);toast(e.message,true);}
  };
  function view(combos){
    $('#layerKeyPane').hidden=combos;$('#comboFold').hidden=!combos;
    for(const [id,on] of [['layerViewKeys',!combos],['layerViewCombos',combos]]){
      const b=$('#'+id);b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));
    }
    if(combos)refresh();
  }
  $('#layerViewKeys').onclick=()=>view(false);
  $('#layerViewCombos').onclick=()=>view(true);
  refresh();return {refresh};
}
