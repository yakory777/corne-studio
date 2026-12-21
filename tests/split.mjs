import assert from 'node:assert/strict';
import { buildLeds } from '../app/renderer/js/layout.js';
import { EFFECTS, DEFAULT_PARAMS, makeRenderer } from '../app/renderer/js/effects.js';
import { DemoDevice } from '../app/renderer/js/demo.js';
import { Link, parseInfo } from '../app/renderer/js/serial.js';
import { encodeFrame } from '../app/renderer/js/split-rgb.js';

const leds = buildLeds();
assert.equal(new Set(leds.map(l => l.half + l.index)).size, 54);
const colors = leds.map(l => [l.index, l.half === 'L' ? 100 : 200, 30]);
for (const main of ['L','R']) {
  const d = new DemoDevice({side:main === 'L' ? 'left' : 'right'});
  const link = new Link();
  link.writer = d.writable.getWriter();
  try {
    d.handle('INFO');
    const info = parseInfo(new TextDecoder().decode((await d.readable.getReader().read()).value));
    assert.equal(info.split_rgb,'1');
    const cal = {r:1,g:0.5,b:2};
    const frame = encodeFrame(leds, colors, main, cal, true);
    assert.equal(frame.length,324);
    assert.equal(encodeFrame(leds, colors, main, cal, false),frame.slice(0,162));
    link.sendFrame(frame);
    await link.writing;
    for (let i=0;i<27;i++) {
      assert.deepEqual(d.frame[i],[i,main==='L'?50:100,60]);
      assert.deepEqual(d.remoteFrame[i],[i,main==='L'?100:50,60]);
    }
    for (const id of Object.keys(EFFECTS)) {
      const fn = makeRenderer(id, DEFAULT_PARAMS);
      const ctx = {pressed:new Set(),presses:[],layer:0,audio:{bands:Array(14).fill(1),level:0.8}};
      const encoded=encodeFrame(leds,leds.map(l=>fn(l,1,ctx)),main,cal,true);
      assert.match(encoded,/^[0-9a-f]{324}$/);
    }
    d.handle('LED FW');
    assert.equal(d.hostLed,false);
    assert.equal(d.remoteFrame,null);
  } finally { await d.close(); }
}
console.log('PASS: 54 LEDs, both roles, calibration, legacy frames, serial demo, stop, effects:',Object.keys(EFFECTS).length);
