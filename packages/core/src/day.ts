import type { Sport } from "./model.ts";

// One day from any source (phone, watch). Times are local ISO strings with
// the offset, e.g. "2026-11-28T05:33:03-03:00".

/** "core" is light sleep (Apple's name); "asleep" means the stage is unknown. */
export const SLEEP_STAGES = [
  "inBed",
  "asleep",
  "core",
  "deep",
  "rem",
  "awake",
] as const;
export type SleepStage = (typeof SLEEP_STAGES)[number];

/** A value from one source. Sources are never added together. */
export interface DayMetric {
  readonly value: number;
  readonly source: string;
  readonly bySource: Readonly<Record<string, number>>;
}

export interface DayHeartRate {
  readonly source: string;
  readonly samples: number;
  readonly min: number;
  readonly average: number;
  readonly max: number;
}

export interface SleepNight {
  readonly source: string;
  readonly start: string;
  readonly end: string;
  /** Time covered by any sleep record, including awake and in bed. */
  readonly inBedMinutes: number;
  /** 0 when the source only says "in bed". */
  readonly asleepMinutes: number;
  readonly stages: Readonly<Partial<Record<SleepStage, number>>>;
  /** Asleep minutes per source (in-bed minutes if a source has no asleep data). */
  readonly bySource: Readonly<Record<string, number>>;
}

export interface WorkoutSummary {
  readonly type: string;
  readonly sport: Sport;
  readonly source: string;
  readonly start: string;
  readonly end: string;
  readonly durationSeconds: number;
  readonly distanceMeters?: number;
  readonly energyKcal?: number;
}

export interface DaySummary {
  /** Local date, "YYYY-MM-DD". */
  readonly date: string;
  readonly steps: DayMetric | null;
  readonly distanceMeters: DayMetric | null;
  readonly activeEnergyKcal: DayMetric | null;
  readonly heartRate: DayHeartRate | null;
  /** The night that ended this day (sleep is filed under the wake-up day). */
  readonly sleep: SleepNight | null;
  readonly workouts: readonly WorkoutSummary[];
}

/**
 * Joins summaries of the same day from different sources (phone export,
 * watch). Same rule everywhere: sources are never added, the largest wins
 * and every source stays in `bySource`.
 */
export function mergeDays(days: readonly DaySummary[]): DaySummary {
  const first = days[0];
  if (!first) throw new Error("mergeDays needs at least one day.");
  if (days.some((d) => d.date !== first.date)) {
    throw new Error("mergeDays only joins summaries of the same date.");
  }
  const workouts = days
    .flatMap((d) => d.workouts)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return {
    date: first.date,
    steps: mergeMetric(days.map((d) => d.steps)),
    distanceMeters: mergeMetric(days.map((d) => d.distanceMeters)),
    activeEnergyKcal: mergeMetric(days.map((d) => d.activeEnergyKcal)),
    heartRate:
      largest(
        days.map((d) => d.heartRate),
        (h) => h.samples,
      ) ?? null,
    sleep: mergeSleep(days.map((d) => d.sleep)),
    workouts,
  };
}

function mergeMetric(list: readonly (DayMetric | null)[]): DayMetric | null {
  const bySource: Record<string, number> = {};
  for (const m of list) {
    for (const [s, v] of Object.entries(m?.bySource ?? {})) {
      bySource[s] = Math.max(bySource[s] ?? 0, v);
    }
  }
  const sorted = Object.entries(bySource).sort(([a], [b]) => (a < b ? -1 : 1));
  const top = largest(sorted, ([, v]) => v);
  return top ? { value: top[1], source: top[0], bySource } : null;
}

function mergeSleep(list: readonly (SleepNight | null)[]): SleepNight | null {
  // a source with real sleep beats one that only says "in bed"
  const top = largest(list, (n) =>
    n.asleepMinutes > 0 ? 1e6 + n.asleepMinutes : n.inBedMinutes,
  );
  if (!top) return null;
  const bySource: Record<string, number> = {};
  for (const n of list) Object.assign(bySource, n?.bySource);
  return { ...top, bySource };
}

/** Largest score; on a tie the first one stays. */
function largest<T>(
  list: readonly (T | null)[],
  score: (x: T) => number,
): T | undefined {
  let top: T | undefined;
  for (const x of list) {
    if (x === null) continue;
    if (top === undefined || score(x) > score(top)) top = x;
  }
  return top;
}
