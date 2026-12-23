/* Bluetooth callbacks never drive LVGL or block on a display lock. */
static struct oled_rx panel_rx;
static uint8_t panel_back[OLED_SIZE], panel_front[OLED_SIZE], panel_contrast;
static bool panel_reset;
static void panel_update(struct k_work *work) {
    k_spinlock_key_t key=k_spin_lock(&lock);
    bool reset=panel_reset;
    uint8_t contrast=panel_contrast;
    if (!reset) memcpy(panel_front,panel_back,OLED_SIZE);
    k_spin_unlock(&lock,key);
    static int previous=-1;
    bank_pause_screen(!reset);
    if (reset) {
        previous=-1;
        ct_display_set_mode(false);
        ct_display_set_contrast(160);
    } else {
        if (previous!=contrast) { ct_display_set_contrast(contrast); previous=contrast; }
        ct_display_set_image(panel_front);
    }
}
static K_WORK_DEFINE(panel_work,panel_update);
static ssize_t panel_receive(const uint8_t *p,uint16_t len) {
    k_spinlock_key_t key=k_spin_lock(&lock);
    int state=oled_accept(&panel_rx,p,len);
    if (state>0) {
        panel_reset=state==2;
        panel_contrast=panel_rx.contrast;
        if (!panel_reset) memcpy(panel_back,panel_rx.bits,OLED_SIZE);
    }
    k_spin_unlock(&lock,key);
    if (state<0) return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
    if (state>0) k_work_submit(&panel_work);
    return len;
}
