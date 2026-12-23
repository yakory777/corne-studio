import {formatShortcut,getTargetPlatform} from './platform.js';
import {layerPositions,layerProfile,HOTKEYS,hotkeyFor,hotkeyFromBits,modifierProfile} from './layer-light.js';
import {keyLabel} from './keymap.js';
import {readSlots,slotMeta,layerEntries,writeBank,bankErrors} from './bank.js';
import {blank,colorAt,frameColors,paintMovie,clipPreset,panelPreset,drawPanel,decodePanel,thumbnail,toDevice} from './slot-media.js';

export function initSlots({$,leds,settings,saveSettings,info,link,main,cal,paint,capture,live,busy,prepare,release,disableScreens,visible,layers=()=>[],activeLayer=()=>0,followChanged=()=>{}}) {
  const button=id=>$('#'+id);
  const el=(tag,label)=>{const v=document.createElement(tag);if(label)v.textContent=label;return v;};
  const action=(title,fn)=>{const b=el('button',title);b.className='btn';b.onclick=fn;return b;};
  const selected=()=>Number($('#bankSlot').value);
  const mode=()=>$('#bankMode').value;
  const title=()=>$('#bankName').value.trim().slice(0,36);
  const status=(msg,err=false)=>{const v=$('#bankStatus');v.textContent=msg;v.dataset.error=String(err);};
  const error=e=>status(bankErrors[e.message]||(e.message.startsWith('Нет ответа')?'Нет подтверждения от плат. Проверьте подключение.':e.message),true);
  const label=v=>v===255?'Общий фон':(hotkeyFor(v)?'Горячие клавиши · '+formatShortcut(hotkeyFor(v).name):layers()[v]?.name||'Слой '+v);
  const clips=settings.savedClips||[];
  const memory=settings.slotCopies||{};
  const metadata=i=>slotMeta(info(),i);
  const scope=()=>$('#paintScope').value==='all'?255:Number($('#paintScope').value);
  const variants=i=>(layerEntries(info())||[]).filter(v=>v.slot===i);
  const layerCache=(i,layer)=>{
    const v=memory[key(i)]?.layers?.[layer],m=variants(i).find(x=>x.layer===layer);
    if(v && m && v.crc===m.crc)return v;
    const old=entry(i);
    return readSlots(info())?.[i]===layer && old?.profile?.layer===layer?old:null;
  };
  const key=i=>main()+i;
  const entry=i=>{
    const v=memory[key(i)],m=metadata(i);
    if(!v)return null;
    if(!m||v.crc===m.crc)return v;
    return {name:v.name,layers:v.layers};
  };
  const persist=()=>saveSettings({slotCopies:memory,savedClips:clips});
  const movieOn=()=>mode()==='movie';
  const displayOnly=()=>mode()==='none';
  let clip={frames:[blank],period:2000,hold:false},cursor=0,running=false,started=0;
  let panels=[null,null],libraryIndex=-1,previous='',lastInfo='',pending=false;
  const undo=[],panelUI=[],drafts=new Set();
  let following=false,autoSignature='',editorOpen=false,editingKey=null;
  const layerDrafts=new Map();
  const target=()=>Number($('#layerAutoTarget').value);
  const supported=h=>Number(info().hotkeys)>=(h.id>=36?2:1);
  const modifiers=[['hkCtrl',1],['hkAlt',2],['hkWin',4],['hkShift',8]];
  const builderCombination=()=>hotkeyFromBits(modifiers.reduce((b,[id,bit])=>b|($('#'+id).checked?bit:0),0));
  let keySignature='';
  function refreshBuilder(){
    const base=layers()[0]?.bindings||[],sig=JSON.stringify(base),sel=$('#hkKey');
    if(sig!==keySignature){const prev=sel.value;keySignature=sig;
      sel.replaceChildren(new Option('Без отдельной клавиши',''),...base.map((b,i)=>new Option(keyLabel(b,layers())+' · № '+(i+1),String(i))));
      sel.value=prev!==''&&base[Number(prev)]?prev:'';
    }
    const hotkey=builderCombination(),pos=sel.value===''?null:Number(sel.value);
    $('#hkAdd').disabled=pending||!hotkey;
    $('#hkSummary').textContent=hotkey?formatShortcut(hotkey.name)+(pos!==null&&base[pos]?' + '+keyLabel(base[pos],layers()):'')+' · '+(supported(hotkey)?'доступно для записи':'для записи нужна прошивка '+(hotkey.id>=36?'0.8.4':'0.8.3')):'Выбери хотя бы один модификатор.';
    $('#hkDrop').hidden=!hotkeyFor(target());
    $('#hkDrop').disabled=pending||Number(info().hotkeys)<2||!variants(selected()).some(v=>v.layer===target());
  }
  for(const [id] of modifiers)$('#'+id).onchange=refreshBuilder;
  $('#hkKey').onchange=refreshBuilder;
  $('#hkAdd').onclick=()=>{
    if(pending)return;
    const h=builderCombination();if(!h)return;
    const pos=$('#hkKey').value===''?null:Number($('#hkKey').value);
    const k=draftKey(selected(),h.id),same=editingKey===k&&movieOn();
    const existed=same||layerDrafts.has(k)||!!layerCache(selected(),h.id)?.profile;
    if(!same){$('#layerAutoTarget').value=String(h.id);openLayer();}
    if(pos!==null){
      if(!existed)clip={frames:[blank],period:1000,hold:false};
      const l=leds.find(l=>l.pos===pos);
      if(l)replaceFrame(paintMovie(clip.frames[cursor],{[l.half+l.index]:$('#brush').value||'#59ecff'}));
    }
    status('Сочетание '+formatShortcut(h.name)+' готово. Добавляй клавиши кистью и запиши в слот.');
    refresh();
  };
  $('#hkDrop').onclick=()=>run('drop');
  const draftKey=(i=selected(),l=target())=>main()+i+':'+l;
  function rememberDraft(){
    if(editingKey&&movieOn())layerDrafts.set(editingKey,{clip:structuredClone(clip),cursor});
  }
  function openLayer(remember=true){
    if(pending)return;
    const l=target();if(l!==255&&!layers()[l]&&!hotkeyFor(l))return;
    if(remember)rememberDraft();
    setFollow(false);paint.setScope(l);editingKey=draftKey();
    const saved=layerDrafts.get(editingKey);
    const cached=(l===255?entry(selected()):layerCache(selected(),l))?.profile;
    const valid=cached&&!cached.only&&cached.layer===l;
    clip=saved?structuredClone(saved.clip):valid?{frames:[...cached.frames],period:cached.period,hold:cached.hold}:{frames:[blank],period:1000,hold:false};
    if(!saved&&!valid&&hotkeyFor(l)){
      try{clip=layerProfile({layers:layers(),leds,index:l,color:'#42c9ff',brightness:65}).profile;}catch{}
    }
    cursor=saved?Math.min(saved.cursor,clip.frames.length-1):0;running=false;started=performance.now();undo.length=0;
    const base=entry(selected())?.profile;panels=base?.layer===255?structuredClone(base.panels||[null,null]):[null,null];
    $('#bankMode').value='movie';drawFrames();drawPanels();refresh();
    const onDevice=l===255?!!metadata(selected())?.count:variants(selected()).some(x=>x.layer===l)||readSlots(info())?.[selected()]===l;
    status(saved?'Открыт черновик · '+label(l):valid?'Открыта сохранённая раскраска · '+label(l):
      onDevice?'На устройстве есть профиль, но на этом ПК нет его копии. Новый рисунок заменит его только после записи.':'Готово к раскраске · '+label(l));
  }
  function enterEditor(){
    editorOpen=true;
    if(!editingKey||editingKey!==draftKey()||!movieOn())openLayer();
    else {setFollow(false);paint.setScope(target());refresh();}
  }
  function leaveEditor(){
    rememberDraft();editingKey=null;editorOpen=false;setFollow(false);
    $('#bankMode').value='auto';paint.setScope(255);drawFrames();refresh();
  }
  function setFollow(on){
    on=!!on;if(on!==following){following=on;followChanged(on);}
    $('#bankFollow').checked=on;
  }
  function refreshAuto(){
    const list=layers(),sel=$('#layerAutoTarget'),sig=getTargetPlatform()+JSON.stringify(list);
    if(sig!==autoSignature){
      const prev=sel.value;autoSignature=sig;
      sel.replaceChildren(new Option('Общий фон (обычная подсветка)','255'),...list.map((l,i)=>new Option(l.name||'Слой '+i,String(i))),...HOTKEYS.map(h=>new Option('Горячие клавиши · '+formatShortcut(h.name),String(h.id))));
      sel.value=prev==='255'||hotkeyFor(Number(prev))||(list[Number(prev)]&&prev!=='')?prev:String(list.length>1?1:0);
    }
    const shortcuts=$('#hotkeyChoices');
    shortcuts.replaceChildren(...HOTKEYS.filter(h=>h.id<36||target()===h.id||variants(selected()).some(v=>v.layer===h.id)||layerDrafts.has(draftKey(selected(),h.id))).map(h=>{
      const b=action(formatShortcut(h.name),()=>{if(!pending){sel.value=String(h.id);openLayer();}});
      if(target()===h.id)b.className+=' active';b.disabled=pending;return b;
    }));
    refreshBuilder();
    let count=0;
    const kind=$('#layerAutoKind').value||'smart',hotkey=hotkeyFor(target());
    try{if((kind!=='manual'||hotkey)&&target()!==255)count=layerPositions(list,target(),kind).positions.size;}catch{}
    const colored=movieOn()&&scope()===target()?leds.filter(l=>l.pos!==null&&colorAt(clip.frames[cursor],l).some(Boolean)).length:0;
    $('#layerAutoCount').textContent='Раскрашено '+colored+' / 42';
    $('#layerAutoPreview').disabled=pending||!count||(kind==='manual'&&!hotkey);
    $('#layerAutoKind').disabled=!!hotkey;
    $('#layerAutoTarget').disabled=pending;
    $('#layerAutoSave').disabled=pending||!link.connected||!readSlots(info())||!layerEntries(info())||displayOnly()||!!hotkey&&!supported(hotkey);
    $('#layerAutoSave').textContent=hotkey?'Записать '+formatShortcut(hotkey.name)+' и проверить':target()===255?'Записать общий фон':'Записать слой и проверить';
    const i=info(),l=shownLayer();
    const cached=layerCache(Number(i.slot),l)?.profile||entry(Number(i.slot))?.profile;
    const hasPreview=!!cached&&!cached.only&&(cached.layer===255||cached.layer===l);
    $('#layerAutoStatus').textContent=following?
      'Активная раскраска: '+label(l)+' · '+(+i.slot>=0?'слот '+(+i.slot+1):'слот не включён')+
      (i.bankrec!==undefined?' · запись '+i.bankrec:'')+(i.host_led==='1'?' · поток ПК ещё активен':' · управление прошивкой')+(hasPreview?'':' · нет локальной копии кадра'):
      hotkey?!supported(hotkey)?'Для записи сочетания обнови обе платы до '+(hotkey.id>=36?'0.8.4':'0.8.3')+'. Рисовать можно уже сейчас.':'При удержании '+formatShortcut(hotkey.name)+' включится эта раскраска. При отпускании вернётся предыдущий слой.':target()===255?'Общий фон включён, когда для активного слоя нет отдельной раскраски.':
      'Раскрась клавиши. При удержании слоя включится его рисунок; при отпускании — общий фон. Если слот пуст, общий фон будет создан из текущего эффекта с ПК.';
  }
  function createAuto(){
    const index=Number($('#layerAutoTarget').value);
    const {profile,positions}=layerProfile({layers:layers(),leds,index,kind:$('#layerAutoKind').value||'smart',
      color:$('#layerAutoColor').value,background:$('#layerAutoBg').value,brightness:$('#layerAutoBright').value});
    if(editorOpen&&editingKey!==draftKey())openLayer();
    setFollow(false);paint.setScope(index);editingKey=draftKey();mark();clip=profile;cursor=0;running=false;started=performance.now();
    $('#bankMode').value='movie';drawFrames();refresh();status('Готово: '+positions.size+' клавиш. Запиши профиль в слот.');
  }
  $('#layerAutoTarget').onchange=()=>openLayer();$('#layerAutoKind').onchange=refreshAuto;
  $('#layerAutoPreview').onclick=()=>{try{createAuto();}catch(e){error(e);}};
  $('#layerAutoSave').onclick=async()=>{try{
    const slots=readSlots(info()),i=selected();
    // Новый слот получает общий фон до переключения редактора на целевой слой.
    const base=target()!==255&&(slots?.[i]===-1||(slots?.[i]===255&&metadata(i)?.count===0))?{...capture('auto','all'),layer:255,panels:[null,null],only:false,name:title()||'Слот '+(i+1)}:null;
    // Never regenerate on save: retain every manual brush edit in the current draft.
    if(!movieOn()||scope()!==target()||editingKey!==draftKey()){
      if(!editorOpen&&target()!==255&&($('#layerAutoKind').value||'smart')!=='manual')createAuto();
      else openLayer();
    }
    await run('save',base);
  }catch(e){error(e);}};
  $('#bankFollow').onchange=async e=>{
    if(pending)return;
    const on=e.target.checked;setFollow(on);
    if(on&&link.connected){pending=true;try{await prepare();}catch(err){setFollow(false);error(err);}finally{pending=false;release();link.write('INFO');}}
    refresh();
  };
  function shownLayer(){
    const i=Number(info().slot);
    return modifierProfile(info().mods,variants(i).map(v=>v.layer))??activeLayer();
  }
  function followColors(){
    const i=Number(info().slot),l=shownLayer(),p=layerCache(i,l)?.profile||entry(i)?.profile;
    return p&&!p.only&&(p.layer===255||p.layer===l)?frameColors(p,leds,performance.now(),-1):frameColors({frames:[blank],period:1000},leds,0,0);
  }
  function card(name,desc,data,active,fn){
    const b=action('',fn);b.className='bank-card';b.setAttribute('aria-pressed',String(active));b.title=name+' · '+desc;
    if(data){const cv=el('canvas');thumbnail(cv,data,leds);b.append(cv);}
    b.append(el('strong',name),el('small',desc));
    return b;
  }
  function drawLibrary(){
    $('#librarySize').textContent=String(clips.length);
    $('#libraryDelete').disabled=libraryIndex<0;
    $('#libraryCards').replaceChildren(...clips.map((v,i)=>card(v.name,describe(v),v,i===libraryIndex,()=>{
      libraryIndex=i;load(v);drawLibrary();status('Открыто из библиотеки. Для переноса выбери свободный слот.');
    })));
  }
  function describe(v){
    const rgb=v.only?'':v.frames.length>1?'Анимация':'Цвет';
    return [rgb,v.panels?.some(Boolean)?'OLED':'',v.only?'':label(v.layer)].filter(Boolean).join(' · ');
  }
  function showCards(force=false){
    const slots=readSlots(info()),i=selected();
    const signature=[info().bank,info().bmeta,info().slot,info().screens,info().blayers,main(),i].join('/');
    if(!force&&previous===signature)return;
    previous=signature;
    const list=$('#bankCards');list.replaceChildren();
    if(!slots){$('#bankCapacity').textContent='Не подключено';list.append(card('Черновик','На этом ПК',null,true,()=>{}));return;}
    const used=slots.filter(x=>x>=0).length;
    const bytes=[0,0];
    slots.forEach((v,j)=>{
      const m=metadata(j);
      if(v>=0&&m)for(let k=0;k<2;k++)bytes[k]+=9+m.count*81+((m.mask&(1<<k))?1026:0);
    });
    if(main()==='R')bytes.reverse();
    $('#bankCapacity').textContent=used+' / '+slots.length+' · свободно '+(slots.length-used)+
      (info().bmeta?' · данные Л '+bytes[0]+' Б / П '+bytes[1]+' Б':'');
    slots.forEach((v,j)=>{
      if(v>=0)drafts.delete(j);
      if(v<0 && j!==i&&!drafts.has(j))return;
      const cache=v>=0?entry(j):null,m=metadata(j), count=variants(j).length;
      const desc=v<0?'Для записи':cache?.profile?describe(cache.profile):
        (m?.mask&4)?'Только OLED':label(v)+((m?.mask&3)?' · OLED':'');
      const active=+info().slot===j||info().screens?.split(',').includes(String(j));
      list.append(card((active?'● ':'')+(j+1)+' · '+(v<0?'Свободно':cache?.name||'Слот'),desc+(count?' · слоёв '+count:''),cache?.profile,i===j,()=>{
        if(pending)return;
        if(editorOpen)rememberDraft();
        $('#bankSlot').value=String(j);
        if(editorOpen){$('#bankName').value=cache?.name||'';openLayer(false);return;}
        if(cache?.profile)load(cache.profile);
        else if(count){paint.setScope(variants(j)[0].layer);selectLayer();}
        $('#bankName').value=cache?.name||'';
        status(v<0?'Слот для записи.':cache?.profile?'Открыта копия с этого ПК. Для запуска нажми «Включить слот».':'Профиль можно включить. Копии кадров на этом ПК нет.');
        refresh();
      }));
    });
  }
  function refresh(force=false){
    const slots=readSlots(info());
    if(lastInfo!==info().bank){
      if(slots && (lastInfo===''||selected()>=slots.length)){
        $('#bankSlot').value=String(Math.max(0,slots.findIndex(v=>v>=0)));
        $('#bankName').value=entry(selected())?.name||'';
      }
      if(!slots)drafts.clear();
      lastInfo=info().bank||'';
      if(editorOpen&&editingKey&&editingKey!==draftKey()&&!pending){openLayer();return;}
    }
    const ready=link.connected&&!!slots&&info().fw!=='demo'&&!pending;
    const occupied=ready&&slots[selected()]>=0,modern=ready&&slots.length===16;
    $('#bankSave').disabled=!ready;
    $('#bankPlay').disabled=!occupied;
    $('#bankRename').disabled=!occupied;
    $('#bankDelete').disabled=!occupied||!modern;
    $('#bankCopy').disabled=!occupied||!(scope()===255?entry(selected()):layerCache(selected(),scope()))?.profile;
    $('#stopPanels').disabled=!modern;
    $('#bankAdd').disabled=!ready||!slots.includes(-1);
    $('#bankMode').disabled=pending;
    $('#pushPaint').disabled=pending || displayOnly();
    $('#bankHint').textContent=!slots?'Сохраняй проекты в библиотеку ПК. Для записи подключи главную плату с прошивкой 0.8.0.':
      slots.length===4?'Доступны 4 старых слота. Для 16 слотов, OLED и покадровой записи обнови обе платы до 0.8.0.':
      displayOnly()?'Подсветка останется прежней. Открой «Анимации OLED» и выбери хотя бы один экран.':
      'Слот '+(selected()+1)+' · '+label(scope())+
      '. Запись меняет только выбранный слой. «Все слои» задаёт общий фон, OLED и не удаляет отдельные слои.';
    showCards(force===true);
    drawLayerList();refreshAuto();
  }
  function drawLayerList(){
    const list=$('#bankLayerList');
    const selector=$('#bankScope');
    const options=Array.from($('#paintScope').options||[]);
    selector.replaceChildren(...options.map(o=>new Option(o.textContent,o.value)));
    selector.value=$('#paintScope').value;
    selector.disabled=pending||displayOnly();
    const slots=readSlots(info()),i=selected(),all=layerEntries(info());
    const own=variants(i);
    const layers=[255,...own.filter(v=>!hotkeyFor(v.layer)).map(v=>v.layer)];
    const legacy=slots?.[i];
    if(legacy>=0&&legacy<32&&!layers.includes(legacy))layers.push(legacy);
    list.replaceChildren(...layers.map(layer=>{
      const opt=Array.from($('#paintScope').options||[]).find(o=>o.value===String(layer));
      const b=action((layer===255?'Общий':opt?.textContent||'Слой '+layer),()=>{
        if(pending)return;
        if(editorOpen){$('#layerAutoTarget').value=String(layer);openLayer();return;}
        paint.setScope(layer);selectLayer();
      });
      if(scope()===layer)b.className+=' active';
      b.disabled=pending;
      return b;
    }));
    list.hidden=!own.length&&!(legacy>=0&&legacy<32);
    $('#bankLayerStatus').textContent=!slots?'Подключи клавиатуру, чтобы записать раскраску.':all?
      (own.length+' настроек слоёв и хоткеев · '+all.length+'/16 дополнительных записей занято'):
      'Для независимых слоёв в одном слоте нужна прошивка 0.8.1 на обеих платах.';
  }
  function selectLayer(){
    if(editorOpen){$('#layerAutoTarget').value=String(scope());openLayer();return;}
    setFollow(false);
    const i=selected(),layer=scope();
    const cached=layer===255?entry(i):layerCache(i,layer);
    if(cached?.profile && (cached.profile.layer===layer)){
      const p=structuredClone(cached.profile);
      if(!p.only){
        $('#bankMode').value='movie';clip={frames:p.frames,period:p.period,hold:p.hold};
        cursor=0;running=clip.frames.length>1;started=performance.now();undo.length=0;
        drawFrames();
      }
      if(layer===255){panels=p.panels||[null,null];drawPanels();}
      status('Открыт '+label(layer)+' в слоте '+(i+1)+'.');
    }else if(layer!==255){
      status('Настрой '+label(layer)+' и запиши в этот же слот. Другие слои сохранятся.');
    }
    refresh();
  }
  function draft(copy=false){
    const slots=readSlots(info());
    if(slots?.[selected()]===-1)drafts.add(selected());
    let i=slots?.findIndex((v,j)=>v===-1&&!drafts.has(j))??-1;
    if(i<0)i=slots?.indexOf(-1)??-1;
    if(i>=0)drafts.add(i);
    if(i<0){status('Нет свободных слотов. Сохрани проект в библиотеку ПК.',true);return;}
    if(editorOpen){
      const copyClip=copy&&movieOn()?structuredClone(clip):null,oldTitle=title();
      rememberDraft();$('#bankSlot').value=String(i);$('#bankName').value=copyClip?(oldTitle+' · копия').slice(0,36):'';
      if(copyClip)layerDrafts.set(draftKey(),{clip:copyClip,cursor});
      openLayer(false);return;
    }
    const source=scope()===255?entry(selected()):layerCache(selected(),scope());
    if(copy && source?.profile){load(source.profile);$('#bankName').value=((source.name||source.profile.name)+' · копия').slice(0,36);}
    $('#bankSlot').value=String(i);
    if(!copy&&source&&title()===source.name)$('#bankName').value='';
    status('Слот '+(i+1)+' выбран. Нажми «Записать в клавиатуру», когда всё готово.');
    refresh();
  }
  function mark(){
    undo.push({clip:structuredClone(clip),cursor});
    if(undo.length>24)undo.shift();
  }
  function drawFrames(){
    $('#movieEdit').hidden=!movieOn();
    $('#movieRun').textContent=running?'Ⅱ Пауза':'▶ Смотреть';
    $('#movieTime').value=clip.period/1000;
    $('#movieBlend').value=clip.hold?'hold':'smooth';
    $('#movieAdd').disabled=$('#movieCopy').disabled=clip.frames.length===8;
    $('#movieDrop').disabled=clip.frames.length===1;
    $('#movieUndo').disabled=!undo.length;
    if(movieOn())$('#paintUndo').disabled=!undo.length;
    $('#movieLeft').disabled=cursor===0;$('#movieRight').disabled=cursor===clip.frames.length-1;
    $('#movieFrames').replaceChildren(...clip.frames.map((f,i)=>card(String(i+1),'',{frames:[f]},cursor===i,()=>{cursor=i;changed();})));
  }
  function changed(play=false){
    setFollow(false);
    running=play;started=performance.now();
    rememberDraft();drawFrames();refresh();live();
  }
  function replaceFrame(f){if(pending)return;mark();clip.frames[cursor]=f;changed();}
  const painter={paint:map=>replaceFrame(paintMovie(clip.frames[cursor],map)),clear:()=>replaceFrame(blank),undo:()=>$('#movieUndo').onclick(),canUndo:()=>!!undo.length};
  const duration=v=>Math.min(60000,Math.max(400,Math.round((Number(v)||1)*1000)));
  $('#movieCreate').onclick=()=>{
    mark();clip={frames:[blank],period:2000,hold:false};cursor=0;
    $('#bankMode').value='movie';changed();
  };
  $('#moviePreset').onchange=e=>{
    const id=e.target.value;if(!id)return;
    mark();clip=id==='base'?capture('auto'):clipPreset(id,leds);cursor=0;e.target.value='';changed(true);
  };
  $('#movieTime').onchange=e=>{mark();clip.period=duration(e.target.value);changed(running);};
  $('#movieBlend').onchange=e=>{mark();clip.hold=e.target.value==='hold';changed(running);};
  $('#movieRun').onclick=()=>changed(!running);
  for(const name of ['Add','Copy','Drop','Left','Right'])button('movie'+name).onclick=()=>{
    mark();const f=clip.frames;
    if(name==='Drop'){f.splice(cursor,1);cursor=Math.min(cursor,f.length-1);}
    else if(name==='Add'||name==='Copy'){f.splice(cursor+1,0,name==='Add'?blank:f[cursor]);cursor++;}
    else {const j=cursor+(name==='Right'?1:-1);[f[cursor],f[j]]=[f[j],f[cursor]];cursor=j;}
    changed();
  };
  $('#movieUndo').onclick=()=>{if(undo.length){({clip,cursor}=undo.pop());changed();}};
  $('#bankMode').onchange=()=>{
    if(displayOnly())$('#panelFold').open=true;
    changed(movieOn()&&clip.frames.length>1);
  };

  function drawPanels(){
    $('#panelBadge').textContent=['Л','П'].filter((_,i)=>panels[i]).join(' + ')||'Не менять';
    panelUI.forEach(({cv,select,time},i)=>{
      const p=panels[i];
      select.value=p?.type||'off';time.disabled=!p;time.value=(p?.period||1000)/1000;
      drawPanel(cv,p?.frames[0]);
    });
  }
  for(const [i,name] of ['Левый','Правый'].entries()){
    const row=el('div'),select=el('select'),time=el('input'),cv=el('canvas'),file=el('input');
    row.className='row wrap slot-oled';cv.width=64;cv.height=16;
    time.type='number';time.min=.4;time.max=60;time.step=.1;time.title='Длительность цикла в секундах';
    file.type='file';file.accept='image/gif,image/webp,image/png,image/jpeg';
    for(const [v,t] of Object.entries({off:'Не менять',wave:'Волна',scan:'Сканер',file:'Мой GIF / фото'}))select.append(new Option(t,v));
    select.onchange=()=>{
      const v=select.value;
      if(v==='file'){drawPanels();file.click();return;}
      panels[i]=v==='off'?null:{...panelPreset(v),type:v};drawPanels();
    };
    file.onchange=async()=>{
      const f=file.files[0];if(!f)return;
      try{panels[i]={...await decodePanel(f),type:'file'};status(name+' OLED · '+f.name);}
      catch(e){error(e);}finally{file.value='';drawPanels();}
    };
    time.onchange=()=>{if(panels[i])panels[i].period=duration(time.value);drawPanels();};
    row.append(el('b',name),cv,select,action('GIF / фото…',()=>file.click()),file,time,el('span','с'),
      action('На оба',()=>{if(panels[i]){panels[1-i]=structuredClone(panels[i]);drawPanels();}}));
    $('#slotPanels').append(row);panelUI.push({cv,select,time});
  }
  const timer=setInterval(()=>{
    if(visible()&&$('#panelFold').open)panels.forEach((v,i)=>{
      if(v)drawPanel(panelUI[i].cv,v.frames[Math.floor(performance.now()%v.period*8/v.period)]);
    });
  },65);
  timer?.unref?.();
  function project(){
    const only=displayOnly();
    if(only&&!panels.some(Boolean))throw Error('Выбери анимацию хотя бы для одного OLED.');
    const layer=only||$('#paintScope').value==='all'?255:+$('#paintScope').value;

    const data=only?{frames:[blank],period:1000}:movieOn()?clip:capture(mode());
    return structuredClone({...data,layer,panels:layer===255?panels:[null,null],only,name:title()||('Проект '+(clips.length+1))});
  }
  function load(v){
    rememberDraft();setFollow(false);
    const p=structuredClone(v);
    $('#bankName').value=p.name;
    $('#bankMode').value=p.only?'none':'movie';
    panels=p.panels||[null,null];$('#panelFold').open=panels.some(Boolean);
    paint.setScope(p.layer);
    if(editorOpen){$('#layerAutoTarget').value=String(p.layer);editingKey=draftKey();}
    if(!p.only)clip={frames:p.frames,period:p.period,hold:p.hold};
    cursor=0;running=!p.only&&clip.frames.length>1;started=performance.now();undo.length=0;
    drawFrames();drawPanels();refresh();
  }
  $('#librarySave').onclick=async()=>{
    try{const p=project();clips.push(p);libraryIndex=clips.length-1;await persist();drawLibrary();status('Сохранено на ПК · '+p.name);}
    catch(e){error(e);}
  };
  $('#libraryDelete').onclick=async()=>{
    if(libraryIndex<0||!window.confirm('Удалить проект из библиотеки ПК?'))return;
    clips.splice(libraryIndex,1);libraryIndex=-1;await persist();drawLibrary();
  };
  $('#bankRename').onclick=async()=>{
    if(!title())return status('Введи название.',true);
    const i=selected(),v=entry(i)||{};
    v.name=title();v.crc=metadata(i)?.crc;
    if(v.profile)v.profile.name=v.name;
    memory[key(i)]=v;await persist();refresh(true);status('Название сохранено на этом ПК.');
  };
  $('#bankAdd').onclick=()=>draft();
  $('#bankCopy').onclick=()=>draft(true);
  async function run(op,base=null){
    const slots=readSlots(info()),i=selected(),k=key(i);
    if(!slots||pending||!link.connected||!Number.isInteger(i)||i<0||i>=slots.length)return;
    try {
      let profile,wire,mask=metadata(i)?.mask||0;
      if(op==='save'){
        profile=project();
        if(!title())profile.name='Слот '+(i+1);
        wire=toDevice(profile,leds,main(),cal());
        mask=(wire.panels[0]?1:0)|(wire.panels[1]?2:0)|(profile.only?4:0);
        const all=layerEntries(info());
        if(hotkeyFor(profile.layer)&&!supported(hotkeyFor(profile.layer)))throw Error('Для этого сочетания обнови обе платы до 0.8.4.');
        if(profile.layer!==255&&!all)throw Error('Для записи отдельных слоёв обнови обе платы до 0.8.1.');
        const existing=profile.layer===255?!!metadata(i)?.count || (slots.length===4&&slots[i]>=0):
          variants(i).some(v=>v.layer===profile.layer);
        if(profile.layer!==255&&!existing&&all.length===16)throw Error(bankErrors['ERR BANK layers full']);
        if(slots.length===4&&(mask||profile.hold||![1,8].includes(profile.frames.length)))throw Error('Обнови обе платы до 0.8.0.');
        const dark=!profile.only&&wire.frames.every(f=>f===blank);
        const missingPanels=profile.layer===255&&!profile.only&&(metadata(i)?.mask&3)&&!entry(i)?.profile;
        if(missingPanels&&!window.confirm('В этом слоте есть OLED-анимации без копии на ПК. Перезапись общего фона удалит их. Продолжить?'))return;
        if((existing||dark)&&!window.confirm((dark?'В выбранном профиле светодиоды погаснут. ':'')+
          (existing?'Заменить ':'Записать ')+label(profile.layer)+' в слоте '+(i+1)+' на обеих платах? Остальные слои не изменятся.'))return;
      }
      if(op==='drop'&&(!hotkeyFor(target())||Number(info().hotkeys)<2||!window.confirm('Удалить раскраску '+label(target())+' из выбранного слота?')))return;
      if(op==='delete'&&!window.confirm('Удалить слот '+(i+1)+' с обеих плат?'))return;
      pending=true;refresh();status('Жду ответа клавиатуры…');
      if(['play','save'].includes(op)&&!(mask&4))await prepare();
      if(op==='drop'){
        const l=target();await link.request('BANK DROP '+i+' '+l,'OK BANK DROP '+i+' '+l,45000);
        if(memory[k]?.layers)delete memory[k].layers[l];layerDrafts.delete(draftKey(i,l));
        editingKey=null;await persist();status('Раскраска сочетания удалена. Остальные слои и OLED сохранены.');
      }else if(op==='delete'){
        await link.request('BANK DELETE '+i,'OK BANK DELETE '+i,45000);
        delete memory[k];for(const d of layerDrafts.keys())if(d.startsWith(k+':'))layerDrafts.delete(d);editingKey=null;await persist();$('#bankName').value='';status('Слот удалён с обеих плат.');
      }else if(op==='stop'){
        await link.request('BANK STOP');status('Автономные анимации OLED остановлены.');
      }else{
        if(op==='save'){
          if(base){
            const crc=await writeBank(link,i,toDevice(base,leds,main(),cal()),status,slots.length);
            memory[k]={...memory[k],name:base.name,profile:base,crc};await persist();
          }
          const crc=await writeBank(link,i,wire,status,slots.length);
          const prev=memory[k]||{};
          if(profile.layer===255)memory[k]={...prev,name:profile.name,profile,crc};
          else memory[k]={...prev,name:profile.name,layers:{...prev.layers,[profile.layer]:{profile,crc}}};
          if(editingKey===draftKey(i,profile.layer))rememberDraft();
          await persist();
        }else await link.request('BANK PLAY '+i);
        if(mask&3)disableScreens(mask);
        if(!(mask&4))setFollow(true);
        status((op==='save'?'Обе платы подтвердили запись':'Включена память')+' · слот '+(i+1)+
          ((mask&4)?' · только OLED':(profile?.layer??slots[i])!==255?' · на слое '+(profile?.layer??slots[i]):''));
      }
    }catch(e){error(e);}
    finally{
      if(pending){pending=false;release();refresh(true);if(link.connected)link.write('INFO');}
    }
  }
  $('#bankSave').onclick=()=>run('save');
  $('#bankPlay').onclick=()=>run('play');
  $('#bankDelete').onclick=()=>run('delete');
  $('#stopPanels').onclick=()=>run('stop');
  $('#paintScope').addEventListener('change',selectLayer);
  $('#bankScope').onchange=e=>{paint.setScope(e.target.value==='all'?255:Number(e.target.value));selectLayer();live();};
  drawFrames();drawPanels();drawLibrary();refresh();
  return {refresh,displayOnly,enterEditor,leaveEditor,shownLayer,following:()=>following,setFollow,painter:()=>movieOn()?painter:null,
    colors:()=>following?followColors():movieOn()?frameColors(clip,leds,performance.now()-started,running?-1:cursor):null};
}
