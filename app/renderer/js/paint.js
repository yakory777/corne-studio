import {formatShortcut} from './platform.js';
import {hexToRgb, mix} from './effects.js';
import {HOTKEYS,hotkeyFor} from './layer-light.js';
export const palettes = {
  'Полярная ночь':['#2773ff','#23fbd9','#bc7cff'], 'Сакура':['#ff408d','#ffb9cf','#9145ff'],
  'Янтарь':['#ff3600','#ff9300','#fff2ab'], 'Киберпанк':['#04eaff','#fb00b5','#ffe42a'],
  'Риф':['#0034c7','#009aee','#66ff98'], 'Эспрессо':['#90310a','#ff972d','#ffe3bd'],
  'Фиалка':['#4610b8','#962fff','#ed86ff'], 'Лёд':['#268cff','#baf7ff','#ffffff'],
  'Кислота':['#9cff00','#00ff92','#00a6ff'], 'Москва':['#ec0037','#ffffff','#1460fa']
};
const channel=l=>l.half+l.index;
export function tinted(l,t,c,p,layer,pressed){
  const cfg=p.paint;
  if(!cfg?.enabled)return c;
  const item=cfg.maps?.[layer]?.[channel(l)]||cfg.maps?.all?.[channel(l)];
  if(!item)return c;
  const color=hexToRgb(item);
  const k=p.brightness??0.5;
  if(cfg.motion==='touch' && !pressed.has(l.pos))return c;
  const blend=cfg.motion==='breathe'?0.55+0.45*Math.sin(t*3*p.speed+l.x*.45):cfg.motion==='blend'?0.6:1;
  return mix(c,color.map(v=>v*k),blend);
}
export function initPaint({$,kb,leds,params,save,layers,labels,active,movie}){
  let history=[], last, scope='all';
  const cfg=()=>params().paint??={enabled:false,maps:{},motion:'fixed'};
  function update(){
    if(last!==params()){history=[];last=params();}
    const layerList=layers();
    const sel=$('#paintScope');sel.replaceChildren(new Option('Все слои','all'));
    layerList.forEach((l,i)=>sel.append(new Option(i+' · '+l.name,String(i))));
    HOTKEYS.forEach(h=>sel.append(new Option('Горячие клавиши · '+formatShortcut(h.name),String(h.id))));
    if(scope!=='all'&&!layerList[+scope]&&!hotkeyFor(+scope))scope='all';
    sel.value=scope;
    labels(kb,scope==='all'?active():hotkeyFor(+scope)?0:+scope);
    $('#paintOn').checked=cfg().enabled;
    $('#paintMotion').value=cfg().motion;
    $('#paintUndo').disabled=movie?.()?.canUndo?!movie().canUndo():!history.length;
    for(const [b,key] of underButtons)b.style.borderBottomColor=cfg().maps[scope]?.[key]||cfg().maps.all?.[key]||'';
    $('#paintCount').textContent=Object.keys(cfg().maps[scope]||{}).length+' / 54';
  }
  function change(fn){
    if(movie?.()){
      const map={};
      fn(map);
      movie().paint(map);
      return;
    }
    history.push(structuredClone(cfg()));if(history.length>30)history.shift();
    const map=cfg().maps[scope]??={};
    fn(map);cfg().enabled=true;update();save();
  }
  const brush=$('#brush');
  const underButtons=[];
  for(const half of ['L','R'])for(let i=0;i<6;i++){
    const l=leds.find(v=>v.half===half&&v.index===i);
    const b=document.createElement('button');b.className='btn';b.textContent=channel(l);
    b.title=(half==='L'?'Левая':'Правая')+' · светодиод '+i;
    b.onclick=()=>paint([l]);underButtons.push([b,channel(l)]);$('#underPaint').append(b);
  }
  const paint=ls=>change(map=>ls.forEach(l=>{
    if($('#erase').checked&&movie?.())map[channel(l)]='#000000';else if($('#erase').checked)delete map[channel(l)];else map[channel(l)]=brush.value;
  }));
  kb.onKeyClick(pos=>paint(leds.filter(l=>l.pos===pos)));
  $('#paintMotion').onchange=e=>{cfg().motion=e.target.value;save();};
  $('#paintScope').onchange=e=>{scope=e.target.value;update();};
  $('#paintOn').onchange=e=>{cfg().enabled=e.target.checked;save();};
  $('#paintUndo').onclick=()=>{if(movie?.()?.undo){movie().undo();return;}if(history.length){params().paint=history.pop();update();save();}};
  $('#paintClear').onclick=()=>movie?.()?movie().clear():change(map=>Object.keys(map).forEach(k=>delete map[k]));
  const zones={'Все':()=>true,'Левая':l=>l.half==='L','Правая':l=>l.half==='R','WASD':l=>[2,13,14,15].includes(l.pos),'Большие пальцы':l=>l.pos>=36,'Контур':l=>l.under,'Буквы':l=>!l.under&&l.pos<36&&l.pos%12!==0&&l.pos%12!==11};
  for(const [name,fn] of Object.entries(zones)){
    const b=document.createElement('button');b.textContent=name;b.className='btn';b.onclick=()=>paint(leds.filter(fn));$('#zones').append(b);
  }
  function fill(colors){
    change(map=>leds.forEach(l=>{
      const a=$('#paintPattern').value;
      const v=a==='sides'?(l.under?1:l.half==='L'?0:2):a==='rows'?Math.min(2,Math.floor(l.y)):a==='pulse'?(l.index%3):Math.max(0,Math.min(2,(l.x-.5)/6.5));
      const i=Math.min(1,Math.floor(v));
      map[channel(l)]='#'+mix(hexToRgb(colors[i]),hexToRgb(colors[i+1]),v-i).map(x=>Math.round(x).toString(16).padStart(2,'0')).join('');
    }));
  }
  const slots=[1,2,3].map(n=>$('#paint'+n));
  $('#paintCustom').onclick=()=>fill(slots.map(s=>s.value));
  for(const [name,colors] of Object.entries(palettes)){
    const btn=document.createElement('button'); btn.className='swatch-set';btn.title=name;btn.textContent=name;
    btn.style.setProperty('--sw','linear-gradient(90deg,'+colors.join(',')+')');
    btn.onclick=()=>{colors.forEach((v,i)=>slots[i].value=v);fill(colors);};
    $('#paints').append(btn);
  }
  const brushPalette=['#ff445e','#ff9b35','#ffdb44','#59e282','#28bfff','#6868ff','#b974ff','#ff67c2','#ffffff','#000000'];
  for(const color of brushPalette){
    const b=document.createElement('button');b.className='brush-swatch';b.style.setProperty('--swatch',color);
    b.title=color;b.setAttribute('aria-label','Цвет кисти '+color);
    b.onclick=()=>{brush.value=color;$('#erase').checked=false;};
    $('#layerSwatches').append(b);
  }
  brush.oninput=()=>$('#erase').checked=false;
  update();
  return {update,setScope:v=>{scope=v===255?'all':String(v);update();},scope:()=>scope==='all'?active():+scope};
}
