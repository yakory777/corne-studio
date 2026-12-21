import { LEDS_PER_HALF } from './layout.js';
import { rgbToHex } from './effects.js';

// Device order is always central first, irrespective of the selected side.
export function encodeFrame(leds, colors, main, cal, split) {
  const frame = new Array(LEDS_PER_HALF * (split ? 2 : 1)).fill('000000');
  leds.forEach((led, i) => {
    const remote = led.half !== main;
    if (remote && !split) return;
    const [r, g, b] = colors[i];
    frame[led.index + (remote ? LEDS_PER_HALF : 0)] =
      rgbToHex([r * cal.r, g * cal.g, b * cal.b]);
  });
  return frame.join('');
}
