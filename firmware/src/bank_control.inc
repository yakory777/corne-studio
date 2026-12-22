/* Runs on the same workqueue as the command parser and fx_tick. */
static struct bank_record staged[2];
static unsigned target, received;
static bool writing_bank;

static int bank_number(char **args,int limit) {
    char *s=next_tok(args);
    if (!s || !*s || strlen(s)>5 || strspn(s,"0123456789")!=strlen(s)) return -1;
    int v=atoi(s);
    return v<=limit?v:-1;
}

static const char *bank_select(int slot) {
    if (slot<0 || slot>=BANK_SLOTS || !bank_slots[slot].count) return "ERR BANK empty";
    if (bank_slots[slot].layer!=BANK_ALL) {
        int base=bank_pick(bank_slots,fx.mode-FX_COUNT,BANK_ALL);
        if (base>=0) slot=base;
    }
    if (fx_command(RGB_EFS_CMD,FX_COUNT+slot,-1,0,0)<0) return "ERR BANK start";
    k_work_cancel_delayable(&fx_store);
    if (settings_save_one("csfx/state",&fx,sizeof(fx))) return "ERR BANK selection";
    return NULL;
}

void bank_complete(bool ok) {
    writing_bank=false;
    received=0;
    if (!ok) { ct_printf("ERR BANK peer"); return; }
    if (bank_store(target,&staged[0])) { ct_printf("ERR BANK main"); return; }
    const char *err=bank_select(target);
    if (err) ct_printf("%s",err);
    else ct_printf("OK BANK SAVE %u",target);
}

static const char *cmd_bank(char *args) {
    if (writing_bank) return "ERR BANK busy";
    char *op=next_tok(&args);
    if (!op) return "ERR BANK command";
    if (!strcmp(op,"PLAY")) return bank_select(bank_number(&args,BANK_SLOTS-1));
    if (!strcmp(op,"FRAME")) {
        int i=bank_number(&args,BANK_FRAMES-1);
        char *h=next_tok(&args);
        if (!i) received=0;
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
    if (slot<0 || layer<0 || (layer>=32 && layer!=BANK_ALL) || period<400 ||
        (count!=1 && count!=BANK_FRAMES) || received!=(unsigned)count) return "ERR BANK parameters";
    for (int i=0;i<BANK_SLOTS;i++) {
        if (i!=slot && layer!=BANK_ALL && bank_slots[i].count && bank_slots[i].layer==layer)
            return "ERR BANK duplicate";
    }
    for (int j=1;j>=0;j--) {
        struct bank_record *r=&staged[j];
        r->version=1;
        r->count=count;
        r->layer=layer;
        bank_set(r->period,period);
        bank_set(r->peer,j?0:bank_get(staged[1].crc));
        bank_set(r->crc,bank_crc(r));
    }
    target=slot;
    writing_bank=true;
    bank_upload(target,&staged[1]);
    return ""; /* Completion includes the remote storage acknowledgement. */
}
