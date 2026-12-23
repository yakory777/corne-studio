/* Included in the central USB module. All writes and LED commands use the system workqueue. */
#include "fx.h"
#include <zephyr/settings/settings.h>
#include <drivers/behavior.h>
static struct fx_config fx = {0, 0, 100, 30, 3, 1, 1};
static uint32_t fx_phase;
#if CT_SPLIT_RGB && IS_ENABLED(CONFIG_SETTINGS)
#include "bank.h"
#define FX_TOTAL (FX_COUNT+BANK_SLOTS)
static int bank_current(void) {
    return fx.mode>=FX_COUNT ? bank_pick_mod(bank_slots,bank_layers,fx.mode-FX_COUNT,zmk_keymap_highest_layer_active(),zmk_hid_get_explicit_mods()) : -1;
}
static void bank_tick(void) {
    static int last_mods=-1;
    const int mods=zmk_hid_get_explicit_mods();
    if (mods!=last_mods) {
        last_mods=mods;
        if (keys_stream) ct_printf("MODS %d",mods);
    }
    int index=bank_current();
    if (index<0) {
        memset(px,0,sizeof(px));
        static const uint8_t blank[RGB_BYTES];
        split_rgb_send(blank);
    } else {
        const struct bank_record *r=bank_get_record(index);
        uint32_t now=k_uptime_get_32();
        uint8_t colors[RGB_BYTES];
        bank_render(r,now,colors);
        for (int i=0;i<CT_NLEDS;i++)
            px[i]=(struct led_rgb){.r=colors[3*i],.g=colors[3*i+1],.b=colors[3*i+2]};
        struct fx_config cfg={.mode=FX_COUNT+index,.hue=bank_get(r->peer)};
        split_rgb_effect(&cfg,now);
    }
    led_flush();
}
#else
#define FX_TOTAL FX_COUNT
#endif
static void fx_tick(struct k_work *w);
static K_WORK_DELAYABLE_DEFINE(fx_work, fx_tick);
static void fx_tick(struct k_work *w) {
    if (fx.mode < 4 || host_led_mode || !fx.enabled) return;
    BUILD_ASSERT(CT_NLEDS == 27, "Corne Studio requires 27 LEDs per side");
    if (!device_is_ready(strip)) return;
#if CT_SPLIT_RGB && IS_ENABLED(CONFIG_SETTINGS)
    if (fx.mode>=FX_COUNT) {
        bank_tick();
        k_work_schedule(&fx_work,K_MSEC(50));
        return;
    }
#endif
    uint8_t color[3];
    int right = IS_ENABLED(CONFIG_SHIELD_CORNE_RIGHT);
    for (int i=0;i<CT_NLEDS;i++) {
        fx_pixel(&fx, right, i, fx_phase, color);
        px[i]=(struct led_rgb){.r=color[0],.g=color[1],.b=color[2]};
    }
    split_rgb_effect(&fx, fx_phase);
    led_flush();
    fx_phase += fx.speed * 2;
    k_work_schedule(&fx_work, K_MSEC(fx.mode < 8 ? 350 : 50));
}

static void fx_resume(void) {
    if (fx.mode < 4 || host_led_mode) return;
    bool on = false;
    zmk_rgb_underglow_get_state(&on);
    if (on) zmk_rgb_underglow_off();
    if (fx.enabled) {
        ensure_led_power();
        k_work_reschedule(&fx_work,K_NO_WAIT);
    } else {
        memset(px,0,sizeof(px));
        led_flush();
        split_rgb_send(NULL);
        rgb_invoke(RGB_OFF_CMD,0);
    }
}

#if IS_ENABLED(CONFIG_SETTINGS)
static void fx_save(struct k_work *w) { settings_save_one("csfx/state",&fx,sizeof(fx)); }
static K_WORK_DELAYABLE_DEFINE(fx_store, fx_save);
static int fx_load(const char *name,size_t len,settings_read_cb read_cb,void *arg) {
    struct fx_config saved;
    if (strcmp(name,"state")) return -ENOENT;
    if (len == sizeof(saved) && read_cb(arg,&saved,len) == (int)len &&
        saved.version==1 && saved.mode<FX_TOTAL && saved.hue<360 && saved.sat<=100 &&
        saved.bright<=100 && saved.enabled<=1 && saved.speed>=1 && saved.speed<=8) fx=saved;
    return 0;
}
static void fx_start(struct k_work *w) {
    if (fx.mode>=4 && !host_led_mode) {
        rgb_invoke(RGB_OFF_CMD,0);
        fx_resume();
    }
}
static K_WORK_DELAYABLE_DEFINE(fx_boot, fx_start);
static int fx_commit(void) { k_work_reschedule(&fx_boot,K_MSEC(650)); return 0; }
SETTINGS_STATIC_HANDLER_DEFINE(csfx,"csfx",NULL,fx_load,fx_commit,NULL);
#endif

static int fx_command(uint32_t op,uint32_t value,int h,int s,int b) {
    static int screen_cursor=-1;
    bool extended = fx.mode >= 4;
    int err = 0;
#if CT_SPLIT_RGB && IS_ENABLED(CONFIG_SETTINGS)
    if (op==240) {
        if (value>=BANK_SLOTS || !bank_slot_used(value)) return -EINVAL;
        op=RGB_EFS_CMD;
        value+=FX_COUNT;
    }
#endif
    if (op==RGB_EFF_CMD || op==RGB_EFR_CMD) {
        value=screen_cursor>=0?screen_cursor:fx.mode;
        do {
            value=(value + (op==RGB_EFF_CMD ? 1 : FX_TOTAL-1)) % FX_TOTAL;
#if CT_SPLIT_RGB && IS_ENABLED(CONFIG_SETTINGS)
            if (value>=FX_COUNT && !bank_slot_used(value-FX_COUNT)) continue;
#endif
            break;
        } while (true);
        op=RGB_EFS_CMD;
    }
    if (op==RGB_EFS_CMD) {
        if (value>=FX_TOTAL) return -EINVAL;
        screen_cursor=-1;
#if CT_SPLIT_RGB && IS_ENABLED(CONFIG_SETTINGS)
        if (value>=FX_COUNT) {
            int slot=value-FX_COUNT;
            if (!bank_slot_used(slot)) return -EINVAL;
            if (bank_panels(slot)) return -EIO;
            if (bank_slots[slot].version&BANK_NO_RGB) { screen_cursor=value; return 0; }
        }
#endif
        led_exit_host();
        fx.mode=value;
        fx.enabled=1;
        fx_phase=0;
        if (value>=4) {
            if (!extended) err=rgb_invoke(RGB_OFF_CMD,0);
        } else {
            k_work_cancel_delayable(&fx_work);
            split_rgb_send(NULL);
            err=rgb_invoke(RGB_EFS_CMD,value);
            /* Extended effects keep their own HSV. Restore that exact color
             * when returning to the native ZMK renderer on both halves. */
            if (err>=0) err=rgb_invoke(RGB_COLOR_HSB_CMD,
                RGB_COLOR_HSB_VAL(fx.hue,fx.sat,fx.bright));
            if (err>=0) err=rgb_invoke(RGB_ON_CMD,0);
        }
    } else {
        led_exit_host();
        switch (op) {
        case RGB_TOG_CMD: fx.enabled=!fx.enabled; break;
        case RGB_ON_CMD: fx.enabled=1; break;
        case RGB_OFF_CMD: fx.enabled=0; break;
        case RGB_SPI_CMD: fx.speed=MIN(8,fx.speed+1); break;
        case RGB_SPD_CMD: fx.speed=MAX(1,fx.speed-1); break;
        case RGB_HUI_CMD: fx.hue=(fx.hue+15)%360; break;
        case RGB_HUD_CMD: fx.hue=(fx.hue+345)%360; break;
        case RGB_BRI_CMD: fx.bright=MIN(100,fx.bright+5); break;
        case RGB_BRD_CMD: fx.bright=MAX(0,fx.bright-5); break;
        case RGB_SAI_CMD: fx.sat=MIN(100,fx.sat+5); break;
        case RGB_SAD_CMD: fx.sat=MAX(0,fx.sat-5); break;
        case RGB_COLOR_HSB_CMD: if (h>=0) { fx.hue=h; fx.sat=s; fx.bright=b; } break;
        default: return -EINVAL;
        }
        if (!extended) {
            /* The ZMK step sizes can differ from the editor and csrgb keys. */
            if (op==RGB_HUI_CMD || op==RGB_HUD_CMD || op==RGB_BRI_CMD ||
                op==RGB_BRD_CMD || op==RGB_SAI_CMD || op==RGB_SAD_CMD) {
                err=rgb_invoke(RGB_COLOR_HSB_CMD, RGB_COLOR_HSB_VAL(fx.hue,fx.sat,fx.bright));
            } else {
                err=rgb_invoke(op,value);
            }
        }
    }
    fx_resume();
#if IS_ENABLED(CONFIG_SETTINGS)
    k_work_reschedule(&fx_store,K_MSEC(850));
#endif
    return err;
}

/* Physical RGB keys use the same path as USB. Keep normal ZMK dispatch for 0..3. */
#define DT_DRV_COMPAT corne_studio_rgb
#if DT_HAS_COMPAT_STATUS_OKAY(DT_DRV_COMPAT)
struct fx_key { uint32_t op, value; };
K_MSGQ_DEFINE(fx_keys,sizeof(struct fx_key),12,4);
static void fx_dispatch(struct k_work *work) {
    struct fx_key key;
    while (!k_msgq_get(&fx_keys,&key,K_NO_WAIT)) fx_command(key.op,key.value,-1,0,0);
}
static K_WORK_DEFINE(fx_key_work,fx_dispatch);
static int fx_press(struct zmk_behavior_binding *binding,struct zmk_behavior_binding_event event) {
    struct fx_key key={binding->param1,binding->param2};
    if (!k_msgq_put(&fx_keys,&key,K_NO_WAIT)) k_work_submit(&fx_key_work);
    return ZMK_BEHAVIOR_OPAQUE;
}
static int fx_release(struct zmk_behavior_binding *binding,struct zmk_behavior_binding_event event) {
    return ZMK_BEHAVIOR_OPAQUE;
}
static const struct behavior_driver_api fx_api = {.binding_pressed=fx_press,.binding_released=fx_release};
BEHAVIOR_DT_INST_DEFINE(0,NULL,NULL,NULL,NULL,POST_KERNEL,CONFIG_KERNEL_INIT_PRIORITY_DEFAULT,&fx_api);
#endif
#undef DT_DRV_COMPAT
