import assert from 'node:assert/strict';
import fs from 'node:fs';
import { names, sample, buildGallery } from '../app/renderer/js/builtin.js';
import { DemoDevice } from '../app/renderer/js/demo.js';
import { parseKeymap, serializeKeymap } from '../app/renderer/js/keymap.js';
const map=parseKeymap(fs.readFileSync('config/corne.keymap','utf8'));
assert.equal(map.layers[1].bindings[26],'&csrgb RGB_EFF');
assert.ok(map.layers.every(l=>l.bindings.length===42));
assert.match(serializeKeymap(map),/csrgb: csrgb/);
assert.equal(new Set(names).size,24);
const mock=()=>({style:{}, dataset:{}, children:[], append(...els){this.children.push(...els)}});
globalThis.document={createElement:mock};
const root=mock();
const d=new DemoDevice();
try {
  buildGallery(root,c=>d.handle('RGB '+c));
  const buttons=root.children.flatMap(row=>row.children.slice(1));
  assert.equal(buttons.length,24);
  const fingerprints=new Set();
  for(let mode=0;mode<24;mode++){
    buttons[mode].onclick();
    assert.equal(d.fx,mode);
    const frames=[];
    for (const phase of [0,19,64,127,253,65535]) {
      const row=[];
      for(let i=0;i<54;i++) {
        const color=sample(mode,i>=27,i%27,phase,0,100,30);
        assert.ok(color.every(x=>Number.isInteger(x)&&x>=0&&x<=77));
        row.push(...color);
      }
      frames.push(row.join(','));
    }
    fingerprints.add(frames.join('/'));
    if(mode>=8) assert.ok(new Set(frames).size>1,names[mode]);
  }
  assert.equal(fingerprints.size,24);
  d.handle('RGB EFF');assert.equal(d.fx,0);
  d.handle('RGB EFR');assert.equal(d.fx,23);
  d.handle('RGB EFS 24');assert.equal(d.fx,23);
  d.handle('RGB OFF');assert.equal(d.rgbOn,false);
  d.handle('RGB ON');assert.equal(d.rgbOn,true);
  console.log('PASS: 24 unique previews, 54 LEDs, gallery, mode cycling, power, keymap');
} finally { await d.close(); }
