import type { Stream } from "@trainload/core";

export interface HeartRateProfile {
  readonly restHr: number;
  readonly maxHr: number;
  /** Selects the Banister TRIMP weighting constants. */
  readonly sex: "male" | "female";
}

// Upper bounds as a fraction of max HR. Zone 5 is everything above 0.9.
const ZONE_LIMITS = [0.6, 0.7, 0.8, 0.9] as const;

/** Seconds spent in zones 1–5 (by % of max HR). Index 0 = zone 1. */
export function timeInZones(hr: Stream, maxHr: number): number[] {
  const zones = [0, 0, 0, 0, 0];
  for (const bpm of hr) {
    if (bpm === null || bpm === undefined) continue;
    const fraction = bpm / maxHr;
    let zone = ZONE_LIMITS.findIndex((limit) => fraction < limit);
    if (zone === -1) zone = 4;
    zones[zone] = (zones[zone] ?? 0) + 1;
  }
  return zones;
}

/**
 * Banister TRIMP: minutes × HRr × a·e^(b·HRr), with HRr = heart rate reserve
 * fraction. The exponential weights hard minutes much more than easy ones.
 */
export function trimp(hr: Stream, profile: HeartRateProfile): number {
  const [a, b] = profile.sex === "female" ? [0.86, 1.67] : [0.64, 1.92];
  const reserve = profile.maxHr - profile.restHr;
  let total = 0;
  for (const bpm of hr) {
    if (bpm === null || bpm === undefined) continue;
    const hrr = Math.min(1, Math.max(0, (bpm - profile.restHr) / reserve));
    total += (hrr * a * Math.exp(b * hrr)) / 60;
  }
  return total;
}

/**
 * Aerobic decoupling (Pw:HR): how much the power-to-heart-rate ratio drops
 * from the first half to the second half of a steady effort, in %.
 * Under ~5% usually means the aerobic base held up for that duration.
 */
export function decoupling(power: Stream, hr: Stream): number | null {
  const n = Math.min(power.length, hr.length);
  const half = Math.floor(n / 2);
  const ratio = (from: number, to: number) => {
    let watts = 0;
    let beats = 0;
    for (let i = from; i < to; i++) {
      const p = power[i];
      const h = hr[i];
      if (p === null || p === undefined || h === null || h === undefined) {
        continue;
      }
      watts += p;
      beats += h;
    }
    return beats === 0 ? null : watts / beats;
  };
  const first = ratio(0, half);
  const second = ratio(half, n);
  if (first === null || second === null || first === 0) return null;
  return ((first - second) / first) * 100;
}
