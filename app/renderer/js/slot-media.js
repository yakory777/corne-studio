import {rgbToHex} from './effects.js';
import {imageToBits} from './oled.js';
import {encodeFrame} from './split-rgb.js';
export const blank='0'.repeat(324);
const plain={r:1,g:1,b:1};
const index=led=>led.index+(led.half==='R'?27:0);
export function colorAt(frame,led) {
  const pos=index(led)*6;
  return [0,2,4].map(i=>parseInt(frame.slice(pos+i,pos+i+2),16));
}
export function frameColors(profile,leds,ms,selected=-1){
  const frames=profile.frames;
  const phase=(ms%profile.period)*frames.length/profile.period;
  const i=selected>=0?selected:Math.floor(phase);
  const k=profile.hold||selected>=0?0:Math.floor((phase-i)*256);
  return leds.map(l=>{
    const a=colorAt(frames[i],l);
    if(!k)return a;
    const b=colorAt(frames[(i+1)%frames.length],l);
    return a.map((v,j)=>(v*(256-k)+b[j]*k+128)>>8);
  });
}
export function paintMovie(frame,map) {
  for(const [key,value] of Object.entries(map)) {
    const pos=(Number(key.slice(1))+(key[0]==='R'?27:0))*6;
    if(!/^[LR](?:[0-9]|1\d|2[0-6])$/.test(key)||!/^#[0-9a-f]{6}$/i.test(value))continue;
    frame=frame.slice(0,pos)+value.slice(1)+frame.slice(pos+6);
  }
  return frame;
}
export function toDevice(profile,leds,main,cal=plain) {
  const panels=profile.panels||[];
  return {...profile,frames:profile.frames.map(f=>encodeFrame(leds,leds.map(l=>colorAt(f,l)),main,cal,true)),
    panels:main==='R'?[panels[1],panels[0]]:panels};
}

export function clipPreset(type,leds){
  const frames=Array.from({length:8},(_,i)=>encodeFrame(leds,leds.map(l=>{
    const x=l.x/14;
    if(type==='ping')return (i<4)===(l.half==='L')?[0,98,128]:[66,0,86];
    const d=Math.abs(type==='pulse'?Math.abs(x-.5)*2-i/7:x-i/7);
    const v=Math.max(0,1-d*5);
    return [100*v,35*v,148*v];
  }),'L',plain,true));
  return {frames,period:1600,hold:type==='ping'};
}

const hex=raw=>Array.from(raw,v=>v.charCodeAt(0).toString(16).padStart(2,'0')).join('');
export function panelPreset(type){
  const frames=Array.from({length:8},(_,i)=>{
    const bytes=new Uint8Array(128);
    for(let y=0;y<16;y++)for(let x=0;x<64;x++){
      const on=type==='scan'?((x-i*8+64)%64<4 || (y===8 && x%4===0)):
        Math.abs(y-7.5-Math.sin(x*.24-i*Math.PI/4)*5)<1.2;
      if(on)bytes[y*8+(x>>3)]|=128>>(x&7);
    }
    return bytes.reduce((s,v)=>s+v.toString(16).padStart(2,'0'),'');
  });
  return {frames,period:1200};
}
export function drawPanel(canvas,frame){
  if(!canvas)return;
  const g=canvas.getContext('2d');
  g.fillStyle='#080e19';g.fillRect(0,0,64,16);
  if(!frame)return;
  g.fillStyle='#b8f6ff';
  for(let i=0;i<128;i++){
    const bits=parseInt(frame.slice(2*i,2*i+2),16);
    for(let x=0;x<8;x++)if(bits&(128>>x))g.fillRect((i%8)*8+x,i>>3,1,1);
  }
}
export async function decodePanel(file) {
  if(file.size>16*1024*1024)throw Error('Максимальный размер файла 16 МБ');
  if(typeof ImageDecoder==='undefined')throw Error('Декодер GIF недоступен');
  const dec=new ImageDecoder({data:await file.arrayBuffer(),type:file.type,preferAnimation:true});
  try {
    await dec.tracks.ready;
    const count=dec.tracks.selectedTrack?.frameCount;
    if(!count)throw Error('В файле нет кадров');
    const cv=document.createElement('canvas'),g=cv.getContext('2d');
    const frames=[];let total=0;
    for(let i=0;i<8;i++){
      const {image}=await dec.decode({frameIndex:Math.floor(i*count/8)});
      try {
        cv.width=image.displayWidth;cv.height=image.displayHeight;
        if(cv.width*cv.height>16777216)throw Error('Слишком большое разрешение');
        g.drawImage(image,0,0);
        total+=(image.duration||125000)/1000;
        frames.push(hex(atob(imageToBits(cv,64,16,{dither:true}))));
      } finally {image.close();}
    }
    return {frames,period:Math.max(400,Math.min(60000,Math.round(total*count/8)))};
  } finally {dec.close();}
}
export function thumbnail(canvas,profile,leds) {
  const g=canvas.getContext('2d');
  if(profile.only) {
    canvas.width=64;canvas.height=16;
    drawPanel(canvas,profile.panels.find(Boolean).frames[0]);return;
  }
  canvas.width=140;canvas.height=46;
  const f=profile.frames.find(frame=>frame!==blank)||blank;
  for(const l of leds){
    g.fillStyle='#'+rgbToHex(colorAt(f,l).map(v=>Math.min(255,24+v*1.6)));
    const size=l.under?3:8;
    g.fillRect(Math.round(l.x*10-size/2),Math.round(l.y*10-size/2),size,size);
  }
}