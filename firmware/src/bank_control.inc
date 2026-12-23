/* Runs on the same workqueue as the command parser and fx_tick. */
static struct bank_record staged[2];
static unsigned target, received, logical_slot;
static bool deleting;
static int dropping=-1;
static unsigned movie_frames[2];
static bool writing_bank;

/* Keep the original comma-separated layers. One extra token identifies cached previews. */
static const char *bank_list(void) {
    static char list[BANK_SLOTS*10+BANK_LAYERS*9+64];
    char *p=list;
    for (int i=0;i<BANK_SLOTS;i++) {
        const struct bank_record *r=&bank_slots[i];
        p+=sprintf(p,"%d%c",r->count?(int)r->layer:bank_slot_used(i)?255:-1,i==BANK_SLOTS-1?' ':',');
    }
    memcpy(p,"bmeta=",6);
    p+=6;
    for (int i=0;i<BANK_SLOTS;i++) {
        const struct bank_record *r=&bank_slots[i];
        p+=sprintf(p,"%x%x%04x",r->count?(unsigned)(r->version>>4):0u,(unsigned)r->count,r->count?(unsigned)bank_get(r->crc):0u);
    }
    p+=sprintf(p," screens=%d,%d blayers=",bank_screen_slot(0),bank_screen_slot(1));
    for (int i=0;i<BANK_LAYERS;i++) {
        const struct bank_layer *r=&bank_layers[i];
        p+=sprintf(p,"%02x%02x%04x",r->count?(unsigned)(r->version>>4):255u,
            r->count?(unsigned)r->layer:255u,r->count?(unsigned)bank_get(r->crc):0u);
    }
    return list;
}

static int bank_number(char **args,int limit) {
    char *s=next_tok(args);
    if (!s || !*s || strlen(s)>5 || strspn(s,"0123456789")!=strlen(s)) return -1;
    int v=atoi(s);
    return v<=limit?v:-1;
}

static const char *bank_select(int slot) {
    if (slot<0 || slot>=BANK_SLOTS || !bank_slot_used(slot)) return "ERR BANK empty";
    if (fx_command(RGB_EFS_CMD,FX_COUNT+slot,-1,0,0)<0) return "ERR BANK start";
    k_work_cancel_delayable(&fx_store);
    if (settings_save_one("csfx/state",&fx,sizeof(fx))) return "ERR BANK selection";
    return NULL;
}

void bank_complete(bool ok) {
    if (!ok) { writing_bank=false; received=0; ct_printf("ERR BANK peer"); return; }
    if (bank_store(target,&staged[0])) { writing_bank=false; received=0; ct_printf("ERR BANK main"); return; }
    if (deleting && target>=BANK_SLOTS) {
        int next=bank_find_layer(bank_layers,logical_slot,BANK_ALL);
        target=next<0?logical_slot:(unsigned)next;
        bank_upload(target,&staged[1]);
        return;
    }
    writing_bank=false;
    received=0;
    if (dropping>=0) {
        const int layer=dropping;dropping=-1;
        if (!bank_slot_used(logical_slot) && fx.mode==FX_COUNT+logical_slot) {
            if (fx_command(RGB_EFS_CMD,0,-1,0,0)<0 ||
                settings_save_one("csfx/state",&fx,sizeof(fx))) {
                ct_printf("ERR BANK selection");return;
            }
        }
        ct_printf("OK BANK DROP %u %d",logical_slot,layer);
        return;
    }
    if (target>=BANK_SLOTS) {
        /* Keep the current slot and its OLED playback untouched when editing a layer. */
        if (fx.mode!=FX_COUNT+logical_slot) {
            if (bank_select(logical_slot)) { ct_printf("ERR BANK selection"); return; }
        }
        ct_printf("OK BANK SAVE %u %04x",logical_slot,(unsigned)bank_get(staged[0].crc));
        return;
    }
    if (!staged[0].count || (staged[0].version&BANK_NO_RGB)) {
        if (bank_panels(target)) { ct_printf("ERR BANK selection"); return; }
        if (staged[0].count) {
            ct_printf("OK BANK SAVE %u %04x",target,(unsigned)bank_get(staged[0].crc));
            return;
        }
        if (fx.mode==FX_COUNT+target) {
            unsigned next=0;
            for (int i=0;i<BANK_SLOTS;i++) if (bank_slot_used(i) && !(bank_slots[i].version&BANK_NO_RGB)) {
                next=FX_COUNT+i;
                if (bank_slots[i].layer==BANK_ALL) break;
            }
            if (fx_command(RGB_EFS_CMD,next,-1,0,0)<0 ||
                settings_save_one("csfx/state",&fx,sizeof(fx))) {
                ct_printf("ERR BANK selection"); return;
            }
        }
        ct_printf("OK BANK DELETE %u",target);
        return;
    }
    const char *err=bank_select(target);
    if (err) ct_printf("%s",err);
    else ct_printf("OK BANK SAVE %u %04x",target,(unsigned)bank_get(staged[0].crc));
}

static const char *cmd_bank(char *args) {
    if (writing_bank) return "ERR BANK busy";
    char *op=next_tok(&args);
    if (!op) return "ERR BANK command";
    if (!strcmp(op,"STOP")) return bank_panels(-1)?"ERR BANK selection":NULL;
    if (!strcmp(op,"OLED")) {
        int side=bank_number(&args,1), frame=bank_number(&args,7);
        int period=bank_number(&args,60000);
        const char *h=next_tok(&args);
        if (!received || side<0 || frame<0 || period<400 || !h || strlen(h)!=256 ||
            movie_frames[side]!=(unsigned)frame) return "ERR BANK oled";
        uint8_t *dst=staged[side].extra;
        if (!frame) bank_set(dst,period);
        if (bank_get(dst)!=period) return "ERR BANK period";
        for (int j=0;j<128;j++) {
            int a=hexval(h[j*2]), b=hexval(h[j*2+1]);
            if (a<0 || b<0) return "ERR BANK hex";
            dst[2+128*frame+j]=(a<<4)|b;
        }
        movie_frames[side]++;
        return NULL;
    }
    if (!strcmp(op,"PLAY")) return bank_select(bank_number(&args,BANK_SLOTS-1));
    if (!strcmp(op,"DROP")) {
        int slot=bank_number(&args,BANK_SLOTS-1);
        int layer=bank_number(&args,BANK_TRIGGER_LIMIT-1);
        if (slot<0 || layer<BANK_CTRL || *args) return "ERR BANK parameters";
        const int physical=bank_find_layer(bank_layers,slot,layer);
        if (physical<0) return "ERR BANK empty";
        memset(staged,0,sizeof(staged));
        for (int i=0;i<2;i++) {
            staged[i].version=3;staged[i].layer=BANK_ALL;
            bank_set(staged[i].period,1000);bank_set(staged[i].crc,bank_crc(&staged[i]));
        }
        received=0;logical_slot=slot;target=physical;deleting=false;dropping=layer;
        writing_bank=true;bank_upload(target,&staged[1]);return "";
    }
    if (!strcmp(op,"DELETE")) {
        int slot=bank_number(&args,BANK_SLOTS-1);
        if (slot<0) return "ERR BANK parameters";
        memset(staged,0,sizeof(staged));
        for (int i=0;i<2;i++) {
            staged[i].version=3;
            staged[i].layer=BANK_ALL;
            bank_set(staged[i].period,1000);
            bank_set(staged[i].crc,bank_crc(&staged[i]));
        }
        received=0;
        logical_slot=slot;
        deleting=true;dropping=-1;
        int first=bank_find_layer(bank_layers,slot,BANK_ALL);
        target=first<0?(unsigned)slot:(unsigned)first;
        writing_bank=true;
        bank_upload(target,&staged[1]);
        return "";
    }
    if (!strcmp(op,"FRAME")) {
        int i=bank_number(&args,BANK_FRAMES-1);
        char *h=next_tok(&args);
        if (!i) received=movie_frames[0]=movie_frames[1]=0;
        if (i<0 || (unsigned)i!=received || !h || strlen(h)!=4*RGB_BYTES) {
            received=0;
            return "ERR BANK frame";
        }
        for (int j=0;j<2*RGB_BYTES;j++) {
            int a=hexval(h[j*2]), b=hexval(h[j*2+1]);
            if (a<0 || b<0) { received=0; return "ERR BANK hex"; }
            staged[j/RGB_BYTES].frame[i][j%RGB_BYTES]=(a<<4)|b;
        }
        received++;
        return NULL;
    }
    if (strcmp(op,"SAVE")) return "ERR BANK command";
    int slot=bank_number(&args,BANK_SLOTS-1);
    int layer=bank_number(&args,BANK_ALL);
    int period=bank_number(&args,60000);
    int count=bank_number(&args,BANK_FRAMES);
    int hold=*args?bank_number(&args,1):0;
    int mask=*args?bank_number(&args,7):0;
    if (mask<0 || ((mask&4) && (!(mask&3) || layer!=BANK_ALL)) ||
        movie_frames[0]!=((mask&1)?8u:0u) || movie_frames[1]!=((mask&2)?8u:0u))
        return "ERR BANK oled";
    if (slot<0 || hold<0 || layer<0 || (layer>=BANK_TRIGGER_LIMIT && layer!=BANK_ALL) || period<400 ||
        count<1 || received!=(unsigned)count) return "ERR BANK parameters";
    if ((mask&4) && (fx.mode==FX_COUNT+slot || bank_current()==slot)) return "ERR BANK active";
    if ((mask&3) && !(mask&4) && layer!=BANK_ALL) return "ERR BANK layer";
    int physical=slot;
    if (layer!=BANK_ALL) {
        if (bank_slots[slot].count && (bank_slots[slot].version&BANK_NO_RGB)) return "ERR BANK active";
        physical=bank_find_layer(bank_layers,slot,layer);
        if (physical<0) {
            for (int i=0;i<BANK_LAYERS;i++) if (!bank_layers[i].count) { physical=BANK_SLOTS+i; break; }
        }
        if (physical<0) return "ERR BANK layers full";
    } else {
        if ((mask&4) && bank_find_layer(bank_layers,slot,BANK_ALL)>=0) return "ERR BANK active";
        /* Don't erase a legacy layer-only record when adding the common profile. */
        const struct bank_record *old=&bank_slots[slot];
        if (old->count && old->layer!=BANK_ALL &&
            bank_find_layer(bank_layers,slot,old->layer)<0) return "ERR BANK legacy";
    }
    for (int j=1;j>=0;j--) {
        struct bank_record *r=&staged[j];
        int flags=j?((mask&4)|((mask&1)<<1)|((mask&2)>>1)):mask;
        r->version=layer==BANK_ALL?((hold?2:1)|(flags<<4)):((hold?5:4)|(slot<<4));
        r->count=count;
        r->layer=layer;
        if (flags&1) memmove((uint8_t *)r+BANK_HEAD+count*RGB_BYTES,r->extra,BANK_MOVIE_BYTES);
        bank_set(r->period,period);
        bank_set(r->peer,j?0:bank_get(staged[1].crc));
        bank_set(r->crc,bank_crc(r));
    }
    logical_slot=slot;
    deleting=false;dropping=-1;
    target=physical;
    writing_bank=true;
    bank_upload(target,&staged[1]);
    return ""; /* Completion includes the remote storage acknowledgement. */
}
