import type { Activity } from "@trainload/core";
import { type HeartRateProfile, trimp } from "@trainload/hr";

// Volume and intensity are tracked separately on purpose: two weeks of long
// easy rides and two weeks of hard intervals can have the same single
// "load" number and very different effects.

export type LoadBasis = "power" | "heartRate";

export interface ActivityLoad {
  readonly basis: LoadBasis;
  /** power: kJ of work. heartRate: TRIMP. */
  readonly volume: number;
  /** power: kJ above CP. heartRate: TRIMP above the threshold HR. */
  readonly intensity: number;
}

export interface LoadProfile {
  readonly cp?: number;
  readonly heartRate?: HeartRateProfile & {
    /** Default 85% of max HR. */
    readonly thresholdHr?: number;
  };
}

/** Load of one activity, from power when there is power and a CP, else from heart rate. */
export function activityLoad(
  activity: Activity,
  profile: LoadProfile,
): ActivityLoad | null {
  const { power, heartRate } = activity.streams;

  if (power !== undefined && profile.cp !== undefined) {
    const cp = profile.cp;
    let work = 0;
    let above = 0;
    for (const p of power) {
      if (p === null || p === undefined) continue;
      work += p;
      if (p > cp) above += p - cp;
    }
    return { basis: "power", volume: work / 1000, intensity: above / 1000 };
  }

  if (heartRate !== undefined && profile.heartRate !== undefined) {
    const hrProfile = profile.heartRate;
    const threshold = hrProfile.thresholdHr ?? 0.85 * hrProfile.maxHr;
    const hard = heartRate.map((bpm) =>
      bpm !== null && bpm >= threshold ? bpm : null,
    );
    return {
      basis: "heartRate",
      volume: trimp(heartRate, hrProfile),
      intensity: trimp(hard, hrProfile),
    };
  }

  return null;
}

export interface DayLoad {
  readonly date: string; // YYYY-MM-DD
  readonly volume: number;
  readonly intensity: number;
}

/** Sum activities per day and fill days without training with zeros. */
export function dailyLoads(
  entries: readonly DayLoad[],
  until?: string,
): DayLoad[] {
  if (entries.length === 0) return [];
  const totals = new Map<string, { volume: number; intensity: number }>();
  for (const e of entries) {
    const t = totals.get(e.date) ?? { volume: 0, intensity: 0 };
    totals.set(e.date, {
      volume: t.volume + e.volume,
      intensity: t.intensity + e.intensity,
    });
  }
  const dates = [...totals.keys()].sort();
  const first = dates[0] as string;
  const last = until ?? (dates.at(-1) as string);

  const days: DayLoad[] = [];
  for (let d = first; d <= last; d = nextDay(d)) {
    const t = totals.get(d) ?? { volume: 0, intensity: 0 };
    days.push({ date: d, ...t });
  }
  return days;
}

/**
 * Exponentially weighted moving average with a time constant in days.
 * After `days` days of a constant input, it has covered ~63% of the change.
 */
export function ewma(values: readonly number[], days: number): number[] {
  const alpha = 1 - Math.exp(-1 / days);
  const out: number[] = [];
  let current = 0;
  for (const v of values) {
    current += alpha * (v - current);
    out.push(current);
  }
  return out;
}

export interface LoadPoint {
  readonly date: string;
  /** Volume, 14-day average: what you've been doing lately. */
  readonly volumeShort: number;
  /** Volume, 56-day average: the base you've built. */
  readonly volumeLong: number;
  /** Intensity, 14-day average: how sharp recent training has been. */
  readonly intensityShort: number;
}

export function loadSeries(days: readonly DayLoad[]): LoadPoint[] {
  const volume = days.map((d) => d.volume);
  const short = ewma(volume, 14);
  const long = ewma(volume, 56);
  const intensity = ewma(
    days.map((d) => d.intensity),
    14,
  );
  return days.map((d, i) => ({
    date: d.date,
    volumeShort: short[i] ?? 0,
    volumeLong: long[i] ?? 0,
    intensityShort: intensity[i] ?? 0,
  }));
}

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
