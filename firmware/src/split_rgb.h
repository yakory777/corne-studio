#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include <string.h>

#define RGB_BYTES 81
#define RGB_HEADER 2
#define RGB_STOP 255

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
