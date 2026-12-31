// Image and settings comparison for look-check.
import { readPng, writePng } from "./png.mjs";

function srgbToLinear(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function toLab(r, g, b) {
  const R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Brightness, saturation and contrast of one image (values 0..1). */
export function imageStats(img) {
  const n = img.width * img.height;
  let lumSum = 0, lumSq = 0, satSum = 0;
  for (let i = 0; i < n; i++) {
    const r = img.data[i * 4], g = img.data[i * 4 + 1], b = img.data[i * 4 + 2];
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    lumSum += lum;
    lumSq += lum * lum;
    satSum += max === 0 ? 0 : (max - min) / max;
  }
  const mean = lumSum / n;
  return {
    brightness: round(mean),
    saturation: round(satSum / n),
    contrast: round(Math.sqrt(Math.max(0, lumSq / n - mean * mean))),
  };
}

/** Per-pixel CIE76 Delta E between two same-size images, plus a heatmap. */
export function compareImages(pathA, pathB, heatmapPath) {
  const a = readPng(pathA);
  const b = readPng(pathB);
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`image sizes differ (${a.width}x${a.height} vs ${b.width}x${b.height}). Capture both at the same resolution: launch the build with --width/--height matching the Game view.`);
  }
  const n = a.width * a.height;
  let sum = 0, over2 = 0, over5 = 0, max = 0;
  const heat = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const la = toLab(a.data[i * 4], a.data[i * 4 + 1], a.data[i * 4 + 2]);
    const lb = toLab(b.data[i * 4], b.data[i * 4 + 1], b.data[i * 4 + 2]);
    const d = Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
    sum += d;
    if (d > 2) over2++;
    if (d > 5) over5++;
    if (d > max) max = d;
    const v = Math.min(255, Math.round(d * 12)); // Delta E 21+ shows as full red
    heat[i * 4] = v;
    heat[i * 4 + 1] = Math.max(0, 60 - v);
    heat[i * 4 + 2] = Math.max(0, 60 - v);
    heat[i * 4 + 3] = 255;
  }
  if (heatmapPath) writePng(heatmapPath, a.width, a.height, heat);
  return {
    a: imageStats(a),
    b: imageStats(b),
    meanDeltaE: round(sum / n),
    maxDeltaE: round(max),
    pctPixelsDeltaEOver2: round((100 * over2) / n),
    pctPixelsDeltaEOver5: round((100 * over5) / n),
    heatmap: heatmapPath ?? null,
  };
}

/** Flattens two fingerprint objects and lists every key whose value differs. */
export function diffFingerprints(fa, fb) {
  const flat = (obj, prefix = "", out = {}) => {
    for (const [k, v] of Object.entries(obj ?? {})) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === "object" && !Array.isArray(v)) flat(v, key, out);
      else out[key] = JSON.stringify(v);
    }
    return out;
  };
  const ignore = new Set(["ok", "kind", "screen.mode"]);
  const A = flat(fa), B = flat(fb);
  const keys = [...new Set([...Object.keys(A), ...Object.keys(B)])].filter((k) => !ignore.has(k)).sort();
  return keys.filter((k) => A[k] !== B[k]).map((k) => ({ setting: k, a: A[k] === undefined ? null : JSON.parse(A[k]), b: B[k] === undefined ? null : JSON.parse(B[k]) }));
}

function round(v) {
  return Math.round(v * 10000) / 10000;
}
