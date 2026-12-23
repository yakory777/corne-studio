import {initScreenDesigner} from './screen-designer.js';
import {makePage} from './oled.js';

export function initDuo(ctx){
  const {$,link,settings,toast}=ctx;
  const primary=$('#designerPrimary');
  const secondary=primary.cloneNode(true);
  secondary.id='designerPeer';
  secondary.querySelectorAll('[id]').forEach(el=>el.id='peer-'+el.id);
  primary.after(secondary);
  const peer=q=>secondary.querySelector('#peer-'+q.slice(1));
  let chosen=0;
  const panels=[primary,secondary], cards=[$('#duo0'),$('#duo1')];
  function choose(i){
    chosen=i;
    panels.forEach((p,j)=>{p.hidden=i!==j;cards[j].setAttribute('aria-pressed',String(i===j));});
    $('#legacyBlock').hidden=i===1;
  }
  cards.forEach((c,i)=>c.onclick=()=>choose(i));
  choose(0);
  let lastAck,changedAt,confirmed;
  function resetDelivery(){
    lastAck=Number(ctx.info().oled_ack)||0;
    changedAt=performance.now();
    confirmed=false;
  }
  resetDelivery();
  const designs=panels.map((panel,i)=>initScreenDesigner({
    ...ctx,root:panel,$:i?peer:$,remote:!!i,
    storageKey:i?'secondDesign':'screenDesign',
    currentTab:()=>chosen===i?ctx.currentTab():'',
    summary:cards[i].querySelector('canvas'),
    visible:()=>ctx.currentTab()==='screen',
    canImage:()=>i?ctx.info().oled2==='1':ctx.info().img==='1',
    onToggle:i?resetDelivery:undefined,
    onEnable:i?()=>{}:ctx.onEnable,
    vars:()=>({...ctx.vars(),side:ctx.side()===(i?'right':'left')?'L':'R'}),
  }));
  function refresh(){
    const info=ctx.info();
    const on=!!designs[1].enabled(), demo=info.fw==='demo';
    const old=link.connected && !!info.fw && info.oled2!=='1';
    const side=ctx.side()==='left'?'правый':'левый';
    const ack=Number(info.oled_ack)||0;
    const now=performance.now();
    let status='Показ выключен', detail='Страницы сохранены. Чтобы показать их на клавиатуре, включите '+side+' экран.';
    let warn=false;
    if(!on || !link.connected || old || demo || !info.fw) resetDelivery();
    if(old){
      status='Нужна прошивка';
      detail='На главной плате '+info.fw+' без поддержки второго OLED. Соберите текущий проект и прошейте обе половины из комплекта main-'+ctx.side()+' (0.6.0 или новее).';
      warn=true;
    }else if(on && (!link.connected || !info.fw)){
      status=link.connected?'Жду INFO':'Ожидание USB';
      detail='Показ сохранён. Отправка начнётся после подключения главной половины и проверки прошивки.';
    }else if(on && demo){
      status='Демо';
      detail='Предпросмотр без отправки на клавиатуру.';
    }else if(on){
      // INFO reports a lifetime counter. Only a new acknowledgement proves delivery.
      if(ack!==lastAck){
        confirmed=ack>lastAck;
        lastAck=ack;
        changedAt=now;
      }
      const elapsed=now-changedAt;
      if(+info.oled_err){
        status='Ошибка BLE '+info.oled_err;
        detail='Передача не удалась. Проверьте прошивку второй половины и повторите отправку.';
        warn=true;
      }else if(info.peer_rgb==='0' && elapsed>5000){
        status='Нет связи по BLE';
        detail='Главная плата не видит службу экрана второй половины. Проверьте питание и версию второй прошивки.';
        warn=true;
      }else if(elapsed>(confirmed?18000:9000)){
        status='Нет подтверждения';
        detail='Остановите эффекты подсветки с ПК и повторите отправку. Проверьте, что обе платы прошиты из одной сборки.';
        warn=true;
      }else if(confirmed){
        status='Получено кадров · '+ack;
        detail='Вторая половина подтвердила приём. Если экран чёрный, проверьте его яркость и ночной режим.';
      }else{
        status='Жду подтверждения';
        detail='Отправляю страницу по BLE. Проверяю получение нового кадра.';
      }
    }
    cards.forEach((c,i)=>{
      const left=ctx.side()===(i?'right':'left');
      c.style.order=left?'0':'1';
      c.querySelector('b').textContent=(left?'Левый':'Правый')+(i?' · BLE':' · USB');
      c.querySelector('small').textContent=i?status:!designs[i].enabled()?'Только макет':
        !link.connected?'Ожидание USB':demo?'Демо':info.img==='1'?'Показ включён':'Жду поддержки изображения';
    });
    $('#duoStatus').textContent=!link.connected?'Предпросмотр без клавиатуры':
      demo?'Демо':info.fw?'Прошивка '+info.fw:'Жду INFO';
    $('#peerOn').textContent=!on?'Включить '+side+' экран':old||!link.connected?'Показ сохранён':'Отправить повторно';
    $('#peerOn').disabled=on && (old || !link.connected);
    $('#peerNote').textContent=detail;
    $('#peerNote').dataset.warn=String(warn);
    $('#peerFirmware').hidden=!old && !warn;
  }
  $('#peerFirmware').onclick=()=>ctx.openFirmware();
  $('#peerOn').onclick=()=>{designs[1].enable();refresh();};
  $('#copyPage').onclick=()=>{designs[1-chosen].append(designs[chosen].current());choose(1-chosen);toast('Копия добавлена на второй экран');};
  const pairs=[['Рабочий стол','layerdots','cpugraph'],['Печать','keysmap','tempo'],['Орбита','orbit','segclock'],['Системы','gauges','scope'],['Вечер','skyline','analog'],['Фокус','focus2','ripples'],['САПР','layerdots','tips']];
  for(const [name,a,b] of pairs){
    const button=document.createElement('button');button.className='btn';button.textContent=name;
    button.onclick=()=>{designs[0].append(makePage(a));designs[1].append(makePage(b));toast(designs.every(d=>d.enabled())?'Обе страницы добавлены в показ':'Страницы добавлены. Для показа нажмите «Включить оба».');};
    $('#duoPairs').append(button);
  }
  $('#bothOn').onclick=()=>{
    designs.forEach(d=>d.enable());refresh();
  };
  $('#bothOff').onclick=()=>{designs.forEach(d=>d.stop());refresh();};
  refresh();setInterval(()=>{if(ctx.currentTab()==='screen')refresh();},900);
  return {...designs[0],disableSide:i=>designs[i].disable(),refreshLayers:()=>designs.forEach(d=>d.refreshLayers()),trigger:n=>designs.forEach(d=>d.trigger(n)),resend:()=>{resetDelivery();designs.forEach(d=>d.resend());refresh();}};
}
