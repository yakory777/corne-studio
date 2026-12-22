/* Slot RAM is read and replaced only on the system workqueue after boot. */
#include "bank.h"
#include <zephyr/settings/settings.h>
struct bank_record bank_slots[BANK_SLOTS];

#if IS_ENABLED(CONFIG_SETTINGS)
static int bank_load(const char *key,size_t n,settings_read_cb read_cb,void *arg) {
    if (!key || key[0]<'0' || key[0]>='0'+BANK_SLOTS || key[1]) return -ENOENT;
    struct bank_record *r=&bank_slots[key[0]-'0'];
    if (n>sizeof(*r) || read_cb(arg,r,n)!=(int)n || !bank_valid(r,n)) r->count=0;
    return 0;
}
SETTINGS_STATIC_HANDLER_DEFINE(csbank,"csbank",NULL,bank_load,NULL,NULL);
#endif
int bank_store(unsigned slot,const struct bank_record *r) {
#if IS_ENABLED(CONFIG_SETTINGS)
    if (slot>=BANK_SLOTS || !bank_valid(r,bank_size(r))) return -EINVAL;
    char path[]="csbank/0";
    path[7]+=(char)slot;
    if (!memcmp(&bank_slots[slot],r,bank_size(r))) return 0;
    int err=settings_save_one(path,r,bank_size(r));
    if (!err) bank_slots[slot]=*r;
    return err;
#else
    return -ENOTSUP;
#endif
}
