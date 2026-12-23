/* SPDX-License-Identifier: MIT */
#pragma once
#include "split_rgb.h"
#define BANK_SLOTS 16
#define BANK_FRAMES 8
#define BANK_ALL 255
#define BANK_MOVIE 249
#define BANK_LOCAL 0x10
#define BANK_REMOTE 0x20
#define BANK_NO_RGB 0x40
#define BANK_MOVIE_BYTES (2+8*128)
#define BANK_DATA 251
#define BANK_CHECK 250
#define BANK_PLAY 252
#define BANK_CHUNK 16

/* Byte fields give identical layout in flash, USB staging and BLE. */
struct bank_record {
    uint8_t crc[2], version, count, layer, period[2], peer[2];
    uint8_t frame[BANK_FRAMES][RGB_BYTES];
    uint8_t extra[BANK_MOVIE_BYTES];
};
#define BANK_HEAD offsetof(struct bank_record,frame)
static inline uint16_t bank_get(const uint8_t *p) { return p[0] | (p[1]<<8); }
static inline void bank_set(uint8_t *p, uint16_t v) { p[0]=v; p[1]=v>>8; }
static inline size_t bank_size(const struct bank_record *r) {
    return BANK_HEAD + r->count * RGB_BYTES + ((r->version&BANK_LOCAL)?BANK_MOVIE_BYTES:0);
}
static inline const uint8_t *bank_movie(const struct bank_record *r) {
    return (const uint8_t *)r+BANK_HEAD+r->count*RGB_BYTES;
}
static inline void bank_expand(const uint8_t *src,uint8_t *dst) {
    for (int y=0;y<32;y++) for (int x=0;x<16;x++) {
        unsigned nibble=(src[(y/2)*8+x/2]>>((1-x%2)*4))&15;
        dst[y*16+x]=((nibble&8)?192:0)|((nibble&4)?48:0)|((nibble&2)?12:0)|((nibble&1)?3:0);
    }
}
static inline uint16_t bank_crc(const struct bank_record *r) {
    const uint8_t *p=(const uint8_t *)r;
    uint16_t crc=0xffff;
    for (size_t i=2;i<bank_size(r);i++) {
        crc ^= (uint16_t)p[i]<<8;
        for (int bit=0;bit<8;bit++) crc=(crc<<1)^((crc&0x8000)?0x1021:0);
    }
    return crc;
}
static inline bool bank_valid(const struct bank_record *r,size_t n) {
    /* V1 is the original interpolated format. V2 holds frames, V3 is a deletion. */
    return n>=BANK_HEAD && ((r->version==3 && !r->count) ||
        (((r->version&0x8f)==1 || (r->version&0x8f)==2) && r->count>0 && r->count<=BANK_FRAMES &&
        (!(r->version&BANK_NO_RGB) || (r->version&(BANK_LOCAL|BANK_REMOTE))))) &&
        (r->layer==BANK_ALL || r->layer<32) && bank_get(r->period)>=400 &&
        bank_get(r->period)<=60000 && n==bank_size(r) &&
        (!(r->version&BANK_LOCAL) || (bank_get(bank_movie(r))>=400 && bank_get(bank_movie(r))<=60000)) &&
        bank_get(r->crc)==bank_crc(r);
}
static inline void bank_render(const struct bank_record *r,uint32_t ms,uint8_t *out) {
    if (!r->count) { memset(out,0,RGB_BYTES); return; }
    if (r->count==1) { memcpy(out,r->frame[0],RGB_BYTES); return; }
    uint32_t period=bank_get(r->period), phase=(ms%period)*r->count;
    unsigned a=phase/period,b=(a+1)%r->count, t=(phase%period)*256/period;
    if ((r->version&15)==2) t=0;
    for (int i=0;i<RGB_BYTES;i++)
        out[i]=(r->frame[a][i]*(256-t)+r->frame[b][i]*t+128)>>8;
}
/* Layer overrides are unique. A global selection is the fallback. */
static inline int bank_pick(const struct bank_record *slots,int base,int layer) {
    int fallback=-1;
    for (int i=0;i<BANK_SLOTS;i++) if (slots[i].count && !(slots[i].version&BANK_NO_RGB)) {
        if (slots[i].layer==layer && layer!=BANK_ALL) return i;
        if (slots[i].layer==BANK_ALL && (fallback<0 || i==base)) fallback=i;
    }
    return fallback;
}

struct bank_rx { struct bank_record data; size_t used; uint8_t slot,seq; };
static inline enum rgb_result bank_accept(struct bank_rx *rx,const uint8_t *p,size_t n) {
    if (n<=4 || n>4+BANK_CHUNK || p[1]!=BANK_DATA || p[3]>=BANK_SLOTS) return RGB_INVALID;
    if (!p[2]) { rx->used=0; rx->seq=p[0]; rx->slot=p[3]; }
    if (rx->seq!=p[0] || rx->slot!=p[3] || rx->used!=(size_t)BANK_CHUNK*p[2] ||
        rx->used+n-4>sizeof(rx->data)) return RGB_INVALID;
    memcpy((uint8_t *)&rx->data+rx->used,p+4,n-4);
    rx->used+=n-4;
    if (rx->used>=BANK_HEAD && rx->used==bank_size(&rx->data))
        return bank_valid(&rx->data,rx->used)?RGB_COMPLETE:RGB_INVALID;
    if (rx->used<BANK_HEAD || rx->used>bank_size(&rx->data) || n!=4+BANK_CHUNK) return RGB_INVALID;
    return RGB_MORE;
}
extern struct bank_record bank_slots[BANK_SLOTS];
int bank_store(unsigned slot,const struct bank_record *r);
void bank_upload(unsigned slot,const struct bank_record *r);
void bank_complete(bool ok);
int bank_panels(int slot);
void bank_pause_screen(bool paused);
int bank_screen_slot(int side);
