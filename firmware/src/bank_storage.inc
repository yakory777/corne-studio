/* Slot RAM is read and replaced only on the system workqueue after boot. */
#include "bank.h"
#include <zephyr/settings/settings.h>
struct bank_record bank_slots[BANK_SLOTS];

static int movie_commit(void);
static uint8_t screens[2]={BANK_ALL,BANK_ALL};
#if IS_ENABLED(CONFIG_SETTINGS)
static const char slot_keys[]="0123456789abcdef";
static int bank_load(const char *key,size_t n,settings_read_cb read_cb,void *arg) {
    if (key && !strcmp(key,"screens")) {
        uint8_t v[2];
        if (n==2 && read_cb(arg,v,n)==2) for (int i=0;i<2;i++) screens[i]=v[i]<BANK_SLOTS?v[i]:BANK_ALL;
        return 0;
    }
    if (!key || !*key || key[1]) return -ENOENT;
    const char *id=strchr(slot_keys,key[0]);
    if (!id) return -ENOENT;
    struct bank_record *r=&bank_slots[id-slot_keys];
    if (n>sizeof(*r) || read_cb(arg,r,n)!=(int)n || !bank_valid(r,n)) r->count=0;
    return 0;
}
SETTINGS_STATIC_HANDLER_DEFINE(csbank,"csbank",NULL,bank_load,movie_commit,NULL);
#endif
int bank_store(unsigned slot,const struct bank_record *r) {
#if IS_ENABLED(CONFIG_SETTINGS)
    if (slot>=BANK_SLOTS || !bank_valid(r,bank_size(r))) return -EINVAL;
    char path[]="csbank/0";
    path[7]=slot_keys[slot];
    if (!r->count) {
        if (!bank_slots[slot].count) return 0;
        int err=settings_delete(path);
        if (!err) memset(&bank_slots[slot],0,sizeof(*r));
        return err;
    }
    if (!memcmp(&bank_slots[slot],r,bank_size(r))) return 0;
    int err=settings_save_one(path,r,bank_size(r));
    if (!err) bank_slots[slot]=*r;
    return err;
#else
    return -ENOTSUP;
#endif
}
