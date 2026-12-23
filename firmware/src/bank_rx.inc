static struct bank_rx incoming;
static atomic_t saving, saved;
static void store_incoming(struct k_work *work) {
    int err=bank_store(incoming.slot,&incoming.data);
    if (!err) atomic_set(&saved,1+((int)incoming.slot<<16)+bank_get(incoming.data.crc));
    atomic_clear(&saving);
}
static K_WORK_DEFINE(store_slot,store_incoming);
static ssize_t bank_receive(const uint8_t *p,size_t n) {
    if (atomic_get(&saving)) return BT_GATT_ERR(BT_ATT_ERR_UNLIKELY);
    if (p[1]==BANK_CHECK) {
        if (n!=5 || p[4]>=BANK_RECORDS || atomic_get(&saved)!=1+((int)p[4]<<16)+bank_get(p+2))
            return BT_GATT_ERR(BT_ATT_ERR_UNLIKELY);
        return n;
    }
    enum rgb_result result=bank_accept(&incoming,p,n);
    if (result==RGB_INVALID) return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
    atomic_clear(&saved);
    if (result==RGB_COMPLETE) {
        atomic_set(&saving,1);
        if (k_work_submit(&store_slot)<0) {
            atomic_clear(&saving);
            return BT_GATT_ERR(BT_ATT_ERR_UNLIKELY);
        }
    }
    return n;
}
