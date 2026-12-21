/* SPDX-License-Identifier: MIT
 * Corne v3, 6 underglow and 21 switch LEDs per side. Integer HSV, no libm. */
#pragma once
#include <stdint.h>
#include <stdlib.h>
#define FX_COUNT 24
struct fx_config { uint16_t hue; uint8_t mode, sat, bright, speed, enabled, version; };

static inline int tri(int v) {
    v &= 255;
    return v < 128 ? v * 2 : (255 - v) * 2;
}
static inline int peak(int v, int width) {
    int a = abs(((v + 128) & 255) - 128);
    return a < width ? 255 - a * 255 / width : 0;
}
static inline uint32_t fx_noise(uint32_t n) {
    n ^= n >> 16; n *= 0x7feb352du; n ^= n >> 15;
    n *= 0x846ca68bu; return n ^ (n >> 16);
}
static inline void fx_pixel(const struct fx_config *f, int right, int i, uint32_t phase, uint8_t *rgb) {
    static const uint8_t xs[27] = {5,3,1,1,3,5, 6,5,5,5,4,4,4,4,3,3,3,3,2,2,2,1,1,1,0,0,0};
    static const uint8_t ys[27] = {1,0,1,2,3,2, 3,2,1,0,0,1,2,3,3,2,1,0,0,1,2,2,1,0,0,1,2};
    int x = right ? 13-xs[i] : xs[i], y = ys[i], d = 13 - 2*xs[i];
    int p = (int)(phase & 65535u);
    int h = f->hue, v = 255, s = f->sat;
    int a = x*18 + y*9, id = i + right*27;
    int seed = fx_noise(id+1) & 255;
    switch (f->mode) {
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
    case 18: v = 50+y*36+(int)(fx_noise(phase/12+id*131u)%96); h += v/6; break;
    case 19: h += 285+tri(p/2+x*9)/3; v = 90+tri(p/2+d*9+y*17)*165/255; break;
    case 20: v = 7+peak(p/2-seed,24)*248/255; s = s*(300-v)/300; break;
    case 21: v = peak(y*50-p+(int)(fx_noise(x+41)&255),78); h += 115; break;
    case 22: v = 10+peak(p-seed,36)*245/255; h += seed; break;
    case 23: v = 15+(peak(p,32)+peak(p-58,23)*2/3)*240/255; break;
    }
    h = (h%360)*6;
    int sector=h/360, frac=h%360;
    int top = f->enabled ? v*f->bright/100 : 0;
    int low=top*(100-s)/100, rise=low+(top-low)*frac/360, fall=top+low-rise;
    const uint8_t wheel[6][3]={{top,rise,low},{fall,top,low},{low,top,rise},
                              {low,fall,top},{rise,low,top},{top,low,fall}};
    for (int c=0;c<3;c++) rgb[c]=wheel[sector][c];
}
