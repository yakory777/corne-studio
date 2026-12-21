/* SPDX-License-Identifier: MIT */
#include <zephyr/kernel.h>
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/conn.h>
#include <zephyr/bluetooth/gatt.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/drivers/led_strip.h>
#include <zmk/rgb_underglow.h>
#include "split_rgb.h"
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
static bool active;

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

void split_rgb_send(const uint8_t *colors) {
    k_spinlock_key_t key = k_spin_lock(&lock);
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

static void sent(struct bt_conn *conn, void *data) {
    k_sem_give(&tx_slot);
}

static void transmit(void *a, void *b, void *c) {
    struct bt_conn *peer = NULL;
    uint8_t seq = 0;
    for (;;) {
        int idle = k_sem_take(&pending, K_MSEC(250));
        if (peer && !usable(peer)) {
            atomic_clear(&handle);
            atomic_set(&rx_status, -1);
            bt_conn_unref(peer);
            peer = NULL;
        }
        if (idle) continue;
        if (!peer) bt_conn_foreach(BT_CONN_TYPE_LE, find_peer, &peer);
        if (!peer) continue;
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
                k_sleep(K_SECONDS(2));
                continue;
            }
        }
        uint8_t frame[RGB_BYTES], packet[RGB_BYTES + RGB_HEADER];
        k_spinlock_key_t key = k_spin_lock(&lock);
        bool show = active;
        memcpy(frame, latest, sizeof(frame));
        k_spin_unlock(&lock, key);
        if (show) poll_status(peer);
        else atomic_set(&rx_status, -1);
        packet[0] = ++seq;
        int room = (int)bt_gatt_get_mtu(peer) - 3 - RGB_HEADER;
        if (room <= 0) continue;
        for (int off = 0; off < RGB_BYTES;) {
            int count = show ? MIN(room, RGB_BYTES - off) : 0;
            packet[1] = show ? off : RGB_STOP;
            memcpy(packet + RGB_HEADER, frame + off, count);
            if (k_sem_take(&tx_slot, K_MSEC(100))) break;
            int err = bt_gatt_write_without_response_cb(peer, atomic_get(&handle),
                packet, count + RGB_HEADER, false, sent, NULL);
            if (err) {
                k_sem_give(&tx_slot);
                break;
            }
            if (!show) break;
            off += count;
        }
    }
}
K_THREAD_DEFINE(rgb_sender, 1792, transmit, NULL, NULL, NULL, K_LOWEST_APPLICATION_THREAD_PRIO, 0, 0);

#else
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
    bool show = active && k_uptime_get() - last_frame < 800;
    memcpy(frame, latest, sizeof(frame));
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
        for (int i = 0; i < PIXELS; ++i) {
            pixels[i] = (struct led_rgb){.r=frame[3*i], .g=frame[3*i+1], .b=frame[3*i+2]};
        }
        int rc = led_strip_update_rgb(strip, pixels, PIXELS);
        atomic_set(&display_status, rc < 0 ? 2 : 1);
        k_work_schedule(&display_work, K_MSEC(800));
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

static ssize_t receive_frame(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                             const void *buf, uint16_t len, uint16_t offset, uint8_t flags) {
    if (offset) return BT_GATT_ERR(BT_ATT_ERR_INVALID_OFFSET);
    k_spinlock_key_t key = k_spin_lock(&lock);
    enum rgb_result result = rgb_accept(&assembly, buf, len);
    if (result == RGB_COMPLETE || result == RGB_RELEASE) {
        active = result == RGB_COMPLETE;
        if (active) {
            memcpy(latest, assembly.bytes, RGB_BYTES);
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
    BT_GATT_CHARACTERISTIC(FRAME_UUID, BT_GATT_CHRC_WRITE_WITHOUT_RESP | BT_GATT_CHRC_READ,
                           BT_GATT_PERM_WRITE_ENCRYPT | BT_GATT_PERM_READ_ENCRYPT,
                           read_status, receive_frame, NULL)
);
#endif
