import type { StoredDay } from "../store/days.ts";

/** Default goals until there is a settings screen. */
export const GOALS = { sleepMinutes: 8 * 60, steps: 8000 } as const;

/**
 * Bands for "hours vs. needed": under 70% poor, 70–84% sufficient, 85% and
 * up optimal. Our rule, on the default 8 h goal. Nothing else is banded.
 */
export type Band = "poor" | "sufficient" | "optimal";

export function band(percent: number): Band {
  if (percent < 70) return "poor";
  if (percent < 85) return "sufficient";
  return "optimal";
}

export interface DialView {
  /** The big number, "–" without data. */
  readonly value: string;
  /** Small unit after the number: "%", "bpm" or "". */
  readonly unit: string;
  /** Where the ring starts and ends, 0–1. */
  readonly from: number;
  readonly to: number;
}

/** Today against the average of earlier stored days. */
export interface Delta {
  readonly up: boolean;
  /** "1,234" or "0h45", no sign. */
  readonly text: string;
  readonly days: number;
}

export interface Row {
  readonly label: string;
  readonly value: string;
  readonly band?: Band;
  readonly delta?: Delta;
}

export interface WorkoutView {
  /** Start time as stored, to find the workout again. */
  readonly key: string;
  readonly title: string;
  readonly time: string;
  readonly start: string;
  readonly end: string;
  readonly duration: string;
  readonly kcal: string | null;
  readonly distance: string | null;
  /** From the watch's per-minute heart rate; null if it sent none. */
  readonly heartRate: {
    readonly average: number;
    readonly min: number;
    readonly max: number;
    readonly perMinute: readonly number[];
  } | null;
  readonly steps: string | null;
}

export interface SleepView {
  readonly time: string;
  readonly asleep: string;
  /** Minutes per stage, in the order drawn. */
  readonly stages: readonly { label: string; minutes: number }[];
}

export interface TodayView {
  readonly sleep: DialView;
  readonly steps: DialView;
  readonly heart: DialView;
  /** Plain facts about the day, no verdicts. */
  readonly insight: readonly string[];
  readonly heartRange: string | null;
  /** Last SpO2 of the day, e.g. "97%". */
  readonly spo2: string | null;
  readonly distance: string | null;
  readonly sleepRows: readonly Row[];
  readonly activityRows: readonly Row[];
  readonly workouts: readonly WorkoutView[];
  readonly sleepNight: SleepView | null;
  readonly stepsByHour: readonly number[] | null;
  readonly heartByHalfHour: readonly (number | null)[] | null;
}

const NONE = "–";

/**
 * What the screens show for `day`. `earlier` are other stored days; the ones
 * before `day` give the "vs. earlier days" arrows. Every number comes from
 * the watch; there is no recovery or strain score.
 */
export function todayView(
  day: StoredDay | null,
  earlier: readonly StoredDay[] = [],
): TodayView {
  const asleep = day?.sleep?.asleepMinutes ?? null;
  const steps = day?.steps?.value ?? null;
  const hr = day?.heartRate ?? null;
  const night = day?.sleep ?? null;
  const prior = day ? earlier.filter((d) => d.date < day.date) : [];

  const sleepPct =
    asleep === null ? null : Math.round((asleep / GOALS.sleepMinutes) * 100);
  const stepsPct =
    steps === null ? null : Math.round((steps / GOALS.steps) * 100);

  const sleepRows: Row[] = [];
  if (night && sleepPct !== null && asleep !== null) {
    sleepRows.push(
      {
        label: "Hours vs. needed",
        value: `${sleepPct}%`,
        band: band(sleepPct),
      },
      withDelta(
        { label: "Time asleep", value: duration(asleep) },
        asleep,
        prior.map((d) => d.sleep?.asleepMinutes),
        (n) => duration(Math.round(n)),
      ),
      { label: "Time in bed", value: duration(night.inBedMinutes) },
      { label: "Deep sleep", value: duration(night.stages.deep ?? 0) },
      { label: "Awake", value: duration(night.stages.awake ?? 0) },
    );
  }

  const activityRows: Row[] = [];
  if (steps !== null) {
    activityRows.push(
      withDelta(
        { label: "Steps", value: thousands(steps) },
        steps,
        prior.map((d) => d.steps?.value),
        (n) => thousands(n),
      ),
    );
  }
  if (hr) {
    activityRows.push(
      withDelta(
        { label: "Average heart rate", value: `${Math.round(hr.average)} bpm` },
        hr.average,
        prior.map((d) => d.heartRate?.average),
        (n) => `${Math.round(n)} bpm`,
      ),
      { label: "Lowest / highest", value: `${hr.min} / ${hr.max} bpm` },
    );
  }
  const meters = day?.distanceMeters?.value;
  if (meters != null) {
    activityRows.push({ label: "Distance", value: km(meters) });
  }
  const kcal = day?.activeEnergyKcal?.value;
  if (kcal != null) {
    activityRows.push({
      label: "Active energy",
      value: `${thousands(kcal)} kcal`,
    });
  }

  return {
    sleep: {
      value: sleepPct === null ? NONE : String(sleepPct),
      unit: sleepPct === null ? "" : "%",
      from: 0,
      to: sleepPct === null ? 0 : clamp(sleepPct / 100),
    },
    steps: {
      value: stepsPct === null ? NONE : String(stepsPct),
      unit: stepsPct === null ? "" : "%",
      from: 0,
      to: stepsPct === null ? 0 : clamp(stepsPct / 100),
    },
    heart: {
      value: hr ? String(Math.round(hr.average)) : NONE,
      unit: hr ? "bpm" : "",
      from: hr ? bpm(hr.min) : 0,
      to: hr ? bpm(hr.max) : 0,
    },
    insight: insight(asleep, steps),
    heartRange: hr ? `${hr.min}–${hr.max}` : null,
    sleepRows,
    activityRows,
    spo2: lastOf(day?.detail?.spo2),
    distance: meters == null ? null : km(meters),
    workouts: (day?.workouts ?? []).map((w) => {
      const extra = day?.detail?.workouts?.[w.start];
      const perMinute = (extra?.heartRatePerMinute ?? []).filter((v) => v > 0);
      return {
        key: w.start,
        title: w.sport === "walking" ? "Walk" : "Workout",
        time: `${clock(w.start)}–${clock(w.end)}`,
        start: clock(w.start),
        end: clock(w.end),
        duration: duration(Math.round(w.durationSeconds / 60)),
        kcal: w.energyKcal == null ? null : `${Math.round(w.energyKcal)} kcal`,
        distance: w.distanceMeters ? km(w.distanceMeters) : null,
        heartRate:
          perMinute.length > 0
            ? {
                average:
                  extra?.averageHeartRate ??
                  Math.round(
                    perMinute.reduce((a, b) => a + b, 0) / perMinute.length,
                  ),
                min: Math.min(...perMinute),
                max: Math.max(...perMinute),
                perMinute,
              }
            : null,
        steps: extra?.steps ? thousands(extra.steps) : null,
      };
    }),
    sleepNight: night
      ? {
          time: `${clock(night.start)}–${clock(night.end)}`,
          asleep: duration(night.asleepMinutes),
          stages: [
            { label: "Deep", minutes: night.stages.deep ?? 0 },
            { label: "Light", minutes: night.stages.core ?? 0 },
            { label: "Awake", minutes: night.stages.awake ?? 0 },
          ],
        }
      : null,
    stepsByHour: day?.detail?.stepsByHour ?? null,
    heartByHalfHour: day?.detail?.heartRate ?? null,
  };
}

function insight(asleep: number | null, steps: number | null): string[] {
  if (asleep === null && steps === null) {
    return ["Nothing synced for this day yet. Sync with the watch nearby."];
  }
  const out: string[] = [];
  if (asleep !== null) {
    const gap = GOALS.sleepMinutes - asleep;
    out.push(
      gap > 0
        ? `You slept ${duration(asleep)}, ${duration(gap)} short of 8 hours.`
        : `You slept ${duration(asleep)}, past the 8 hour goal.`,
    );
  }
  if (steps !== null) {
    const left = GOALS.steps - steps;
    out.push(
      left > 0
        ? `${thousands(steps)} steps so far, ${thousands(left)} to go.`
        : `${thousands(steps)} steps, past the ${thousands(GOALS.steps)} goal.`,
    );
  }
  return out;
}

function withDelta(
  row: Row,
  today: number,
  before: readonly (number | null | undefined)[],
  format: (n: number) => string,
): Row {
  const xs = before.filter((x): x is number => x != null);
  if (xs.length === 0) return row;
  const avg = xs.reduce((s, x) => s + x, 0) / xs.length;
  return {
    ...row,
    delta: {
      up: today >= avg,
      text: format(Math.abs(today - avg)),
      days: xs.length,
    },
  };
}

function lastOf(xs: readonly (number | null)[] | undefined): string | null {
  const v = [...(xs ?? [])].reverse().find((x) => x != null);
  return v == null ? null : `${v}%`;
}

export function km(meters: number): string {
  return `${(meters / 1000).toFixed(2)} km`;
}

export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : `${h}h${String(m).padStart(2, "0")}`;
}

export function thousands(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** "2026-01-11T18:00:00-03:00" → "18:00", the watch's local time. */
function clock(iso: string): string {
  return iso.slice(11, 16);
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const bpm = (v: number) => clamp((v - 40) / 160);
