/* Single sender, one acknowledged fragment in flight. Coalesce queued frames. */
struct panel_frame { uint8_t data[OLED_SIZE], contrast; bool reset; };
static struct panel_frame queued_panel, current_panel;
static atomic_t panel_queued, panel_error, panel_count, panel_wait;
static uint8_t panel_index, panel_id;
static bool panel_running;
int oled_count(void) { return atomic_get(&panel_count); }
int oled_error(void) { return atomic_get(&panel_error); }
void oled_send(const uint8_t *bits,uint8_t contrast) {
    k_spinlock_key_t key=k_spin_lock(&lock);
    if (bits) memcpy(queued_panel.data,bits,OLED_SIZE);
    queued_panel.reset=!bits;
    queued_panel.contrast=contrast;
    atomic_set(&panel_queued,1);
    k_spin_unlock(&lock,key);
}
static void panel_done(int err) {
    atomic_set(&panel_error,err);
    if (err || current_panel.reset || ++panel_index==OLED_PARTS) {
        if (!err && !current_panel.reset) atomic_inc(&panel_count);
        panel_running=false;
    }
    atomic_clear(&panel_wait);
}
static bool panel_pending(void) {
    return !atomic_get(&panel_wait) && (panel_running || atomic_get(&panel_queued));
}
static void panel_step(struct bt_conn *peer) {
    if (!panel_pending() || k_sem_take(&tx_slot,K_NO_WAIT)) return;
    if (!panel_running) {
        k_spinlock_key_t key=k_spin_lock(&lock);
        current_panel=queued_panel;
        atomic_clear(&panel_queued);
        k_spin_unlock(&lock,key);
        panel_running=true;
        panel_id++;
        panel_index=0;
    }
    request_bytes[0]=panel_id;
    request_bytes[1]=OLED_MARK;
    request_bytes[2]=current_panel.reset?OLED_CLEAR:panel_index;
    request_bytes[3]=current_panel.contrast;
    if (!current_panel.reset)
        memcpy(request_bytes+4,current_panel.data+panel_index*OLED_PART,OLED_PART);
    atomic_set(&panel_wait,1);
    request=(struct bt_gatt_write_params){
        .func=confirmed,.handle=(uint16_t)atomic_get(&handle),.offset=0,
        .data=request_bytes,.length=current_panel.reset?4:20,
    };
    int err=bt_gatt_write(peer,&request);
    if (err) { panel_done(err); k_sem_give(&tx_slot); }
}
