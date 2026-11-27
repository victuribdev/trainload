// Raw sensor samples arrive at an irregular rate. Everything downstream works
// on segments with a fixed rate; a gap longer than maxGap starts a new segment
// instead of being interpolated across.

export interface Samples {
  readonly t: readonly number[]; // seconds
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly z: readonly number[];
}

export interface Vec3 {
  readonly x: number[];
  readonly y: number[];
  readonly z: number[];
}

export interface Segment extends Vec3 {
  readonly start: number; // seconds
  readonly rate: number; // Hz
}

export const DEFAULT_RATE = 50;
export const DEFAULT_MAX_GAP = 0.5;

/** Uniform grids covering the stretches of `s` without gaps. */
export function resample(
  s: Samples,
  rate = DEFAULT_RATE,
  maxGap = DEFAULT_MAX_GAP,
): Segment[] {
  const segments: Segment[] = [];
  let first = 0;
  for (let i = 1; i <= s.t.length; i++) {
    const t = s.t[i];
    const prev = s.t[i - 1] as number;
    if (t !== undefined && t - prev <= maxGap) continue;
    const from = s.t[first] as number;
    const n = Math.floor((prev - from) * rate) + 1;
    if (n >= 2) {
      const times = Array.from({ length: n }, (_, k) => from + k / rate);
      segments.push({ start: from, rate, ...interpolateAt(s, times, maxGap) });
    }
    first = i;
  }
  return segments;
}

/** Linear interpolation of `s` at `times` (sorted). NaN outside or across gaps. */
export function interpolateAt(
  s: Samples,
  times: readonly number[],
  maxGap = DEFAULT_MAX_GAP,
): Vec3 {
  const out: Vec3 = { x: [], y: [], z: [] };
  let j = 0;
  for (const time of times) {
    while (j + 1 < s.t.length && (s.t[j + 1] as number) < time) j++;
    const t0 = s.t[j] as number;
    const t1 = s.t[j + 1];
    let w = Number.NaN;
    if (time === t0) w = 0;
    else if (t1 !== undefined && time >= t0 && time <= t1 && t1 - t0 <= maxGap)
      w = (time - t0) / (t1 - t0);
    for (const axis of ["x", "y", "z"] as const) {
      const a = s[axis][j] as number;
      const b = s[axis][j + 1] ?? a;
      out[axis].push(Number.isNaN(w) ? Number.NaN : a + (b - a) * w);
    }
  }
  return out;
}

export function magnitude(v: Vec3): number[] {
  return v.x.map((x, i) => Math.hypot(x, v.y[i] as number, v.z[i] as number));
}

/** Centered moving average over `width` samples, shrinking at the edges. */
export function movingAverage(v: readonly number[], width: number): number[] {
  const half = Math.max(0, Math.floor(width / 2));
  const prefix = [0];
  for (const x of v) prefix.push((prefix.at(-1) as number) + x);
  return v.map((_, i) => {
    const a = Math.max(0, i - half);
    const b = Math.min(v.length, i + half + 1);
    return ((prefix[b] as number) - (prefix[a] as number)) / (b - a);
  });
}

export function percentile(v: readonly number[], p: number): number {
  if (v.length === 0) return Number.NaN;
  const sorted = [...v].sort((a, b) => a - b);
  return sorted[
    Math.min(sorted.length - 1, Math.floor(p * sorted.length))
  ] as number;
}

/**
 * Local maxima at or above `minHeight`, at least `minDistance` samples apart.
 * When two compete, the higher one wins.
 */
export function findPeaks(
  v: readonly number[],
  minHeight: number,
  minDistance: number,
): number[] {
  const candidates: number[] = [];
  for (let i = 1; i < v.length - 1; i++) {
    const x = v[i] as number;
    if (x >= minHeight && x >= (v[i - 1] as number) && x > (v[i + 1] as number))
      candidates.push(i);
  }
  candidates.sort((a, b) => (v[b] as number) - (v[a] as number));
  const taken = new Uint8Array(v.length);
  const peaks: number[] = [];
  for (const i of candidates) {
    const a = Math.max(0, i - minDistance + 1);
    const b = Math.min(v.length, i + minDistance);
    if (taken.subarray(a, b).includes(1)) continue;
    taken[i] = 1;
    peaks.push(i);
  }
  return peaks.sort((a, b) => a - b);
}

/**
 * Dominant period in samples, from autocorrelation between minLag and maxLag.
 * Takes the shortest lag within 80% of the best, so a stride (two steps)
 * doesn't win over a single step. Null when nothing is periodic.
 */
export function dominantPeriod(
  v: readonly number[],
  minLag: number,
  maxLag: number,
): number | null {
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const d = v.map((x) => x - mean);
  const energy = d.reduce((a, x) => a + x * x, 0);
  if (energy === 0 || v.length < maxLag * 2) return null;
  const r: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = lag; i < d.length; i++)
      sum += (d[i] as number) * (d[i - lag] as number);
    r.push(sum / energy);
  }
  const best = Math.max(...r);
  if (best < 0.3) return null;
  for (let k = 1; k < r.length - 1; k++) {
    const x = r[k] as number;
    if (
      x >= 0.8 * best &&
      x >= (r[k - 1] as number) &&
      x >= (r[k + 1] as number)
    )
      return k + minLag;
  }
  return r.indexOf(best) + minLag;
}

/**
 * Magnitude of acceleration minus its 1 s average, per axis: gravity removed.
 * `smooth` (samples) averages each axis first, so noise cancels instead of
 * adding up in the magnitude.
 */
export function dynamicMagnitude(seg: Segment, smooth = 1): number[] {
  const fast = (v: number[]) => {
    const slow = movingAverage(v, seg.rate);
    return movingAverage(
      v.map((x, i) => x - (slow[i] as number)),
      smooth,
    );
  };
  return magnitude({ x: fast(seg.x), y: fast(seg.y), z: fast(seg.z) });
}
