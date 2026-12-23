/* SPDX-License-Identifier: MIT */
#pragma once
#include "split_rgb.h"
#define BANK_SLOTS 16
#define BANK_FRAMES 8
#define BANK_LAYERS 16
#define BANK_RECORDS (BANK_SLOTS+BANK_LAYERS)
#define BANK_ALL 255
#define BANK_CTRL 32
#define BANK_ALT 33
#define BANK_GUI 34
#define BANK_SHIFT 35
#define BANK_TRIGGER_LIMIT 47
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
#define BANK_RGB_FIELDS uint8_t crc[2], version, count, layer, period[2], peer[2]; \
    uint8_t frame[BANK_FRAMES][RGB_BYTES];
struct bank_layer { BANK_RGB_FIELDS };
struct bank_record {
    BANK_RGB_FIELDS
    uint8_t extra[BANK_MOVIE_BYTES];
};
#define BANK_HEAD offsetof(struct bank_record,frame)
static inline uint16_t bank_get(const uint8_t *p) { return p[0] | (p[1]<<8); }
static inline void bank_set(uint8_t *p, uint16_t v) { p[0]=v; p[1]=v>>8; }
static inline bool bank_is_layer(uint8_t version) {
    return (version&15)==4 || (version&15)==5;
}
static inline size_t bank_size(const struct bank_record *r) {
    return BANK_HEAD + r->count * RGB_BYTES + ((!bank_is_layer(r->version) && (r->version&BANK_LOCAL))?BANK_MOVIE_BYTES:0);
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
    if (n<BANK_HEAD || r->count>BANK_FRAMES || n!=bank_size(r)) return false;
    bool layered=bank_is_layer(r->version);
    if (r->version==3) { if (r->count) return false; }
    else if (!r->count || (layered ? r->layer>=BANK_TRIGGER_LIMIT :
        ((r->version&0x8f)!=1 && (r->version&0x8f)!=2))) return false;
    if (!layered && (r->version&BANK_NO_RGB) && !(r->version&(BANK_LOCAL|BANK_REMOTE))) return false;
    if (!layered && r->layer!=BANK_ALL && r->layer>=BANK_CTRL) return false;
    if (bank_get(r->period)<400 || bank_get(r->period)>60000) return false;
    if (!layered && (r->version&BANK_LOCAL) &&
        (bank_get(bank_movie(r))<400 || bank_get(bank_movie(r))>60000)) return false;
    return bank_get(r->crc)==bank_crc(r);
}
static inline void bank_render(const struct bank_record *r,uint32_t ms,uint8_t *out) {
    if (!r->count) { memset(out,0,RGB_BYTES); return; }
    if (r->count==1) { memcpy(out,r->frame[0],RGB_BYTES); return; }
    uint32_t period=bank_get(r->period), phase=(ms%period)*r->count;
    unsigned a=phase/period,b=(a+1)%r->count, t=(phase%period)*256/period;
    if ((r->version&15)==2 || (r->version&15)==5) t=0;
    for (int i=0;i<RGB_BYTES;i++)
        out[i]=(r->frame[a][i]*(256-t)+r->frame[b][i]*t+128)>>8;
}
/* A layer belongs to exactly one logical slot. Physical records 16..31
 * are a shared pool of compact RGB-only entries. */
static inline int bank_find_layer(const struct bank_layer *layers,int slot,int layer) {
    for (int i=0;i<BANK_LAYERS;i++)
        if (layers[i].count && (layers[i].version>>4)==slot &&
            (layer==BANK_ALL || layers[i].layer==layer)) return BANK_SLOTS+i;
    return -1;
}
static inline int bank_pick(const struct bank_record *slots,const struct bank_layer *layers,int base,int layer) {
    if (base<0 || base>=BANK_SLOTS) return -1;
    int index=bank_find_layer(layers,base,layer);
    if (index>=0) return index;
    const struct bank_record *r=&slots[base];
    if (r->count && !(r->version&BANK_NO_RGB) && (r->layer==BANK_ALL || r->layer==layer)) return base;
    return -1;
}
/* Modifier profiles are optional and scoped to the current logical slot.
 * HID masks include both left and right modifiers, in priority order. */
static inline int bank_pick_mod(const struct bank_record *slots,const struct bank_layer *layers,int base,int layer,uint8_t mods) {
    if (base<0 || base>=BANK_SLOTS) return -1;
    const uint8_t masks[]={0x11,0x44,0x88,0x22};
    /* Preserve 32..35, add all 11 multi-modifier subsets. */
    const uint8_t chords[]={1,2,4,8,3,5,9,6,10,12,7,11,13,14,15};
    unsigned down=0;
    for (int i=0;i<4;i++) if (mods&masks[i]) down|=1u<<i;
    int best=-1,weight=0;
    for (int i=0;i<15;i++) if ((down&chords[i])==chords[i]) {
        unsigned b=chords[i];int n=0;
        while (b) { n+=(int)(b&1u); b>>=1; }
        if (n<=weight) continue;
        int index=bank_find_layer(layers,base,BANK_CTRL+i);
        if (index>=0) { best=index;weight=n; }
    }
    if (best>=0) return best;
    return bank_pick(slots,layers,base,layer);
}
static inline bool bank_id_valid(unsigned id,const struct bank_record *r) {
    return id<BANK_RECORDS && (r->version==3 || (bank_is_layer(r->version)==(id>=BANK_SLOTS)));
}

struct bank_rx { struct bank_record data; size_t used; uint8_t slot,seq; };
static inline enum rgb_result bank_accept(struct bank_rx *rx,const uint8_t *p,size_t n) {
    if (n<=4 || n>4+BANK_CHUNK || p[1]!=BANK_DATA || p[3]>=BANK_RECORDS) return RGB_INVALID;
    if (!p[2]) { rx->used=0; rx->seq=p[0]; rx->slot=p[3]; }
    if (rx->seq!=p[0] || rx->slot!=p[3] || rx->used!=(size_t)BANK_CHUNK*p[2] ||
        rx->used+n-4>sizeof(rx->data)) return RGB_INVALID;
    memcpy((uint8_t *)&rx->data+rx->used,p+4,n-4);
    rx->used+=n-4;
    if (rx->used>=BANK_HEAD && rx->used==bank_size(&rx->data))
        return (bank_id_valid(rx->slot,&rx->data) && bank_valid(&rx->data,rx->used))?RGB_COMPLETE:RGB_INVALID;
    if (rx->used<BANK_HEAD || rx->used>bank_size(&rx->data) || n!=4+BANK_CHUNK) return RGB_INVALID;
    return RGB_MORE;
}
extern struct bank_record bank_slots[BANK_SLOTS];
extern struct bank_layer bank_layers[BANK_LAYERS];
const struct bank_record *bank_get_record(unsigned id);
bool bank_slot_used(unsigned slot);
int bank_store(unsigned slot,const struct bank_record *r);
void bank_upload(unsigned slot,const struct bank_record *r);
void bank_complete(bool ok);
int bank_panels(int slot);
void bank_pause_screen(bool paused);
int bank_screen_slot(int side);
