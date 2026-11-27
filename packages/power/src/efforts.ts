import type { Stream } from "@trainload/core";

/** out[i] = kJ done in seconds 0..i-1. */
export function cumulativeWorkKJ(power: Stream): number[] {
  const out: number[] = new Array(power.length + 1);
  out[0] = 0;
  for (let i = 0; i < power.length; i++) {
    out[i + 1] = (out[i] ?? 0) + (power[i] ?? 0) / 1000;
  }
  return out;
}

export interface Effort {
  readonly start: number;
  readonly end: number; // exclusive
  readonly seconds: number;
  readonly averageWatts: number;
  readonly workBeforeKJ: number; // durability: work done before the effort began
}

export interface EffortOptions {
  readonly thresholdWatts: number; // usually CP
  readonly minSeconds?: number; // default 60
  readonly maxDipSeconds?: number; // default 30
  readonly smoothingSeconds?: number; // default 30
}

/** Centered moving average that ignores missing seconds; missing stays missing. */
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

// Efforts are found on smoothed power (raw power is too jumpy), then the
// edges are moved back out on the raw data. Missing data always splits.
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
