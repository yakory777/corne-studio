import {layerPositions,layerProfile} from './layer-light.js';
import {readSlots,slotMeta,layerEntries,writeBank,bankErrors} from './bank.js';
import {blank,frameColors,paintMovie,clipPreset,panelPreset,drawPanel,decodePanel,thumbnail,toDevice} from './slot-media.js';

export function initSlots({$,leds,settings,saveSettings,info,link,main,cal,paint,capture,live,busy,prepare,release,disableScreens,visible,layers=()=>[],activeLayer=()=>0,followChanged=()=>{}}) {
  const button=id=>$('#'+id);
  const el=(tag,label)=>{const v=document.createElement(tag);if(label)v.textContent=label;return v;};
  const action=(title,fn)=>{const b=el('button',title);b.className='btn';b.onclick=fn;return b;};
  const selected=()=>Number($('#bankSlot').value);
  const mode=()=>$('#bankMode').value;
  const title=()=>$('#bankName').value.trim().slice(0,36);
  const status=(msg,err=false)=>{const v=$('#bankStatus');v.textContent=msg;v.dataset.error=String(err);};
  const error=e=>status(bankErrors[e.message]||(e.message.startsWith('Нет ответа')?'Нет подтверждения от плат. Проверьте подключение.':e.message),true);
  const label=v=>v===255?'Все слои':'Слой '+v;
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
  let following=false,autoSignature='';
  function setFollow(on){
    on=!!on;if(on!==following){following=on;followChanged(on);}
    $('#bankFollow').checked=on;
  }
  function refreshAuto(){
    const list=layers(),sel=$('#layerAutoTarget'),sig=JSON.stringify(list);
    if(sig!==autoSignature){
      const prev=sel.value;autoSignature=sig;
      sel.replaceChildren(...list.map((l,i)=>new Option(l.name||'Слой '+i,String(i))));
      sel.value=list[Number(prev)]&&prev!==''?prev:String(list.length>1?1:0);
    }
    let count=0;
    try{count=layerPositions(list,Number(sel.value),$('#layerAutoKind').value||'smart').positions.size;}catch{}
    $('#layerAutoCount').textContent=count+' клавиш';
    $('#layerAutoPreview').disabled=pending||!count;
    $('#layerAutoSave').disabled=pending||!count||!link.connected||!layerEntries(info());
    const i=info(),l=activeLayer();
    const cached=layerCache(Number(i.slot),l)?.profile||entry(Number(i.slot))?.profile;
    const hasPreview=!!cached&&!cached.only&&(cached.layer===255||cached.layer===l);
    $('#layerAutoStatus').textContent=following?
      'Активный слой: '+(list[l]?.name||l)+' · '+(+i.slot>=0?'слот '+(+i.slot+1):'слот не включён')+
      (i.bankrec!==undefined?' · запись '+i.bankrec:'')+(i.host_led==='1'?' · поток ПК ещё активен':' · управление прошивкой')+(hasPreview?'':' · нет локальной копии кадра'):
      'Выбери слой и цвет. При удержании клавиши включится его профиль, при отпускании — общий фон.';
  }
  function createAuto(){
    const index=Number($('#layerAutoTarget').value);
    const {profile,positions}=layerProfile({layers:layers(),leds,index,kind:$('#layerAutoKind').value||'smart',
      color:$('#layerAutoColor').value,background:$('#layerAutoBg').value,brightness:$('#layerAutoBright').value});
    setFollow(false);paint.setScope(index);mark();clip=profile;cursor=0;running=false;started=performance.now();
    $('#bankMode').value='movie';drawFrames();refresh();status('Готово: '+positions.size+' клавиш. Запиши профиль в слот.');
  }
  $('#layerAutoTarget').onchange=refreshAuto;$('#layerAutoKind').onchange=refreshAuto;
  $('#layerAutoPreview').onclick=()=>{try{createAuto();}catch(e){error(e);}};
  $('#layerAutoSave').onclick=async()=>{try{
    const slots=readSlots(info()),i=selected();
    // Новый слот получает общий фон до переключения редактора на целевой слой.
    const base=(slots?.[i]===-1||(slots?.[i]===255&&metadata(i)?.count===0))?{...capture('auto','all'),layer:255,panels:[null,null],only:false,name:title()||'Слот '+(i+1)}:null;
    createAuto();await run('save',base);
  }catch(e){error(e);}};
  $('#bankFollow').onchange=async e=>{
    if(pending)return;
    const on=e.target.checked;setFollow(on);
    if(on&&link.connected){pending=true;try{await prepare();}catch(err){setFollow(false);error(err);}finally{pending=false;release();link.write('INFO');}}
    refresh();
  };
  function followColors(){
    const i=Number(info().slot),l=activeLayer(),p=layerCache(i,l)?.profile||entry(i)?.profile;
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
    if(!slots){$('#bankCapacity').textContent='Библиотека ПК';return;}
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
        $('#bankSlot').value=String(j);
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
    const layers=[255,...own.map(v=>v.layer)];
    const legacy=slots?.[i];
    if(legacy>=0&&legacy<32&&!layers.includes(legacy))layers.push(legacy);
    list.replaceChildren(...layers.map(layer=>{
      const opt=Array.from($('#paintScope').options||[]).find(o=>o.value===String(layer));
      const b=action((layer===255?'Общий':opt?.textContent||'Слой '+layer),()=>{
        if(pending)return;
        paint.setScope(layer);selectLayer();
      });
      if(scope()===layer)b.className+=' active';
      b.disabled=pending;
      return b;
    }));
    $('#bankLayerStatus').textContent=all?
      (own.length+' отдельных слоёв в слоте · '+all.length+'/16 дополнительных записей занято'):
      'Для независимых слоёв в одном слоте нужна прошивка 0.8.1 на обеих платах.';
  }
  function selectLayer(){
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
    $('#movieLeft').disabled=cursor===0;$('#movieRight').disabled=cursor===clip.frames.length-1;
    $('#movieFrames').replaceChildren(...clip.frames.map((f,i)=>card(String(i+1),'',{frames:[f]},cursor===i,()=>{cursor=i;changed();})));
  }
  function changed(play=false){
    setFollow(false);
    running=play;started=performance.now();
    drawFrames();refresh();live();
  }
  function replaceFrame(f){mark();clip.frames[cursor]=f;changed();}
  const painter={paint:map=>replaceFrame(paintMovie(clip.frames[cursor],map)),clear:()=>replaceFrame(blank)};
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
    setFollow(false);
    const p=structuredClone(v);
    $('#bankName').value=p.name;
    $('#bankMode').value=p.only?'none':'movie';
    panels=p.panels||[null,null];$('#panelFold').open=panels.some(Boolean);
    paint.setScope(p.layer);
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
        if(profile.layer!==255&&!all)throw Error('Для записи отдельных слоёв обнови обе платы до 0.8.1.');
        const existing=profile.layer===255?!!metadata(i)?.count || (slots.length===4&&slots[i]>=0):
          variants(i).some(v=>v.layer===profile.layer);
        if(profile.layer!==255&&!existing&&all.length===16)throw Error(bankErrors['ERR BANK layers full']);
        if(slots.length===4&&(mask||profile.hold||![1,8].includes(profile.frames.length)))throw Error('Обнови обе платы до 0.8.0.');
        const dark=!profile.only&&wire.frames.every(f=>f===blank);
        if((existing||dark)&&!window.confirm((dark?'В выбранном профиле светодиоды погаснут. ':'')+
          (existing?'Заменить ':'Записать ')+label(profile.layer)+' в слоте '+(i+1)+' на обеих платах? Остальные слои не изменятся.'))return;
      }
      if(op==='delete'&&!window.confirm('Удалить слот '+(i+1)+' с обеих плат?'))return;
      pending=true;refresh();status('Жду ответа клавиатуры…');
      if(['play','save'].includes(op)&&!(mask&4))await prepare();
      if(op==='delete'){
        await link.request('BANK DELETE '+i,'OK BANK DELETE '+i,45000);
        delete memory[k];await persist();$('#bankName').value='';status('Слот удалён с обеих плат.');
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
  return {refresh,displayOnly,following:()=>following,setFollow,painter:()=>movieOn()?painter:null,
    colors:()=>following?followColors():movieOn()?frameColors(clip,leds,performance.now()-started,running?-1:cursor):null};
}
