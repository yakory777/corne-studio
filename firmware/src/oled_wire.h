/* SPDX-License-Identifier: MIT */
#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <string.h>
#define OLED_MARK 253
#define OLED_SIZE 512
#define OLED_PART 16
#define OLED_PARTS (OLED_SIZE/OLED_PART)
#define OLED_CLEAR 255
struct oled_rx {
    uint8_t id, next, contrast, bits[OLED_SIZE];
};
/* No partial frames are ever committed to LVGL. */
static inline int oled_accept(struct oled_rx *rx,const uint8_t *p,size_t n) {
    if (n<4 || p[1]!=OLED_MARK) return -1;
    if (p[2]==OLED_CLEAR && n==4) { rx->next=0; return 2; }
    if (n!=20 || p[2]>=OLED_PARTS) return -1;
    if (!p[2]) { rx->next=0; rx->id=p[0]; rx->contrast=p[3]; }
    if (p[0]!=rx->id || p[2]!=rx->next || p[3]!=rx->contrast) return -1;
    memcpy(rx->bits+OLED_PART*p[2],p+4,OLED_PART);
    if (++rx->next<OLED_PARTS) return 0;
    rx->next=0;
    return 1;
}
void oled_send(const uint8_t *bits,uint8_t contrast);
int oled_count(void);
int oled_error(void);
