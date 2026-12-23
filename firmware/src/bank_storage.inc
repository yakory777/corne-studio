/* All RAM updates occur on sysworkq, apart from initial settings load. */
#include "bank.h"
#include <zephyr/settings/settings.h>
struct bank_record bank_slots[BANK_SLOTS];
struct bank_layer bank_layers[BANK_LAYERS];
BUILD_ASSERT(sizeof(struct bank_layer)==offsetof(struct bank_record,extra));
static struct bank_record view;
const struct bank_record *bank_get_record(unsigned id) {
    if (id<BANK_SLOTS) return &bank_slots[id];
    if (id>=BANK_RECORDS) return NULL;
    memcpy(&view,&bank_layers[id-BANK_SLOTS],sizeof(struct bank_layer));
    return &view;
}
bool bank_slot_used(unsigned slot) {
    return slot<BANK_SLOTS && (bank_slots[slot].count || bank_find_layer(bank_layers,slot,BANK_ALL)>=0);
}
static int movie_commit(void);
static uint8_t screens[2]={BANK_ALL,BANK_ALL};
#if IS_ENABLED(CONFIG_SETTINGS)
static const char slot_keys[]="0123456789abcdefghijklmnopqrstuv";
static int bank_load(const char *key,size_t n,settings_read_cb read_cb,void *arg) {
    if (key && !strcmp(key,"screens")) {
        uint8_t v[2];
        if (n==2 && read_cb(arg,v,n)==2) for (int i=0;i<2;i++) screens[i]=v[i]<BANK_SLOTS?v[i]:BANK_ALL;
        return 0;
    }
    if (!key || !*key || key[1]) return -ENOENT;
    const char *id=strchr(slot_keys,key[0]);
    if (!id) return -ENOENT;
    unsigned slot=id-slot_keys;
    if (n>sizeof(view) || read_cb(arg,&view,n)!=(int)n ||
        !bank_valid(&view,n) || !bank_id_valid(slot,&view)) return 0;
    if (slot<BANK_SLOTS) bank_slots[slot]=view;
    else memcpy(&bank_layers[slot-BANK_SLOTS],&view,sizeof(struct bank_layer));
    return 0;
}
SETTINGS_STATIC_HANDLER_DEFINE(csbank,"csbank",NULL,bank_load,movie_commit,NULL);
#endif
int bank_store(unsigned slot,const struct bank_record *r) {
#if IS_ENABLED(CONFIG_SETTINGS)
    if (!bank_id_valid(slot,r) || !bank_valid(r,bank_size(r))) return -EINVAL;
    char path[]="csbank/0";
    path[7]=slot_keys[slot];
    void *dst=slot<BANK_SLOTS?(void *)&bank_slots[slot]:(void *)&bank_layers[slot-BANK_SLOTS];
    size_t capacity=slot<BANK_SLOTS?sizeof(struct bank_record):sizeof(struct bank_layer);
    if (!r->count) {
        /* Always delete on flash, even after a partial earlier transaction. */
        int err=settings_delete(path);
        if (!err || err==-ENOENT) { memset(dst,0,capacity); return 0; }
        return err;
    }
    if (!memcmp(dst,r,bank_size(r))) return 0;
    int err=settings_save_one(path,r,bank_size(r));
    if (!err) { memset(dst,0,capacity); memcpy(dst,r,bank_size(r)); }
    return err;
#else
    return -ENOTSUP;
#endif
}
