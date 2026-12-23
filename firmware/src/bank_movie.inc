/* Independent OLED selections. Only the central persists the selection.
 * The peripheral gets a short sync packet, never a stream of bitmaps. */

static bool movie_paused;
static int movie_previous=-1;
static int movie_index=-1;
#if !IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL)
static uint16_t movie_crc;
#endif
static uint8_t screen_epoch;
static atomic_t movie_sync;
static void movie_tick(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(movie_work,movie_tick);
static int movie_commit(void) {
    k_work_reschedule(&movie_work,K_MSEC(900));
    return 0;
}
int bank_screen_slot(int side) { return screens[side]==BANK_ALL?-1:screens[side]; }
void bank_pause_screen(bool paused) {
    movie_paused=paused;
    movie_index=-1;
    if (!paused) k_work_reschedule(&movie_work,K_NO_WAIT);
}
#if IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL)
static atomic_t movie_packet;
int bank_panels(int slot) {
    uint8_t next[2]={BANK_ALL,BANK_ALL};
    if (slot>=BANK_SLOTS) return -EINVAL;
    if (slot>=0) {
        for (int i=0;i<2;i++) {
            if (bank_slots[slot].count && (bank_slots[slot].version&(BANK_LOCAL<<i))) next[i]=slot;
            else if (screens[i]!=slot) next[i]=screens[i];
        }
    }
#if IS_ENABLED(CONFIG_SETTINGS)
    if (memcmp(screens,next,sizeof(next))) {
        int err=settings_save_one("csbank/screens",next,sizeof(next));
        if (err) return err;
    }
#endif
    bool local=next[0]!=screens[0] || next[0]==slot || slot<0;
    bool remote=next[1]!=screens[1] || next[1]==slot || slot<0;
    memcpy(screens,next,sizeof(next));
    if (remote) screen_epoch++;
    if (local) bank_pause_screen(false);
    k_work_reschedule(&movie_work,K_NO_WAIT);
    return 0;
}
static void movie_send(struct bt_conn *peer) {
    uint32_t v=atomic_get(&movie_packet);
    uint8_t p[6]={0,BANK_MOVIE,v&255,(v>>8)&255,(v>>16)&255,v>>24};
    send_request(peer,p,sizeof(p));
}
#else
static atomic_t incoming_movie;
static void movie_received(const uint8_t *p) {
    atomic_set(&incoming_movie,p[2]|((uint32_t)bank_get(p+3)<<8)|((uint32_t)p[5]<<24));
    atomic_set(&movie_sync,1);
    k_work_reschedule(&movie_work,K_NO_WAIT);
}
#endif
static void movie_tick(struct k_work *work) {
#if IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL)
    static int64_t next_sync;
    static uint32_t sent=0xffffffff;
    int remote=bank_screen_slot(1);
    if (remote>=0 && (!bank_slots[remote].count || !(bank_slots[remote].version&BANK_REMOTE))) remote=-1;
    uint32_t msg=remote<0?BANK_ALL:((uint32_t)bank_get(bank_slots[remote].peer)<<8)|remote;
    msg|=(uint32_t)screen_epoch<<24;
    if ((remote>=0 || screen_epoch || sent!=0xffffffff) && (sent!=msg || k_uptime_get()>=next_sync)) {
        sent=msg;
        next_sync=k_uptime_get()+1500;
        atomic_set(&movie_packet,msg);
        atomic_set(&movie_sync,1);
        k_sem_give(&pending);
    }
#else
    if (atomic_cas(&movie_sync,1,0)) {
        uint32_t v=atomic_get(&incoming_movie);
        if (screens[0]!=(v&255) || screen_epoch!=(v>>24) || movie_crc!=(uint16_t)(v>>8)) {
            screens[0]=v&255;
            screen_epoch=v>>24;
            movie_crc=v>>8;
            movie_paused=false;
            movie_index=-1;
        }
    }
#endif
    int id=bank_screen_slot(0);
    if (id>=BANK_SLOTS || (id>=0 && (!bank_slots[id].count || !(bank_slots[id].version&BANK_LOCAL)))) id=-1;
#if !IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL)
    if (id>=0 && bank_get(bank_slots[id].crc)!=movie_crc) id=-1;
#endif
#if IS_ENABLED(CONFIG_CORNE_TOOL_DISPLAY)
    if (!movie_paused && id>=0) {
        static uint8_t pixels[512];
        const uint8_t *data=bank_movie(&bank_slots[id]);
        unsigned period=bank_get(data);
        int frame=(k_uptime_get_32()%period)*8/period;
        if (movie_previous!=id || movie_index!=frame) {
            bank_expand(data+2+128*frame,pixels);
            ct_display_set_image(pixels);
            movie_index=frame;
            movie_previous=id;
        }
    } else if (!movie_paused && movie_previous>=0) {
        ct_display_set_mode(false);
        movie_previous=movie_index=-1;
    }
#endif
    if (id>=0 || IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL))
        k_work_schedule(&movie_work,K_MSEC(id>=0?50:500));
}