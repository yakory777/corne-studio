#include <assert.h>
#include "../firmware/src/bank.h"

static void transfer(const struct bank_record *r, bool corrupt) {
    struct bank_rx rx={0};
    uint8_t id=bank_is_layer(r->version)?BANK_SLOTS:2;
    uint8_t p[4+BANK_CHUNK]={123,BANK_DATA,0,id};
    for (size_t off=0;off<bank_size(r);off+=BANK_CHUNK) {
        size_t n=bank_size(r)-off;
        if (n>BANK_CHUNK) n=BANK_CHUNK;
        p[2]=off/BANK_CHUNK;
        memcpy(p+4,(const uint8_t *)r+off,n);
        if (corrupt && !off) p[4]^=1;
        if (off==BANK_CHUNK) {
            p[2]++;
            assert(bank_accept(&rx,p,n+4)==RGB_INVALID);
            p[2]--;
            p[0]++;
            assert(bank_accept(&rx,p,n+4)==RGB_INVALID);
            p[0]--;
        }
        enum rgb_result expected=off+n<bank_size(r)?RGB_MORE:(corrupt?RGB_INVALID:RGB_COMPLETE);
        assert(bank_accept(&rx,p,n+4)==expected);
    }
    if (!corrupt) assert(rx.slot==id && !memcmp(r,&rx.data,bank_size(r)));
}
int main(void) {
    struct bank_record slots[BANK_SLOTS]={0};
    struct bank_layer layers[BANK_LAYERS]={0};
    struct bank_record *r=&slots[0];
    r->version=1;
    r->count=1;
    r->layer=BANK_ALL;
    bank_set(r->period,800);
    for (int i=0;i<BANK_FRAMES;i++) memset(r->frame[i],i*32,RGB_BYTES);
    uint8_t out[RGB_BYTES];
    bank_set(r->crc,bank_crc(r));
    transfer(r,false);
    transfer(r,true);
    bank_render(r,100,out);
    assert(out[80]==0);
    r->count=BANK_FRAMES;
    bank_set(r->crc,bank_crc(r));
    assert(bank_valid(r,bank_size(r)));
    assert(!bank_valid(r,bank_size(r)-1));
    transfer(r,false);
    transfer(r,true);
    bank_render(r,150,out);
    assert(out[0]==48 && out[80]==48);
    bank_render(r,750,out);
    assert(out[0]==112);
    bank_render(r,800,out);
    assert(!out[0]);
    slots[1]=slots[2]=*r;
    slots[1].layer=3;
    /* Slot 2 must never pick a layer belonging to slot 1. */
    assert(bank_pick(slots,layers,2,3)==2);
    assert(bank_pick(slots,layers,1,3)==1);
    assert(bank_pick(slots,layers,1,0)==-1);
    struct bank_record l=*r;
    l.version=(2<<4)|4;
    l.layer=3;
    bank_set(l.crc,bank_crc(&l));
    assert(bank_size(&l)==BANK_HEAD+8*RGB_BYTES);
    transfer(&l,false);
    memcpy(&layers[0],&l,sizeof(layers[0]));
    assert(bank_pick(slots,layers,2,3)==BANK_SLOTS);
    assert(bank_pick(slots,layers,2,0)==2);
    l.version=(1<<4)|5;
    bank_set(l.crc,bank_crc(&l));
    memcpy(&layers[1],&l,sizeof(layers[1]));
    assert(bank_pick(slots,layers,1,3)==BANK_SLOTS+1);
    assert(bank_pick(slots,layers,2,3)==BANK_SLOTS);
    l.version=(2<<4)|4;
    l.layer=BANK_CTRL;
    bank_set(l.crc,bank_crc(&l));
    assert(bank_valid(&l,bank_size(&l)));
    transfer(&l,false);
    memcpy(&layers[2],&l,sizeof(layers[2]));
    assert(bank_pick_mod(slots,layers,2,3,0x01)==BANK_SLOTS+2);
    assert(bank_pick_mod(slots,layers,2,3,0x10)==BANK_SLOTS+2);
    assert(bank_pick_mod(slots,layers,2,3,0x00)==BANK_SLOTS);
    assert(bank_pick_mod(slots,layers,1,3,0x01)==BANK_SLOTS+1);
    l.layer=38;
    bank_set(l.crc,bank_crc(&l));
    assert(bank_valid(&l,bank_size(&l)));
    transfer(&l,false);
    memcpy(&layers[3],&l,sizeof(layers[3]));
    assert(bank_pick_mod(slots,layers,2,3,0x21)==BANK_SLOTS+3);
    assert(bank_pick_mod(slots,layers,2,3,0x11)==BANK_SLOTS+2);
    assert(bank_pick_mod(slots,layers,1,3,0x03)==BANK_SLOTS+1);
    l.layer=BANK_TRIGGER_LIMIT;bank_set(l.crc,bank_crc(&l));
    assert(!bank_valid(&l,bank_size(&l)));
    slots[2].count=slots[0].count=0;
    assert(bank_pick(slots,layers,2,3)==BANK_SLOTS);
    assert(bank_pick(slots,layers,2,0)==-1);
    r->count=8;
    r->version=2|BANK_LOCAL;
    bank_set(r->extra,1500);
    r->extra[2]=0x81;
    bank_set(r->crc,bank_crc(r));
    assert(bank_size(r)==sizeof(*r));
    transfer(r,false);
    transfer(r,true);
    uint8_t display[512];
    bank_expand(bank_movie(r)+2,display);
    assert(display[0]==192 && display[1]==3 && display[16]==192 && display[17]==3);
    bank_render(r,150,out);
    assert(out[0]==32);
    r->version=1|BANK_NO_RGB|BANK_LOCAL;
    r->count=1;
    bank_set((uint8_t *)r+BANK_HEAD+RGB_BYTES,2000);
    bank_set(r->crc,bank_crc(r));
    transfer(r,false);
    assert(bank_pick(slots,layers,0,1)==-1);
    r->version=3;
    r->count=0;
    bank_set(r->crc,bank_crc(r));
    transfer(r,false);
    r->count=255;
    assert(!bank_valid(r,sizeof(*r)));
    return 0;
}
