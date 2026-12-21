#include <assert.h>
#include "../firmware/src/split_rgb.h"
int main(void) {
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
