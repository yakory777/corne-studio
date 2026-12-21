#include <assert.h>
#include "../firmware/src/split_rgb.h"
int main(void) {
    uint8_t cmd[FX_PACKET];
    struct fx_config f={231,4,100,100,3,1,1}, dst={0};
    uint32_t phase=0;
    for (;f.mode<FX_COUNT;f.mode++) {
        fx_encode(cmd,&f,0xfedcba98u);
        assert(fx_decode(cmd,sizeof(cmd),&dst,&phase));
        assert(dst.hue==231 && dst.mode==f.mode && dst.sat==100 && dst.bright==100);
        assert(dst.speed==3 && dst.enabled && phase==0xfedcba98u);
        for(int i=0;i<27;i++) {
            uint8_t ref[3], out[3];
            fx_pixel(&f,1,i,phase,ref);
            fx_pixel(&dst,1,i,phase,out);
            assert(!memcmp(ref,out,3));
        }
    }
    assert(!fx_decode(cmd,FX_PACKET-1,&dst,&phase));
    cmd[7]=0;
    assert(!fx_decode(cmd,FX_PACKET,&dst,&phase));
    cmd[7]=3; cmd[2]=FX_COUNT;
    assert(!fx_decode(cmd,FX_PACKET,&dst,&phase));
    cmd[2]=4; cmd[6]=101;
    assert(!fx_decode(cmd,FX_PACKET,&dst,&phase));
    struct rgb_assembly a = {0};
    uint8_t packet[RGB_BYTES + 2] = {0};
    for (int room = 1; room <= RGB_BYTES; room++) {
        packet[0] = room;
        for (int off = 0; off < RGB_BYTES; off += room) {
            packet[1] = off;
            int n = off+room > RGB_BYTES ? RGB_BYTES-off : room;
            for (int i=0;i<n;i++) packet[i+2]=i+off;
            assert(rgb_accept(&a,packet,n+2)==(off+n==RGB_BYTES ? RGB_COMPLETE : RGB_MORE));
        }
        for (int i=0;i<RGB_BYTES;i++) assert(a.bytes[i]==i);
    }
    packet[1]=0;
    assert(rgb_accept(&a,packet,20)==RGB_MORE);
    packet[1]=36;
    assert(rgb_accept(&a,packet,20)==RGB_INVALID);
    packet[0]++;
    packet[1]=18;
    assert(rgb_accept(&a,packet,20)==RGB_INVALID);
    packet[1]=80;
    assert(rgb_accept(&a,packet,4)==RGB_INVALID);
    packet[1]=RGB_STOP;
    assert(rgb_accept(&a,packet,2)==RGB_RELEASE && !a.used);
    assert(rgb_accept(&a,packet,1)==RGB_INVALID);
    return 0;
}
