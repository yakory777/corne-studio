/* SPDX-License-Identifier: MIT */
#include <zephyr/kernel.h>
#include <errno.h>
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/conn.h>
#include <zephyr/bluetooth/gatt.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/drivers/led_strip.h>
#include <zmk/rgb_underglow.h>
#include "split_rgb.h"
#include "bank_storage.inc"
#include "oled_wire.h"
#include "corne_tool.h"
#include <zephyr/init.h>
#if DT_HAS_COMPAT_STATUS_OKAY(zmk_ext_power_generic)
#include <drivers/ext_power.h>
#endif

/* A previous firmware may have persisted the external supply as disabled.
 * The display and LEDs share it. Do not cut it when pausing ZMK effects. */
static int restore_supply(void) {
#if DT_HAS_COMPAT_STATUS_OKAY(zmk_ext_power_generic)
    const struct device *ep = DEVICE_DT_GET(DT_INST(0, zmk_ext_power_generic));
    if (!device_is_ready(ep)) return -ENODEV;
    return ext_power_enable(ep);
#else
    return 0;
#endif
}
static void restore_after_settings(struct k_work *work) {
    restore_supply();
}
static K_WORK_DELAYABLE_DEFINE(restore_work, restore_after_settings);
static int schedule_supply(void) {
    k_work_schedule(&restore_work, K_MSEC(900));
    return 0;
}
SYS_INIT(schedule_supply, APPLICATION, CONFIG_APPLICATION_INIT_PRIORITY);


#define SERVICE_UUID BT_UUID_DECLARE_128(BT_UUID_128_ENCODE(0x5fa6c3e0,0x263e,0x4325,0xa267,0x551d92e31541))
#define FRAME_UUID BT_UUID_DECLARE_128(BT_UUID_128_ENCODE(0x5fa6c3e1,0x263e,0x4325,0xa267,0x551d92e31541))
#define PIXELS DT_PROP(DT_CHOSEN(zmk_underglow), chain_length)
BUILD_ASSERT(PIXELS * 3 == RGB_BYTES, "Expected 27 LEDs on Corne v3");

static struct k_spinlock lock;
static uint8_t latest[RGB_BYTES];
static bool active, local_effect;
static struct fx_config effect;
static uint32_t effect_phase;

#if IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL)
/* Only the low priority thread calls GATT. USB replaces a single pending frame. */
static K_SEM_DEFINE(pending, 0, 1);
static K_SEM_DEFINE(discovered, 0, 1);
static K_SEM_DEFINE(tx_slot, 1, 1);
static atomic_t handle;
static atomic_t rx_status = ATOMIC_INIT(-1);
static atomic_t read_pending;
static struct bt_gatt_read_params probe;
static uint32_t last_probe;

int split_rgb_status(void) {
    return atomic_get(&handle) ? (int)atomic_get(&rx_status) : -1;
}

static uint8_t on_status(struct bt_conn *conn, uint8_t err, struct bt_gatt_read_params *params,
                         const void *data, uint16_t len) {
    int result = (!err && data && len == 1) ? *(const uint8_t *)data : -2;
    atomic_set(&rx_status, result);
    atomic_clear(&read_pending);
    return BT_GATT_ITER_STOP;
}

/* Probe at most once per second. Transmission never waits for a status reply. */
static void poll_status(struct bt_conn *conn) {
    uint32_t now = k_uptime_get_32();
    if (now - last_probe < 1000 || !atomic_cas(&read_pending, 0, 1)) return;
    last_probe = now;
    probe = (struct bt_gatt_read_params){
        .func = on_status, .handle_count = 1,
        .single = {.handle = (uint16_t)atomic_get(&handle), .offset = 0},
    };
    if (bt_gatt_read(conn, &probe)) {
        atomic_set(&rx_status, -2);
        atomic_clear(&read_pending);
    }
}
static struct bt_gatt_discover_params params;
static struct bt_uuid_128 frame_uuid = BT_UUID_INIT_128(
    BT_UUID_128_ENCODE(0x5fa6c3e1,0x263e,0x4325,0xa267,0x551d92e31541));

/* Keep animation running on the peripheral between synchronization packets. */
void split_rgb_effect(const struct fx_config *cfg, uint32_t phase) {
    static uint32_t last_sync;
    uint32_t now = k_uptime_get_32();
    k_spinlock_key_t key = k_spin_lock(&lock);
    bool send = !local_effect || memcmp(&effect,cfg,sizeof(effect)) != 0 ||
                now-last_sync >= 220 || phase == 0;
    active = local_effect = true;
    effect = *cfg;
    effect_phase = phase;
    if (send) last_sync = now;
    k_spin_unlock(&lock, key);
    if (send) k_sem_give(&pending);
}

void split_rgb_send(const uint8_t *colors) {
    /* Keep static palettes alive without retransmitting them at USB speed. */
    static uint32_t last_push;
    uint32_t now = k_uptime_get_32();
    k_spinlock_key_t key = k_spin_lock(&lock);
    if (colors && active && !local_effect && now-last_push < 400 &&
        !memcmp(latest, colors, sizeof(latest))) {
        k_spin_unlock(&lock, key);
        return;
    }
    last_push=now;
    local_effect = false;
    active = colors != NULL;
    if (active) memcpy(latest, colors, sizeof(latest));
    k_spin_unlock(&lock, key);
    k_sem_give(&pending);
}

int split_rgb_ready(void) { return atomic_get(&handle) != 0; }

static bool usable(struct bt_conn *conn) {
    struct bt_conn_info info;
    return conn && !bt_conn_get_info(conn, &info) &&
           info.state == BT_CONN_STATE_CONNECTED && info.role == BT_CONN_ROLE_CENTRAL &&
           bt_conn_get_security(conn) >= BT_SECURITY_L2;
}

static void find_peer(struct bt_conn *conn, void *data) {
    struct bt_conn **peer = data;
    if (!*peer && usable(conn)) *peer = bt_conn_ref(conn);
}

static uint8_t found(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                     struct bt_gatt_discover_params *discovery) {
    if (attr) {
        const struct bt_gatt_chrc *ch = attr->user_data;
        atomic_set(&handle, ch->value_handle);
    }
    k_sem_give(&discovered);
    return BT_GATT_ITER_STOP;
}

static atomic_t tx_error, tx_acks, tx_frames;
static uint8_t request_bytes[RGB_HEADER + RGB_BYTES];
int split_rgb_frames(void) { return (int)atomic_get(&tx_frames); }
static struct bt_gatt_write_params request;
int split_rgb_error(void) { return (int)atomic_get(&tx_error); }
int split_rgb_acks(void) { return (int)atomic_get(&tx_acks); }
static void confirmed(struct bt_conn *conn, uint8_t err, struct bt_gatt_write_params *params);
#include "oled_tx.inc"
static void confirmed(struct bt_conn *conn, uint8_t err, struct bt_gatt_write_params *params) {
    if (request_bytes[1]==OLED_MARK) {
        panel_done(err);
        k_sem_give(&tx_slot);
        return;
    }
    atomic_set(&tx_error, err);
    if (!err) {
        atomic_inc(&tx_acks);
        if (request_bytes[1] < RGB_BYTES &&
            request_bytes[1] + params->length == RGB_HEADER + RGB_BYTES) {
            atomic_inc(&tx_frames);
        }
    }
    k_sem_give(&tx_slot);
}

/* One outstanding GATT request across both OLED and RGB. Never overwrite
 * the buffer on timeout. Only the completion callback releases its slot. */
static bool send_request(struct bt_conn *peer, const uint8_t *data, uint16_t len) {
    if (len > sizeof(request_bytes) || k_sem_take(&tx_slot, K_MSEC(650))) {
        atomic_set(&tx_error, -ETIMEDOUT);
        return false;
    }
    if (!usable(peer)) {
        atomic_set(&tx_error, -ENOTCONN);
        k_sem_give(&tx_slot);
        return false;
    }
    memcpy(request_bytes, data, len);
    request = (struct bt_gatt_write_params){
        .func=confirmed, .handle=(uint16_t)atomic_get(&handle), .offset=0,
        .data=request_bytes, .length=len,
    };
    int err = bt_gatt_write(peer, &request);
    if (err) {
        atomic_set(&tx_error, err);
        k_sem_give(&tx_slot);
        return false;
    }
    /* Only the sender thread takes tx_slot, so the next give is our ACK. */
    if (k_sem_take(&tx_slot, K_MSEC(650))) {
        atomic_set(&tx_error,-ETIMEDOUT);
        return false;
    }
    k_sem_give(&tx_slot);
    return atomic_get(&tx_error)==0;
}

#include "bank_tx.inc"
#include "bank_movie.inc"
static void transmit(void *a, void *b, void *c) {
    struct bt_conn *peer = NULL;
    uint8_t seq = 0;
    for (;;) {
        int idle = k_sem_take(&pending, K_MSEC((atomic_get(&panel_wait) || panel_pending()) ? 8 : 250));
        if (peer && !usable(peer)) {
            atomic_clear(&handle);
            atomic_set(&rx_status, -1);
            bt_conn_unref(peer);
            peer = NULL;
        }
        bool uploading=atomic_get(&upload_pending);
        if (idle && !panel_pending() && !uploading) continue;
        if (!peer) bt_conn_foreach(BT_CONN_TYPE_LE, find_peer, &peer);
        if (!peer) { if (uploading) finish_upload(false); k_sleep(K_MSEC(150)); continue; }
        if (!atomic_get(&handle)) {
            params = (struct bt_gatt_discover_params){
                .uuid = &frame_uuid.uuid, .func = found,
                .start_handle = 1, .end_handle = 0xffff,
                .type = BT_GATT_DISCOVER_CHARACTERISTIC,
            };
            if (!bt_gatt_discover(peer, &params)) k_sem_take(&discovered, K_FOREVER);
            if (!atomic_get(&handle) || !usable(peer)) {
                atomic_clear(&handle);
                bt_conn_unref(peer);
                peer = NULL;
                if (uploading) finish_upload(false);
                k_sleep(K_SECONDS(2));
                continue;
            }
        }
        if (uploading) {
            finish_upload(transfer_slot(peer,++seq));
            k_sem_give(&pending);
            continue;
        }
        if (atomic_cas(&movie_sync,1,0)) {
            movie_send(peer);
            if (!idle) k_sem_give(&pending);
            continue;
        }
        if (idle) { panel_step(peer); continue; }
        uint8_t frame[RGB_BYTES], packet[RGB_BYTES + RGB_HEADER];
        k_spinlock_key_t key = k_spin_lock(&lock);
        bool show = active, builtin = local_effect;
        if (builtin) {
            fx_encode(packet, &effect, effect_phase);
            if (effect.mode>=FX_COUNT) packet[1]=BANK_PLAY;
        }
        else memcpy(frame, latest, sizeof(frame));
        k_spin_unlock(&lock, key);
        if (!show) atomic_set(&rx_status, -1);
        packet[0] = ++seq;
        if (builtin || !show) {
            if (!show) packet[1] = RGB_STOP;
            send_request(peer, packet, builtin ? FX_PACKET : RGB_HEADER);
        } else {
            /* Snapshot one full half. Discard intermediate USB frames while
             * waiting for ACKs. A failed transfer restarts at offset zero. */
            const uint16_t mtu = bt_gatt_get_mtu(peer);
            for (size_t off=0; off<RGB_BYTES;) {
                size_t len=rgb_fragment(packet, frame, seq, off, mtu);
                if (!len || !send_request(peer, packet, len)) break;
                off += len - RGB_HEADER;
            }
        }
        /* Fairness even if RGB updates arrive faster than the connection. */
        if (usable(peer)) {
            if (show) poll_status(peer);
            panel_step(peer);
        }
    }
}
K_THREAD_DEFINE(rgb_sender, 1792, transmit, NULL, NULL, NULL, K_LOWEST_APPLICATION_THREAD_PRIO, 0, 0);

#else
#include "bank_rx.inc"
#include "bank_movie.inc"
static struct rgb_assembly assembly;
static int64_t last_frame;
static bool hosting, was_on;
static atomic_t display_status;
static ssize_t read_status(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                           void *buf, uint16_t len, uint16_t offset) {
    uint8_t result = atomic_get(&display_status);
    return bt_gatt_attr_read(conn, attr, buf, len, offset, &result, sizeof(result));
}
static struct led_rgb pixels[PIXELS];
static const struct device *const strip = DEVICE_DT_GET(DT_CHOSEN(zmk_underglow));
static void display_frame(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(display_work, display_frame);

static void display_frame(struct k_work *work) {
    uint8_t frame[RGB_BYTES];
    k_spinlock_key_t key = k_spin_lock(&lock);
    int64_t age = k_uptime_get() - last_frame;
    bool builtin = local_effect;
    bool show = active && age < (builtin ? 1800 : 2000);
    struct fx_config cfg = effect;
    uint32_t phase = effect_phase;
    if (!builtin) memcpy(frame, latest, sizeof(frame));
    k_spin_unlock(&lock, key);
    if (!device_is_ready(strip)) { atomic_set(&display_status, 4); return; }
    if (show) {
        if (!hosting) {
            was_on = false;
            zmk_rgb_underglow_get_state(&was_on);
            if (was_on) zmk_rgb_underglow_off();
            if (restore_supply() < 0) {
                atomic_set(&display_status, 3);
                if (was_on) zmk_rgb_underglow_on();
                return;
            }
            hosting = true;
            /* Let the supply settle without blocking the keyboard workqueue. */
            k_work_reschedule(&display_work, K_MSEC(12));
            return;
        }
        bool mismatch=false;
        if (builtin && cfg.mode>=FX_COUNT) {
            const struct bank_record *r=bank_get_record(cfg.mode-FX_COUNT);
            if (!r->count || bank_get(r->crc)!=cfg.hue) {
                memset(frame,0,sizeof(frame));
                mismatch=true;
            } else bank_render(r,phase+(uint32_t)age,frame);
        } else if (builtin) {
            if (cfg.mode >= 8) phase += (uint32_t)(age / 50) * cfg.speed * 2u;
            for (int i=0; i<PIXELS; ++i)
                fx_pixel(&cfg, IS_ENABLED(CONFIG_SHIELD_CORNE_RIGHT), i, phase, frame+3*i);
        }
        for (int i = 0; i < PIXELS; ++i) {
            pixels[i] = (struct led_rgb){.r=frame[3*i], .g=frame[3*i+1], .b=frame[3*i+2]};
        }
        int rc = led_strip_update_rgb(strip, pixels, PIXELS);
        atomic_set(&display_status, rc < 0 ? 2 : mismatch ? 5 : 1);
        k_work_schedule(&display_work, K_MSEC(builtin ? (cfg.mode < 8 ? 350 : 50) : 2000));
    } else if (hosting) {
        hosting = false;
        atomic_clear(&display_status);
        bool native_on = false;
        zmk_rgb_underglow_get_state(&native_on);
        if (!native_on) {
            memset(pixels, 0, sizeof(pixels));
            led_strip_update_rgb(strip, pixels, PIXELS);
            if (was_on) zmk_rgb_underglow_on();
        }
    }
}

#if IS_ENABLED(CONFIG_CORNE_TOOL_DISPLAY)
#include "oled_rx.inc"
#endif
static ssize_t receive_frame(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                             const void *buf, uint16_t len, uint16_t offset, uint8_t flags) {
    if (offset) return BT_GATT_ERR(BT_ATT_ERR_INVALID_OFFSET);
#if IS_ENABLED(CONFIG_CORNE_TOOL_DISPLAY)
    if (len>=2 && ((const uint8_t *)buf)[1]==OLED_MARK) return panel_receive(buf,len);
#endif
    const uint8_t *p = buf;
    if (len==6 && p[1]==BANK_MOVIE && (p[2]<BANK_SLOTS || p[2]==BANK_ALL)) {
        movie_received(p);
        return len;
    }
    if (len>=2 && (p[1]==BANK_DATA || p[1]==BANK_CHECK)) return bank_receive(p,len);
    k_spinlock_key_t key = k_spin_lock(&lock);
    bool builtin = len >= 2 && p[1] == RGB_EFFECT;
    enum rgb_result result;
    if (len==FX_PACKET && p[1]==BANK_PLAY && p[2]>=FX_COUNT && p[2]<FX_COUNT+BANK_RECORDS) {
        builtin=true;
        effect=(struct fx_config){.mode=p[2],.hue=bank_get(p+3)};
        effect_phase=bank_get(p+8) | ((uint32_t)bank_get(p+10)<<16);
        result=RGB_COMPLETE;
        assembly.used=0;
    } else if (builtin) {
        result = fx_decode(p, len, &effect, &effect_phase) ? RGB_COMPLETE : RGB_INVALID;
        assembly.used = 0;
    } else {
        result = rgb_accept(&assembly, p, len);
    }
    if (result == RGB_COMPLETE || result == RGB_RELEASE) {
        active = result == RGB_COMPLETE;
        local_effect = builtin;
        if (active) {
            if (!builtin) memcpy(latest, assembly.bytes, RGB_BYTES);
            last_frame = k_uptime_get();
        }
    }
    k_spin_unlock(&lock, key);
    if (result == RGB_INVALID) return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
    if (result != RGB_MORE) k_work_reschedule(&display_work, K_NO_WAIT);
    return len;
}

BT_GATT_SERVICE_DEFINE(corne_rgb_service,
    BT_GATT_PRIMARY_SERVICE(SERVICE_UUID),
    BT_GATT_CHARACTERISTIC(FRAME_UUID, BT_GATT_CHRC_WRITE | BT_GATT_CHRC_WRITE_WITHOUT_RESP | BT_GATT_CHRC_READ,
                           BT_GATT_PERM_WRITE_ENCRYPT | BT_GATT_PERM_READ_ENCRYPT,
                           read_status, receive_frame, NULL)
);
#endif
