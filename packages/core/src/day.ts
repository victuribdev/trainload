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
