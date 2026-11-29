import type { DaySummary, SleepNight, WorkoutSummary } from "@trainload/core";
import {
  distanceMeters,
  type HourSteps,
  type WatchSleep,
  type WatchWorkout,
} from "./decode.ts";

/** What was read from the watch for one day. Leave out what wasn't read. */
export interface WatchReading {
  /** Local date the reading is for, "YYYY-MM-DD". 0x4a and 0x5f carry no date. */
  readonly date: string;
  readonly stepsByHour?: readonly HourSteps[];
  readonly heartRate?: readonly (number | null)[];
  readonly sleep?: WatchSleep | null;
  readonly workout?: WatchWorkout | null;
  /** The day's distance in metres, from 0x69. */
  readonly distanceMeters?: number;
}

/**
 * Sport codes seen on the watch. 5 was a walk started as "walking" on the
 * watch (29/11, confirmar the menu name); the others are unknown.
 */
const SPORT_CODES: Readonly<Record<number, WorkoutSummary["sport"]>> = {
  5: "walking",
};

export interface WatchDayOptions {
  /** The phone's UTC offset when the data was read, e.g. -180 for Brazil. */
  readonly utcOffsetMinutes: number;
  /** Name used as the source, like `sourceName` in Apple Health. */
  readonly source?: string;
}

/**
 * One day in the shared model. Distance is null unless the reading has
 * it (0x69). The workout is kept only if it started on this day.
 */
export function watchDay(
  r: WatchReading,
  { utcOffsetMinutes, source = "K22" }: WatchDayOptions,
): DaySummary {
  const offset = isoOffset(utcOffsetMinutes);
  const one = (value: number) => ({
    value,
    source,
    bySource: { [source]: value },
  });

  const hours = r.stepsByHour ?? [];
  const steps = hours.reduce((s, h) => s + h.steps, 0);
  const kcal = Math.round(hours.reduce((s, h) => s + h.kcal, 0) * 10) / 10;

  const hr = (r.heartRate ?? []).filter((v): v is number => v !== null);
  const heartRate =
    hr.length === 0
      ? null
      : {
          source,
          samples: hr.length,
          min: Math.min(...hr),
          average:
            Math.round((hr.reduce((s, v) => s + v, 0) / hr.length) * 10) / 10,
          max: Math.max(...hr),
        };

  const w = r.workout;
  const workouts: WorkoutSummary[] =
    w?.start?.startsWith(r.date) && w.end
      ? [
          {
            type: `watch sport ${w.sportCode}`,
            sport: SPORT_CODES[w.sportCode] ?? "other",
            source,
            start: w.start + offset,
            end: w.end + offset,
            durationSeconds: w.durationSeconds,
            distanceMeters: distanceMeters(w.distanceRaw),
            energyKcal: w.kcal,
          },
        ]
      : [];

  return {
    date: r.date,
    steps: r.stepsByHour ? one(steps) : null,
    distanceMeters:
      r.distanceMeters === undefined ? null : one(r.distanceMeters),
    activeEnergyKcal: r.stepsByHour ? one(kcal) : null,
    heartRate,
    sleep: r.sleep ? night(r.sleep, source, offset) : null,
    workouts,
  };
}

function night(
  s: WatchSleep,
  source: string,
  offset: string,
): SleepNight | null {
  if (!s.start || !s.end) return null;
  const asleep = s.lightMinutes + s.deepMinutes;
  return {
    source,
    start: s.start + offset,
    end: s.end + offset,
    inBedMinutes: asleep + s.awakeMinutes,
    asleepMinutes: asleep,
    stages: {
      core: s.lightMinutes,
      deep: s.deepMinutes,
      awake: s.awakeMinutes,
    },
    bySource: { [source]: asleep },
  };
}

function isoOffset(minutes: number): string {
  if (!Number.isInteger(minutes) || Math.abs(minutes) > 14 * 60) {
    throw new Error(`utcOffsetMinutes out of range: ${minutes}.`);
  }
  const sign = minutes < 0 ? "-" : "+";
  const m = Math.abs(minutes);
  const hh = String(Math.floor(m / 60)).padStart(2, "0");
  const mm = String(m % 60).padStart(2, "0");
  return `${sign}${hh}:${mm}`;
}
