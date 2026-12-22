import { EFFECTS, makeRenderer } from './effects.js';
import { tinted } from './paint.js';
import { encodeFrame } from './split-rgb.js';

export function readSlots(info) {
  const values=info.bank?.split(',') ?? [];
  if(values.length!==4 || !values.every(v=>/^(?:-1|255|[0-9]|[12][0-9]|3[01])$/.test(v))) return null;
  return values.map(Number);
}

// Sample the base effect and per-key paint only. Never bake in a notification or test pattern.
export function captureBank({id,params,leds,main,cal,context,scope,mode,now}) {
  const effect=EFFECTS[id];
  if(!effect) throw Error('Выберите эффект');
  const layer=scope==='all'?255:Number(scope);
  if(layer!==255 && (!Number.isInteger(layer)||layer<0||layer>31))throw Error('Проверьте выбранный слой');
  const ctx={...context,layer:layer===255?context.layer:layer};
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

export async function writeBank(link,slot,{frames,period,layer},progress) {
  if(!Number.isInteger(slot)||slot<0||slot>=4||![1,8].includes(frames.length)||
      !frames.every(f=>/^[0-9a-f]{324}$/i.test(f))||!Number.isInteger(period)||period<400||period>60000||
      !Number.isInteger(layer)||(layer!==255&&(layer<0||layer>31)))throw Error('Некорректный профиль');
  for(const [i,frame] of frames.entries()) {
    progress('Передаю кадр '+(i+1)+' из '+frames.length+'…');
    await link.request('BANK FRAME '+i+' '+frame);
  }
  progress('Записываю на обе платы. Дождитесь подтверждения…');
  await link.request(['BANK SAVE',slot,layer,period,frames.length].join(' '),'OK BANK SAVE '+slot,20000);
}

export const bankErrors={
  'ERR BANK peer':'Вторая плата не подтвердила запись. Проверьте питание и версию прошивки на обеих платах. Повторите запись в тот же слот.',
  'ERR BANK main':'Вторая плата записала профиль, главная не смогла его сохранить. Повторите запись в тот же слот.',
  'ERR BANK selection':'Профиль записан, но выбор режима не сохранился. Попробуйте «Включить слот».',
  'ERR BANK busy':'Предыдущая запись ещё идёт.',
  'ERR BANK empty':'Слот пуст.',
  'ERR BANK duplicate':'Этот слой уже сохранён в другом слоте. Выберите его для замены.',
};
