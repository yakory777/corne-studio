import { EFFECTS, makeRenderer } from './effects.js';
import { tinted } from './paint.js';
import { encodeFrame } from './split-rgb.js';

export function readSlots(info) {
  const values=info.bank?.split(',') ?? [];
  if(![4,16].includes(values.length) || !values.every(v=>/^(?:-1|255|[0-9]|[12][0-9]|3[01])$/.test(v))) return null;
  return values.map(Number);
}

// Sample the base effect and per-key paint only. Never bake in a notification or test pattern.
export function captureBank({id,params,leds,main,cal,context,scope,mode,now}) {
  const effect=EFFECTS[id];
  if(!effect) throw Error('Выберите эффект');
  const layer=scope==='all'?255:Number(scope);
  if(layer!==255 && (!Number.isInteger(layer)||layer<0||layer>31))throw Error('Проверьте выбранный слой');
  const ctx={...context,layer:layer===255?0:layer};
  // General profile must not accidentally capture paint from the currently held layer.
  if(layer===255 && params.paint)params={...params,paint:{...params.paint,maps:{all:params.paint.maps?.all}}};
  const paintMoves=params.paint?.enabled && params.paint.motion==='breathe';
  const fixed=['gradient','solid','layer'].includes(id);
  const loop=mode!=='still' && !effect.audio && !effect.reactive && (!fixed || paintMoves);
  const tau=Math.PI*2;
  const seconds=({rainbow:4,swirl:3,breathe:tau/2.5,train:tau/4,sonar:tau/4,
    twin:tau/3,rain:tau/3,code:3})[id] ?? (fixed && paintMoves ? tau/3 : tau);
  const period=loop?Math.max(400,Math.min(60000,Math.round(seconds*1000/(+params.speed||1)))):1000;
  const render=makeRenderer(id,params);
  const frames=Array.from({length:loop?8:1},(_,i)=>{
    const t=now+i*period/8000;
    const colors=leds.map(led=>tinted(led,t,render(led,t,ctx),params,ctx.layer,ctx.pressed));
    return encodeFrame(leds,colors,main,cal,true);
  });
  if(frames.every(f=>f===frames[0]))frames.length=1;
  return {frames,period,layer};
}

export function slotMeta(info,index) {
  const part=info.bmeta?.slice(index*6,index*6+6);
  if(!/^[0-7][0-8][0-9a-f]{4}$/i.test(part||''))return null;
  return {mask:+part[0],count:+part[1],crc:part.slice(2)};
}

export function layerEntries(info) {
  const raw=info.blayers;
  if(typeof raw!=='string'||!/^([0-9a-f]{8}){16}$/i.test(raw))return null;
  return raw.match(/.{8}/g).map((v,index)=>({
    index,slot:parseInt(v.slice(0,2),16),layer:parseInt(v.slice(2,4),16),crc:v.slice(4)
  })).filter(v=>v.slot<16&&v.layer<47);
}
export async function writeBank(link,slot,{frames,period,layer,hold=false,panels=[],only=false},progress,capacity=4) {
  const mask=(panels[0]?1:0)+(panels[1]?2:0)+(only?4:0);
  if((capacity===4&&(mask||hold||![1,8].includes(frames.length)))||mask===4)
    throw Error('Для этого профиля обновите обе платы до 0.8.0');
  if(panels.length>2 || panels.some(p=>p&&(!Number.isInteger(p.period)||p.period<400||p.period>60000||
      p.frames.length!==8||!p.frames.every(f=>/^[0-9a-f]{256}$/i.test(f)))))throw Error('Проверьте кадры OLED');
  if(!Number.isInteger(slot)||slot<0||slot>=capacity||![4,16].includes(capacity)||frames.length<1||frames.length>8||
      !frames.every(f=>/^[0-9a-f]{324}$/i.test(f))||!Number.isInteger(period)||period<400||period>60000||
      !Number.isInteger(layer)||(layer!==255&&(layer<0||layer>46)))throw Error('Некорректный профиль');
  for(const [i,frame] of frames.entries()) {
    progress('Передаю кадр '+(i+1)+' из '+frames.length+'…');
    await link.request('BANK FRAME '+i+' '+frame);
  }
  for(const [side,p] of panels.entries())if(p) {
    for(const [i,frame] of p.frames.entries()){
      progress('OLED '+(side+1)+' · кадр '+(i+1)+' из 8');
      await link.request(['BANK OLED',side,i,p.period,frame].join(' '));
    }
  }
  progress('Записываю на обе платы. Дождитесь подтверждения…');
  const cmd=['BANK SAVE',slot,layer,period,frames.length];
  if(hold||mask)cmd.push(+hold,mask);
  const ack=await link.request(cmd.join(' '),'OK BANK SAVE '+slot,20000);
  return ack?.split(' ')[4];
}

export const bankErrors={
  'ERR BANK legacy':'В слоте есть слой старого формата. Выбери его и запиши ещё раз, затем сохрани общий профиль. Так прежняя подсветка не потеряется.',
  'ERR BANK layers full':'Все 16 дополнительных настроек слоёв заняты. Освободи слот или замени существующий слой.',
  'ERR BANK active':'В этом слоте сейчас работает подсветка. Для отдельной анимации OLED выберите другой слот.',
  'ERR BANK peer':'Вторая плата не подтвердила запись. Проверьте питание и версию прошивки на обеих платах. Повторите запись в тот же слот.',
  'ERR BANK main':'Вторая плата записала профиль, главная не смогла его сохранить. Повторите запись в тот же слот.',
  'ERR BANK selection':'Профиль записан, но выбор режима не сохранился. Попробуйте «Включить слот».',
  'ERR BANK busy':'Предыдущая запись ещё идёт.',
  'ERR BANK empty':'Слот пуст.',
  'ERR BANK duplicate':'Этот слой уже сохранён в другом слоте. Выберите его для замены.',
};
