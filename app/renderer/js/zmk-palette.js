import { hsv, hexToRgb, rgbToHex } from './effects.js';

// HEX represents the pigment at full value. Brightness is an independent limiter.
export function hueSat(hex,keepHue=0){
  if(!/^#?[0-9a-f]{6}$/i.test(hex)) return null;
  const [r,g,b]=hexToRgb(hex), max=Math.max(r,g,b), d=max-Math.min(r,g,b);
  if(!max) return null;
  if(!d) return [keepHue,0];
  const sector=max===r?(g-b)/d:max===g?2+(b-r)/d:4+(r-g)/d;
  return [(Math.round(sector*60)+360)%360,Math.round(100*d/max)];
}
export function palettePoint(x,y){
  const clamp=n=>Math.min(1,Math.max(0,n));
  return [Math.min(359,Math.round(360*clamp(x))), Math.round(100*(1-clamp(y)))];
}

export function initPalette({$,send,ready,drawGallery}){
  const wheel=$('#zmkWheel'), marker=wheel.querySelector('i'), hex=$('#zmkHex');
  const picker=$('#zmkPicker'), level=$('#hsbB'), state=$('#zmkState');
  let h=0,s=100,b=30,drag=null,queued=null,inFlight=false,timer,epoch=0;
  let lastBrightness=30,confirmed=[h,s,b];
  let expected='',until=0;
  const buttons=[];
  const value=()=>[h,s,b].join(' ');
  function paint(){
    if(b>0)lastBrightness=b;
    const color='#'+rgbToHex(hsv(h,s/100));
    marker.style.left=h/3.6+'%';
    marker.style.top=(100-s)+'%';
    marker.style.background=color;
    picker.value=color;
    if(document.activeElement!==hex)hex.value=color.toUpperCase();
    level.value=String(b);
    $('#zmkValues').textContent=h+'° · '+s+'%';
    $('#zmkLevel').textContent=b+'%';
    for(const [el,tone] of buttons)el.setAttribute('aria-pressed',String(color===tone));
    drawGallery(h,s,b);
  }
  async function flush(){
    timer=null;
    if(inFlight||!queued)return;
    const job=queued;
    queued=null;
    if(!ready()){state.textContent='Подключите клавиатуру';return;}
    inFlight=true;
    state.textContent='Отправляю…';
    try{
      const ok=(!job.solid || await send('EFS 0')) && job.epoch===epoch && await send('HSB '+job.color);
      if(job.epoch!==epoch)return;
      if(ok){
        confirmed=job.color.split(' ').map(Number);
        expected=job.color;until=performance.now()+2000;
        state.textContent='Команда принята';
      }else state.textContent='Проверьте соединение';
    }finally{
      inFlight=false;
      if(queued && !timer)timer=setTimeout(flush,0);
    }
  }
  function change(solid=false){
    paint();
    queued={color:value(),solid:solid||!!queued?.solid,epoch};
    if(!timer)timer=setTimeout(flush,90);
  }
  function choose(color){
    const hs=hueSat(color,h);
    if(!hs){
      if(/^#?000000$/.test(color)){b=0;change();return;}
      state.textContent='Введите 6 цифр HEX';paint();return;
    }
    [h,s]=hs;if(!b)b=lastBrightness;change();
  }
  function move(e){
    if(drag!==e.pointerId)return;
    const r=wheel.getBoundingClientRect();
    if(!b)b=lastBrightness;
    [h,s]=palettePoint((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
    change();
  }
  wheel.onpointerdown=e=>{
    if(e.button!==0)return;
    drag=e.pointerId;wheel.setPointerCapture(drag);move(e);
  };
  wheel.onpointermove=move;
  wheel.onlostpointercapture=()=>{drag=null;};
  wheel.onkeydown=e=>{
    const v={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
    if(!v)return;
    e.preventDefault();
    const step=e.shiftKey?10:1;
    if(!b)b=lastBrightness;
    h=(h+360+step*v[0])%360;s=Math.min(100,Math.max(0,s+step*v[1]));change();
  };
  for(const [tone,name] of [['#ff0000','Красный'],['#ff4000','Алый'],['#ff8000','Оранжевый'],['#ffbf00','Янтарный'],['#ffff00','Жёлтый'],['#80ff00','Лайм'],['#00ff00','Зелёный'],['#00ff80','Мята'],['#00ffff','Бирюзовый'],['#0080ff','Голубой'],['#0000ff','Синий'],['#8000ff','Фиолетовый'],['#ff00ff','Пурпурный'],['#ff0080','Розовый'],['#ffffff','Белый']]){
    const el=document.createElement('button');
    el.style.background=tone;el.title=name;el.setAttribute('aria-label',name);
    el.onclick=()=>choose(tone);
    $('#zmkPresets').append(el);
    buttons.push([el,tone]);
  }
  picker.oninput=()=>choose(picker.value);
  hex.onchange=()=>choose(hex.value.trim());
  hex.onkeydown=e=>{if(e.key==='Enter')hex.blur();};
  hex.onblur=paint;
  level.oninput=()=>{b=+level.value;change();};
  $('#zmkSolid').onclick=()=>{if(!b)b=lastBrightness;change(true);};
  paint();
  function cancel(){
    epoch++;clearTimeout(timer);timer=null;queued=null;expected='';drag=null;
    [h,s,b]=confirmed;
    paint();
    state.textContent='';
  }
  return {cancel,sync(info){
    if(info.fx_h===undefined || drag!==null || queued || inFlight)return;
    const next=[+info.fx_h,+info.fx_s,+info.fx_b];
    if(next.some(n=>!Number.isFinite(n)))return;
    if(expected && expected!==next.join(' ') && performance.now()<until)return;
    expected='';
    confirmed=next;
    if(next.join(' ')!==value()){[h,s,b]=next;paint();state.textContent='';}
  }};
}
