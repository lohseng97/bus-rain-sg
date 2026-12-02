// Pure logic: no DOM, no network. Runs in the browser and in Node (tests).

export const SIZE = 480; // radar PNGs are 480x480
export const RADIUS_M = 1000; // "near the stop" radius
export const MIN_PIXELS = 3; // rainy pixels needed inside the circle
export const HORIZON_MIN = 15; // how far ahead we look
export const FRAME_MIN = 5; // minutes between radar frames

// NEA rainfall legend (from the dataset's API spec).
export const LEGEND = [
  [0,255,255],[0,239,239],[0,209,213],[0,186,191],[0,151,154],[0,131,125],[0,128,69],
  [0,137,56],[0,162,53],[0,183,41],[0,202,17],[0,218,13],[0,245,7],[0,255,0],
  [67,255,65],[72,255,70],[255,255,59],[255,255,0],[255,240,0],[255,220,0],
  [255,198,0],[255,178,0],[255,165,0],[255,138,0],[255,114,0],[255,73,0],
  [255,31,0],[229,0,0],[193,0,0],[182,0,106],[210,0,165],[212,0,170],[255,0,255],
];
const TOL2 = 40 * 40; // squared RGB distance tolerance (PNG is a palette, so exact in practice)

export function isRainColor(r, g, b, a = 255) {
  if (a < 128) return false;
  for (const [lr, lg, lb] of LEGEND) {
    const d = (r - lr) ** 2 + (g - lg) ** 2 + (b - lb) ** 2;
    if (d <= TOL2) return true;
  }
  return false;
}

/** RGBA bytes -> Uint8Array mask (1 = rain). */
export function maskFromRGBA(data, w = SIZE, h = SIZE) {
  const m = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < m.length; i++, p += 4) {
    m[i] = isRainColor(data[p], data[p + 1], data[p + 2], data[p + 3]) ? 1 : 0;
  }
  return m;
}

/** lat/lng -> pixel (float). bbox = {upperLeft:{latitude,longitude}, lowerRight:{...}} */
export function toPixel(lat, lng, bbox, size = SIZE) {
  const ul = bbox.upperLeft, lr = bbox.lowerRight;
  return {
    x: ((lng - ul.longitude) / (lr.longitude - ul.longitude)) * size,
    y: ((ul.latitude - lat) / (ul.latitude - lr.latitude)) * size,
  };
}

/** metres per pixel along x and y. */
export function pixelSizeM(bbox, size = SIZE) {
  const ul = bbox.upperLeft, lr = bbox.lowerRight;
  const midLat = (ul.latitude + lr.latitude) / 2;
  const mx = ((lr.longitude - ul.longitude) * 111320 * Math.cos((midLat * Math.PI) / 180)) / size;
  const my = ((ul.latitude - lr.latitude) * 110574) / size;
  return { mx, my };
}

export function inBounds(lat, lng, bbox) {
  const ul = bbox.upperLeft, lr = bbox.lowerRight;
  return lat <= ul.latitude && lat >= lr.latitude && lng >= ul.longitude && lng <= lr.longitude;
}

/** Count rainy pixels within radiusM of (cx,cy) (pixel coords, floats). */
export function countRain(mask, cx, cy, radiusM, px, size = SIZE) {
  const rx = radiusM / px.mx, ry = radiusM / px.my;
  let n = 0;
  for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(size - 1, Math.ceil(cy + ry)); y++) {
    for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(size - 1, Math.ceil(cx + rx)); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1 && mask[y * size + x]) n++;
    }
  }
  return n;
}

/**
 * Estimate rain motion (pixels per FRAME_MIN) near (cx,cy) by block matching
 * two masks. Returns {dx,dy,score} or null if there is too little rain to track.
 * Positive dx = rain moved east (right), positive dy = moved south (down).
 */
export function estimateShift(prev, curr, cx, cy, { win = 40, maxShift = 14, minRain = 25, size = SIZE } = {}) {
  const x0 = Math.max(0, Math.round(cx) - win), x1 = Math.min(size - 1, Math.round(cx) + win);
  const y0 = Math.max(0, Math.round(cy) - win), y1 = Math.min(size - 1, Math.round(cy) + win);
  let rainPrev = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) rainPrev += prev[y * size + x];
  if (rainPrev < minRain) return null;
  let best = null;
  for (let dy = -maxShift; dy <= maxShift; dy++) {
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      let inter = 0, union = 0;
      for (let y = y0; y <= y1; y++) {
        const ty = y + dy;
        if (ty < 0 || ty >= size) continue;
        for (let x = x0; x <= x1; x++) {
          const tx = x + dx;
          if (tx < 0 || tx >= size) continue;
          const a = prev[y * size + x], b = curr[ty * size + tx];
          if (a & b) inter++;
          if (a | b) union++;
        }
      }
      if (!union) continue;
      const score = inter / union;
      // tie-break toward the smaller shift so noise does not invent motion
      if (!best || score > best.score + 1e-9 || (Math.abs(score - best.score) <= 1e-9 && dx * dx + dy * dy < best.dx ** 2 + best.dy ** 2)) {
        best = { dx, dy, score };
      }
    }
  }
  return best && best.score >= 0.1 ? best : null;
}

/**
 * frames: [oldest, ..., newest] rain masks, FRAME_MIN apart.
 * Returns {state:'now'|'soon'|'dry'|'unknown', etaMin?, speedKmh?, fromDeg?, nowCount}
 */
export function assess(frames, lat, lng, bbox, opts = {}) {
  const px = pixelSizeM(bbox);
  const { x: cx, y: cy } = toPixel(lat, lng, bbox);
  const radius = opts.radiusM ?? RADIUS_M, minPix = opts.minPixels ?? MIN_PIXELS;
  const curr = frames[frames.length - 1];
  const nowCount = countRain(curr, cx, cy, radius, px);
  if (nowCount >= minPix) return { state: 'now', nowCount };

  // motion from consecutive pairs, averaged where both pairs are trackable
  const shifts = [];
  for (let i = 1; i < frames.length; i++) {
    const s = estimateShift(frames[i - 1], frames[i], cx, cy);
    if (s) shifts.push(s);
  }
  if (!shifts.length) return { state: 'dry', nowCount };
  const dx = shifts.reduce((a, s) => a + s.dx, 0) / shifts.length;
  const dy = shifts.reduce((a, s) => a + s.dy, 0) / shifts.length;
  const vx = (dx * px.mx) / FRAME_MIN, vy = (dy * px.my) / FRAME_MIN; // m per minute (east, south)
  const speedKmh = (Math.hypot(vx, vy) * 60) / 1000;
  // direction rain is coming FROM (compass, 0 = north)
  const toDeg = (Math.atan2(vx, -vy) * 180) / Math.PI;
  const fromDeg = (toDeg + 180 + 360) % 360;

  for (let t = 1; t <= (opts.horizonMin ?? HORIZON_MIN); t++) {
    // rain at (stop - v*t) in the newest frame will be at the stop in t minutes
    const sx = cx - (dx / FRAME_MIN) * t, sy = cy - (dy / FRAME_MIN) * t;
    if (countRain(curr, sx, sy, radius, px) >= minPix) return { state: 'soon', etaMin: t, speedKmh, fromDeg, nowCount };
  }
  return { state: 'dry', speedKmh, fromDeg, nowCount };
}

/** Format a Date as SGT 'YYYY-MM-DDTHH:mm:ss' for the radar `date` query. */
export function sgtString(ms) {
  const d = new Date(ms + 8 * 3600e3);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

export const compass = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

export const isRainText = (t) => /rain|shower|thunder/i.test(t || '');
