#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include <string.h>

#define RGB_BYTES 81
#define RGB_HEADER 2
#define RGB_STOP 255
#include "fx.h"

#define RGB_EFFECT 254
#define FX_PACKET 12

/* A complete local animation command fits the minimum 20-byte ATT payload.
 * Encode explicitly so the wire format never depends on structure padding. */
static inline void fx_encode(uint8_t *p, const struct fx_config *f, uint32_t phase) {
    p[0] = 0;
    p[1] = RGB_EFFECT;
    p[2] = f->mode;
    p[3] = f->hue & 255;
    p[4] = f->hue >> 8;
    p[5] = f->sat;
    p[6] = f->bright;
    p[7] = f->speed;
    for (int j=0; j<4; j++) p[8+j] = (uint8_t)(phase >> (8*j));
}

static inline bool fx_decode(const uint8_t *p, size_t n, struct fx_config *f, uint32_t *phase) {
    if (n != FX_PACKET || p[1] != RGB_EFFECT || p[2]<4 || p[2]>=FX_COUNT ||
        (p[3] | (p[4]<<8)) >= 360 || p[5]>100 || p[6]>100 || !p[7] || p[7]>8) return false;
    *f = (struct fx_config){.mode=p[2], .hue=p[3] | (p[4]<<8), .sat=p[5],
                            .bright=p[6], .speed=p[7], .enabled=1, .version=1};
    *phase = 0;
    for (int j=0; j<4; j++) *phase |= (uint32_t)p[8+j] << (8*j);
    return true;
}

void split_rgb_effect(const struct fx_config *cfg, uint32_t phase);
int split_rgb_error(void);
int split_rgb_acks(void);
int split_rgb_frames(void);

/* A write request has three ATT bytes and our sequence/offset prefix. */
static inline size_t rgb_fragment(uint8_t *packet, const uint8_t *frame, uint8_t seq,
                                  size_t off, uint16_t mtu) {
    if (mtu < 23 || off >= RGB_BYTES) return 0;
    size_t room = mtu - 3 - RGB_HEADER;
    size_t count = RGB_BYTES-off < room ? RGB_BYTES-off : room;
    packet[0] = seq;
    packet[1] = (uint8_t)off;
    memcpy(packet+RGB_HEADER, frame+off, count);
    return count+RGB_HEADER;
}

/* Every fragment contains a frame number and a byte offset. No partial display. */
struct rgb_assembly {
    uint8_t bytes[RGB_BYTES];
    uint8_t id, used;
};

enum rgb_result { RGB_INVALID, RGB_MORE, RGB_COMPLETE, RGB_RELEASE };

static inline enum rgb_result rgb_accept(struct rgb_assembly *a, const uint8_t *p, size_t n) {
    if (n < RGB_HEADER) return RGB_INVALID;
    if (n == RGB_HEADER && p[1] == RGB_STOP) {
        a->used = 0;
        return RGB_RELEASE;
    }
    n -= RGB_HEADER;
    if (!n || p[1] >= RGB_BYTES || n > (size_t)(RGB_BYTES - p[1])) return RGB_INVALID;
    if (!p[1]) {
        a->id = p[0];
        a->used = 0;
    }
    if (p[0] != a->id || p[1] != a->used) return RGB_INVALID;
    memcpy(a->bytes + a->used, p + RGB_HEADER, n);
    a->used += n;
    if (a->used != RGB_BYTES) return RGB_MORE;
    a->used = 0;
    return RGB_COMPLETE;
}

void split_rgb_send(const uint8_t *colors);
int split_rgb_ready(void);
int split_rgb_status(void);
