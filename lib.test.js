// Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIZE, isRainColor, maskFromRGBA, toPixel, pixelSizeM, inBounds, countRain,
  estimateShift, assess, sgtString, compass,
} from './lib.js';

const bbox = {
  upperLeft: { longitude: 103.342685, latitude: 1.97854 },
  lowerRight: { longitude: 104.602315, latitude: 0.719515 },
};
const px = pixelSizeM(bbox);
// stop placed at the middle of the image
const mid = { lat: (1.97854 + 0.719515) / 2, lng: (103.342685 + 104.602315) / 2 };
const { x: CX, y: CY } = toPixel(mid.lat, mid.lng, bbox);

function disc(cx, cy, r) {
  const m = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) m[y * SIZE + x] = 1;
  }
  return m;
}
const empty = () => new Uint8Array(SIZE * SIZE);

test('legend colours are rain, transparent/other is not', () => {
  assert.equal(isRainColor(0, 255, 255, 255), true);
  assert.equal(isRainColor(255, 0, 255, 255), true);
  assert.equal(isRainColor(0, 255, 255, 0), false);
  assert.equal(isRainColor(255, 255, 255, 255), false);
  assert.equal(isRainColor(0, 0, 0, 255), false);
});

test('maskFromRGBA respects alpha', () => {
  const d = new Uint8ClampedArray(SIZE * SIZE * 4);
  d.set([0, 255, 0, 255], 0); // rain pixel
  d.set([0, 255, 0, 0], 4); // transparent, ignore
  const m = maskFromRGBA(d);
  assert.equal(m[0], 1);
  assert.equal(m[1], 0);
});

test('pixel size is ~290 m and 1 km is ~3.4 px', () => {
  assert.ok(px.mx > 270 && px.mx < 310, px.mx);
  assert.ok(px.my > 270 && px.my < 310, px.my);
});

test('toPixel maps corners and bounds', () => {
  const ul = toPixel(1.97854, 103.342685, bbox);
  assert.ok(Math.abs(ul.x) < 1e-6 && Math.abs(ul.y) < 1e-6);
  assert.equal(inBounds(1.3, 103.8, bbox), true);
  assert.equal(inBounds(2.5, 103.8, bbox), false);
});

test('rain on the stop -> now', () => {
  const f = disc(CX, CY, 6);
  const r = assess([empty(), empty(), f], mid.lat, mid.lng, bbox);
  assert.equal(r.state, 'now');
});

test('fewer than 3 rainy pixels in the circle is ignored', () => {
  const m = empty();
  m[Math.round(CY) * SIZE + Math.round(CX)] = 1;
  m[Math.round(CY) * SIZE + Math.round(CX) + 1] = 1;
  assert.equal(countRain(m, CX, CY, 1000, px), 2);
  assert.equal(assess([empty(), empty(), m], mid.lat, mid.lng, bbox).state, 'dry');
});

test('clear sky -> dry', () => {
  assert.equal(assess([empty(), empty(), empty()], mid.lat, mid.lng, bbox).state, 'dry');
});

test('estimateShift recovers a 7 px eastward move', () => {
  const s = estimateShift(disc(CX - 20, CY, 12), disc(CX - 13, CY, 12), CX, CY);
  assert.deepEqual([s.dx, s.dy], [7, 0]);
});

test('storm moving toward the stop -> soon, with a plausible ETA', () => {
  // 7 px / 5 min eastward; leading edge is 18 px (~5 km) from the stop now
  const frames = [disc(CX - 44, CY, 10), disc(CX - 37, CY, 10), disc(CX - 30, CY, 10)];
  const r = assess(frames, mid.lat, mid.lng, bbox);
  assert.equal(r.state, 'soon');
  assert.ok(r.etaMin >= 9 && r.etaMin <= 14, `eta ${r.etaMin}`);
  assert.equal(compass(r.fromDeg), 'W'); // moving east = coming from the west
  assert.ok(r.speedKmh > 15 && r.speedKmh < 25, `speed ${r.speedKmh}`);
});

test('storm moving away -> dry', () => {
  const frames = [disc(CX - 30, CY, 10), disc(CX - 37, CY, 10), disc(CX - 44, CY, 10)];
  assert.equal(assess(frames, mid.lat, mid.lng, bbox).state, 'dry');
});

test('storm too far to arrive within 15 min -> dry', () => {
  const frames = [disc(CX - 114, CY, 10), disc(CX - 107, CY, 10), disc(CX - 100, CY, 10)];
  assert.equal(assess(frames, mid.lat, mid.lng, bbox).state, 'dry');
});

test('sgtString formats Singapore time', () => {
  assert.equal(sgtString(Date.parse('2026-12-02T13:20:00+08:00')), '2026-12-02T13:20:00');
  assert.equal(sgtString(Date.parse('2026-12-02T00:05:00+08:00')), '2026-12-02T00:05:00');
});
