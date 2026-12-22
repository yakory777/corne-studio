#include <assert.h>
#include "../firmware/src/oled_wire.h"
int main(void) {
    struct oled_rx rx={0};
    uint8_t p[20]={11,OLED_MARK,0,131};
    assert(oled_accept(&rx,p,3)<0);
    assert(oled_accept(&rx,p,19)<0);
    assert(oled_accept(&rx,p,20)==0);
    p[2]=2;
    assert(oled_accept(&rx,p,20)<0);
    p[2]=1;p[0]++;
    assert(oled_accept(&rx,p,20)<0);
    for (int i=0;i<OLED_PARTS;i++) {
        p[2]=i;
        for(int j=0;j<16;j++)p[4+j]=(uint8_t)(i*16+j);
        assert(oled_accept(&rx,p,20)==(i==31?1:0));
    }
    for(int i=0;i<512;i++)assert(rx.bits[i]==(uint8_t)i);
    assert(rx.contrast==131);
    p[2]=OLED_CLEAR;
    assert(oled_accept(&rx,p,4)==2 && rx.next==0);
    return 0;
}
