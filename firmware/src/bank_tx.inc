/* The USB command holds the staging buffers until bank_complete on sysworkq. */
static const struct bank_record *upload_data;
static uint8_t upload_slot;
static atomic_t upload_pending;
static bool upload_ok;
static void upload_finished(struct k_work *work) {
#if IS_ENABLED(CONFIG_CORNE_TOOL) && IS_ENABLED(CONFIG_SETTINGS)
    bank_complete(upload_ok);
#endif
}
static K_WORK_DEFINE(upload_result,upload_finished);
void bank_upload(unsigned slot,const struct bank_record *r) {
    upload_slot=slot;
    upload_data=r;
    atomic_set(&upload_pending,1);
    k_sem_give(&pending);
}
static void finish_upload(bool success) {
    upload_ok=success;
    atomic_clear(&upload_pending);
    k_work_submit(&upload_result);
}
static bool transfer_slot(struct bt_conn *peer,uint8_t seq) {
    const struct bank_record *r=upload_data;
    uint8_t p[4+BANK_CHUNK]={seq,BANK_DATA,0,upload_slot};
    size_t size=bank_size(r);
    int64_t deadline=k_uptime_get()+12000;
    for (size_t off=0;off<size;off+=BANK_CHUNK) {
        size_t len=MIN(BANK_CHUNK,size-off);
        p[2]=off/BANK_CHUNK;
        memcpy(p+4,(const uint8_t *)r+off,len);
        if (k_uptime_get()>deadline || !send_request(peer,p,len+4)) return false;
    }
    /* ATT accepted the bytes. Wait separately for the flash write. */
    p[1]=BANK_CHECK;
    memcpy(p+2,r->crc,2);
    p[4]=upload_slot;
    for (int i=0;i<20 && k_uptime_get()<deadline;i++) {
        k_sleep(K_MSEC(80));
        if (send_request(peer,p,5)) return true;
        if (!usable(peer)) break;
    }
    return false;
}
