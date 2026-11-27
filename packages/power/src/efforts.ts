import type { Stream } from "@trainload/core";

/** Kilojoules done before each second: workBefore[i] = work in seconds 0..i-1. */
export function cumulativeWorkKJ(power: Stream): number[] {
  const out: number[] = new Array(power.length + 1);
  out[0] = 0;
  for (let i = 0; i < power.length; i++) {
    out[i + 1] = (out[i] ?? 0) + (power[i] ?? 0) / 1000;
  }
  return out;
}

export interface Effort {
  /** First second of the effort. */
  readonly start: number;
  /** Second after the last one (exclusive). */
  readonly end: number;
  readonly seconds: number;
  readonly averageWatts: number;
  /**
   * Work already done when the effort began, in kJ. The durability question:
   * "what can this rider still produce after 2,000 kJ?"
   */
  readonly workBeforeKJ: number;
}

export interface EffortOptions {
  /** Watts at or above which a second counts as "hard". Usually CP. */
  readonly thresholdWatts: number;
  /** Shortest effort reported. Default 60 s. */
  readonly minSeconds?: number;
  /** Dips below the threshold up to this long don't break an effort. Default 30 s. */
  readonly maxDipSeconds?: number;
  /**
   * Centered moving average applied before thresholding, in seconds. Default 30.
   * Real power jumps ±50–100 W second to second; without smoothing one effort
   * splits into many. Reported watts are always from the raw data.
   */
  readonly smoothingSeconds?: number;
}

/** Centered moving average that skips missing seconds; a missing second stays missing. */
export function smooth(power: Stream, seconds: number): (number | null)[] {
  const half = Math.floor(seconds / 2);
  const sum = new Float64Array(power.length + 1);
  const count = new Uint32Array(power.length + 1);
  for (let i = 0; i < power.length; i++) {
    const p = power[i];
    const known = p !== null && p !== undefined;
    sum[i + 1] = (sum[i] ?? 0) + (known ? p : 0);
    count[i + 1] = (count[i] ?? 0) + (known ? 1 : 0);
  }
  return power.map((p, i) => {
    if (p === null || p === undefined) return null;
    const from = Math.max(0, i - half);
    const to = Math.min(power.length, i + half + 1);
    const n = (count[to] ?? 0) - (count[from] ?? 0);
    return ((sum[to] ?? 0) - (sum[from] ?? 0)) / n;
  });
}

/**
 * Find sustained efforts at or above a threshold. Short dips (a gear change,
 * a corner) don't split an effort; a gap with no data always does.
 *
 * Trade-off: smoothing makes efforts survive noisy data, but blurs the edges.
 * So edges are found on the smoothed signal, then refined on the raw data
 * (up to half a window). On very noisy data an edge can still be a few s off.
 */
export function detectEfforts(power: Stream, options: EffortOptions): Effort[] {
  const minSeconds = options.minSeconds ?? 60;
  const maxDip = options.maxDipSeconds ?? 30;
  const smoothing = options.smoothingSeconds ?? 30;
  const signal = smoothing > 1 ? smooth(power, smoothing) : power;
  const work = cumulativeWorkKJ(power);
  const efforts: Effort[] = [];

  const reach = Math.floor(smoothing / 2);
  const isHard = (i: number) => {
    const p = power[i];
    return p !== null && p !== undefined && p >= options.thresholdWatts;
  };

  let start = -1;
  let lastHard = -1;
  let previousEnd = 0;
  const close = () => {
    if (start < 0) return;
    // Smoothing blurs the edges; walk them back out on the raw data,
    // at most half a smoothing window, never into the previous effort.
    let end = lastHard + 1;
    const floor = Math.max(previousEnd, start - reach);
    while (start > floor && isHard(start - 1)) start--;
    const ceiling = Math.min(power.length, end + reach);
    while (end < ceiling && isHard(end)) end++;
    previousEnd = end;
    const seconds = end - start;
    if (seconds >= minSeconds) {
      const kj = (work[end] ?? 0) - (work[start] ?? 0);
      efforts.push({
        start,
        end,
        seconds,
        averageWatts: (kj * 1000) / seconds,
        workBeforeKJ: work[start] ?? 0,
      });
    }
    start = -1;
  };

  for (let i = 0; i < signal.length; i++) {
    const p = signal[i];
    if (p === null || p === undefined) {
      close();
      continue;
    }
    if (p >= options.thresholdWatts) {
      if (start < 0) start = i;
      lastHard = i;
    } else if (start >= 0 && i - lastHard > maxDip) {
      close();
    }
  }
  close();
  return efforts;
}
