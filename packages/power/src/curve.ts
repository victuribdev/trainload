import type { Stream } from "@trainload/core";

/** Durations (seconds) of the default power duration curve. */
export const DEFAULT_DURATIONS = [
  5, 10, 30, 60, 120, 180, 300, 480, 600, 720, 900, 1200, 1800, 3600,
] as const;

export interface CurvePoint {
  readonly seconds: number;
  /** Best average power over any window of `seconds`. */
  readonly watts: number;
  /** Second where that best window starts. */
  readonly start: number;
}

/**
 * Best average power over any window of `seconds`, in O(n).
 *
 * Prefix sums make every window average O(1): sum(i..j) = prefix[j] - prefix[i].
 * A window that contains a `null` (a gap the cleaning step could not fill)
 * is skipped: we can't claim an average over seconds we didn't measure.
 */
export function bestAverage(power: Stream, seconds: number): CurvePoint | null {
  if (seconds <= 0 || seconds > power.length) return null;

  const sum = new Float64Array(power.length + 1);
  const gaps = new Uint32Array(power.length + 1);
  for (let i = 0; i < power.length; i++) {
    const p = power[i];
    const missing = p === null || p === undefined;
    sum[i + 1] = (sum[i] ?? 0) + (missing ? 0 : p);
    gaps[i + 1] = (gaps[i] ?? 0) + (missing ? 1 : 0);
  }

  let best: CurvePoint | null = null;
  for (let start = 0; start + seconds <= power.length; start++) {
    const end = start + seconds;
    if ((gaps[end] ?? 0) - (gaps[start] ?? 0) > 0) continue;
    const watts = ((sum[end] ?? 0) - (sum[start] ?? 0)) / seconds;
    if (best === null || watts > best.watts) best = { seconds, watts, start };
  }
  return best;
}

/** Power duration curve: best average for each duration that fits the ride. */
export function powerCurve(
  power: Stream,
  durations: readonly number[] = DEFAULT_DURATIONS,
): CurvePoint[] {
  return durations
    .map((seconds) => bestAverage(power, seconds))
    .filter((point): point is CurvePoint => point !== null);
}
