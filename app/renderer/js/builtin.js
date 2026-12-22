import { hsv } from './effects.js';
export const groups = [
  ['Классика','Цвет','Дыхание','Спектр','Вихрь'],
  ['Статика','Призма','Два тона','Контур','Градиент'],
  ['Движение','Волна','Сканер','Из центра','Каскад'],
  ['Переливы','Радужный бег','Плазма','Комета','Диагональ'],
  ['Природа','Океан','Сияние','Огонь','Закат'],
  ['Импульсы','Звёзды','Матрица','Конфетти','Сердцебиение'],
];
export const names = groups.flatMap(([, ...modes]) => modes);
const tri = v => (v &= 255, v < 128 ? v * 2 : (255-v) * 2);
const peak = (v,w) => Math.max(0,255-Math.abs(((v+128)&255)-128)*255/w);
function fx_noise(n) {
  n = Math.imul(n ^ (n>>>16), 0x7feb352d);
  n = Math.imul(n ^ (n>>>15), 0x846ca68b);
  return (n ^ (n>>>16)) >>> 0;
}
const xs=[5,3,1,1,3,5,6,5,5,5,4,4,4,4,3,3,3,3,2,2,2,1,1,1,0,0,0];
const ys=[1,0,1,2,3,2,3,2,1,0,0,1,2,3,3,2,1,0,0,1,2,2,1,0,0,1,2];
export function sample(mode,right,i,phase,hue=0,sat=100,bright=100) {
  const x=right?13-xs[i]:xs[i], y=ys[i], d=13-2*xs[i], p=phase&65535;
  const a=x*18+y*9, id=i+Number(right)*27, seed=fx_noise(id+1)&255;
  let h=hue,s=sat,v=255;
  switch(mode) {
    case 0: break;
    case 1: v=tri(p); break;
    case 2: h+=p*360/256; break;
    case 3: h+=(p+i*10)*360/256; break;
    case 4: h += (x*360)/14; break;                         // prism
    case 5: h += right ? 180 : 0; break;                     // split
    case 6: h += i < 6 ? 150 : 0; v = i < 6 ? 255 : 160; break;
    case 7: h += x*8 + y*16; v = 255-40*y; break;
    case 8: v = 8+peak(18*x-p,52)*247/255; break;
    case 9: v = peak(x*16-tri(p/2)*13/16,46); break;
    case 10: v = 15+peak(d*17-p,72)*240/255; h += d*7; break;
    case 11: v = peak(y*64-p,92); h += y*20; break;
    case 12: h += (a+p)*360/256; v = 70+tri(x*23-p)*185/255; break;
    case 13: h += (tri(x*25+p)+tri(y*60-p))/2; v = 80+tri(a+p)*175/255; break;
    case 14: v = 10 + (255-((p-x*18)&255))*245/255; h += x*5; break;
    case 15: v = peak(18*x+42*y-p,48); h += y*45; break;
    case 16: h += 160+tri(x*13+p/3)/4; v = 55+tri(x*24+y*43-p)*200/255; break;
    case 17: h += 100+tri(p+x*15)/3; v = 20+tri(x*21-y*42+p/2)*235/255; break;
    case 18: v = 50+y*36+(fx_noise(Math.floor(phase/12)+id*131)%96); h += v/6; break;
    case 19: h += 285+tri(p/2+x*9)/3; v = 90+tri(p/2+d*9+y*17)*165/255; break;
    case 20: v = 7+peak(p/2-seed,24)*248/255; s = s*(300-v)/300; break;
    case 21: v = peak(y*50-p+(fx_noise(x+41)&255),78); h += 115; break;
    case 22: v = 10+peak(p-seed,36)*245/255; h += seed; break;
    case 23: v = 15+(peak(p,32)+peak(p-58,23)*2/3)*240/255; break;
  }
  return hsv(h,s/100,Math.min(1,v/255*bright/100)).map(Math.round);
}

export function buildGallery(root, select) {
  let index=0,hsb=[0,100,30];
  const previews=[];
  for (const [title,...items] of groups) {
    const row=document.createElement('div');
    row.className='fx-row';
    const label=document.createElement('span');
    label.textContent=title;
    row.append(label);
    for(const name of items) {
      const id=index++;
      const button=document.createElement('button');
      button.className='btn fx-choice';
      button.dataset.efs=id;
      const strip=document.createElement('span');
      strip.className='fx-line';
      const draw=(phase)=>{
        const colors=Array.from({length:14},(_,j)=>{
          const i=[24,23,18,17,10,9,6][Math.min(j,13-j)];
          return 'rgb('+sample(id,j>=7,i,phase,...hsb).join(',')+')';
        });
        strip.style.background='linear-gradient(90deg,'+colors.join(',')+')';
      };
      previews.push(draw);
      draw(93);
      let timer;
      button.onmouseenter=button.onfocus=()=>{
        if (timer || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        timer=setInterval(()=>draw(Math.floor(performance.now()/9)),60);
      };
      button.onmouseleave=button.onblur=()=>{ clearInterval(timer); timer=null; draw(93); };
      button.append(strip, name);
      button.onclick=()=>select('EFS '+id);
      row.append(button);
    }
    root.append(row);
  }
  return (h,s,b)=>{hsb=[h,s,b];for(const draw of previews)draw(93);};
}
