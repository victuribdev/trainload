import type { Activity, Sport } from "@trainload/core";
import { type Chunks, scanTags } from "./scan.ts";
import { type LocalTime, parseHealthDate } from "./time.ts";

export type Metric = "steps" | "distance" | "activeEnergy" | "heartRate";

/** Units after conversion: steps, m, kcal, bpm. */
export const METRIC_UNITS = {
  steps: "count",
  distance: "m",
  activeEnergy: "kcal",
  heartRate: "bpm",
} as const satisfies Record<Metric, string>;

const QUANTITY_TYPES: Record<string, Metric> = {
  HKQuantityTypeIdentifierStepCount: "steps",
  HKQuantityTypeIdentifierDistanceWalkingRunning: "distance",
  HKQuantityTypeIdentifierActiveEnergyBurned: "activeEnergy",
  HKQuantityTypeIdentifierHeartRate: "heartRate",
};

const SLEEP_TYPE = "HKCategoryTypeIdentifierSleepAnalysis";

export type SleepStage =
  | "inBed"
  | "asleep" // asleep, stage not given (older watches, most third-party apps)
  | "core"
  | "deep"
  | "rem"
  | "awake";

const SLEEP_STAGES: Record<string, SleepStage> = {
  HKCategoryValueSleepAnalysisInBed: "inBed",
  HKCategoryValueSleepAnalysisAsleep: "asleep",
  HKCategoryValueSleepAnalysisAsleepUnspecified: "asleep",
  HKCategoryValueSleepAnalysisAsleepCore: "core",
  HKCategoryValueSleepAnalysisAsleepDeep: "deep",
  HKCategoryValueSleepAnalysisAsleepREM: "rem",
  HKCategoryValueSleepAnalysisAwake: "awake",
};

interface Span {
  /** `sourceName` in the export: the app or device that wrote it. */
  readonly source: string;
  readonly start: LocalTime;
  readonly end: LocalTime;
}

export interface QuantityRecord extends Span {
  readonly kind: "quantity";
  readonly metric: Metric;
  readonly value: number;
}

export interface SleepRecord extends Span {
  readonly kind: "sleep";
  readonly stage: SleepStage;
}

export interface WorkoutRecord extends Span {
  readonly kind: "workout";
  /** Without the HKWorkoutActivityType prefix, e.g. "Running". */
  readonly type: string;
  readonly sport: Sport;
  readonly durationSeconds: number;
  readonly distanceMeters?: number;
  readonly energyKcal?: number;
}

export type HealthRecord = QuantityRecord | SleepRecord | WorkoutRecord;

const TAGS = new Set(["Record", "Workout"]);

/** Records we use, one at a time. Everything else in the export is skipped. */
export async function* readHealthRecords(
  chunks: Chunks,
): AsyncGenerator<HealthRecord> {
  for await (const tag of scanTags(chunks, TAGS)) {
    const r =
      tag.name === "Workout" ? toWorkout(tag.attrs) : toRecord(tag.attrs);
    if (r) yield r;
  }
}

type Attrs = Readonly<Record<string, string>>;

function span(a: Attrs): Span | undefined {
  const start = parseHealthDate(a.startDate ?? "");
  const end = parseHealthDate(a.endDate ?? "");
  if (!start || !end || end.ms < start.ms) return undefined;
  return { source: a.sourceName ?? "unknown", start, end };
}

function toRecord(a: Attrs): HealthRecord | undefined {
  const type = a.type ?? "";
  if (type === SLEEP_TYPE) {
    const stage = SLEEP_STAGES[a.value ?? ""];
    const s = span(a);
    return stage && s ? { kind: "sleep", stage, ...s } : undefined;
  }
  const metric = QUANTITY_TYPES[type];
  if (!metric) return undefined;
  const raw = Number(a.value);
  const value = convert(metric, raw, a.unit ?? "");
  const s = span(a);
  if (value === undefined || !Number.isFinite(raw) || !s) return undefined;
  return { kind: "quantity", metric, value, ...s };
}

const TO_METERS: Record<string, number> = {
  m: 1,
  km: 1000,
  cm: 0.01,
  mi: 1609.344,
  ft: 0.3048,
  yd: 0.9144,
};
const TO_KCAL: Record<string, number> = { kcal: 1, Cal: 1, kJ: 1 / 4.184 };

function convert(
  metric: Metric,
  value: number,
  unit: string,
): number | undefined {
  if (metric === "distance") {
    const k = TO_METERS[unit];
    return k === undefined ? undefined : value * k;
  }
  if (metric === "activeEnergy") {
    const k = TO_KCAL[unit];
    return k === undefined ? undefined : value * k;
  }
  if (metric === "heartRate") return unit === "count/min" ? value : undefined;
  return unit === "count" ? value : undefined;
}

const SPORTS: Record<string, Sport> = {
  Running: "running",
  Walking: "walking",
  Hiking: "walking",
  Cycling: "cycling",
  Tennis: "tennis",
};

const TO_SECONDS: Record<string, number> = { s: 1, min: 60, hr: 3600 };

function toWorkout(a: Attrs): WorkoutRecord | undefined {
  const s = span(a);
  if (!s) return undefined;
  const type = (a.workoutActivityType ?? "").replace(
    /^HKWorkoutActivityType/,
    "",
  );
  const duration =
    Number(a.duration) * (TO_SECONDS[a.durationUnit ?? ""] ?? NaN);
  const distance =
    Number(a.totalDistance) * (TO_METERS[a.totalDistanceUnit ?? ""] ?? NaN);
  const energy =
    Number(a.totalEnergyBurned) *
    (TO_KCAL[a.totalEnergyBurnedUnit ?? ""] ?? NaN);
  return {
    kind: "workout",
    type: type || "Other",
    sport: SPORTS[type] ?? "other",
    durationSeconds: Number.isFinite(duration)
      ? duration
      : (s.end.ms - s.start.ms) / 1000,
    ...(Number.isFinite(distance) ? { distanceMeters: distance } : {}),
    ...(Number.isFinite(energy) ? { energyKcal: energy } : {}),
    ...s,
  };
}

/** A workout in the shared activity model. The export has no 1 Hz data. */
export function workoutToActivity(w: WorkoutRecord): Activity {
  return {
    sport: w.sport,
    startTime: new Date(w.start.ms),
    durationSeconds: Math.round(w.durationSeconds),
    streams: {},
  };
}
