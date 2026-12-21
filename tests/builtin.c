#include <assert.h>
#include "../firmware/src/fx.h"
int main(void) {
    struct fx_config f={359,4,100,30,3,1,1};
    uint8_t rgb[3];
    for (;f.mode<FX_COUNT;f.mode++) {
        int lit=0;
        for(int p=0;p<512;p+=7) for(int j=0;j<54;j++) {
            fx_pixel(&f,j>=27,j%27,p,rgb);
            for (int c=0;c<3;c++) {
                assert(rgb[c]<=76);
                lit |= rgb[c];
            }
        }
        assert(lit);
        f.enabled=0;
        fx_pixel(&f,1,25,65535,rgb);
        assert(!(rgb[0]|rgb[1]|rgb[2]));
        f.enabled=1;
    }
    return 0;
}
