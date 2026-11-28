import {
  type HealthRecord,
  type Metric,
  readHealthRecords,
  type SleepStage,
  type WorkoutRecord,
} from "./records.ts";
import type { Chunks } from "./scan.ts";

// The phone and a watch both count steps for the same walk, so sources are
// never added together. Each day shows the source with the largest total for
// that metric; the others stay in `bySource`.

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
  /** First and last moment of any sleep record ending this day. */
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
  readonly sport: WorkoutRecord["sport"];
  readonly source: string;
  readonly start: string;
  readonly end: string;
  readonly durationSeconds: number;
  readonly distanceMeters?: number;
  readonly energyKcal?: number;
}

export interface DaySummary {
  /** Local date as written in the export. */
  readonly date: string;
  readonly steps: DayMetric | null;
  readonly distanceMeters: DayMetric | null;
  readonly activeEnergyKcal: DayMetric | null;
  readonly heartRate: DayHeartRate | null;
  /** The night that ended this day (sleep is filed under the wake-up day). */
  readonly sleep: SleepNight | null;
  readonly workouts: readonly WorkoutSummary[];
}

export interface HealthSummary {
  readonly days: readonly DaySummary[];
  readonly sources: readonly string[];
  /** Exact repeats (same type, source, times and value) that were dropped. */
  readonly duplicates: number;
}

export interface SummaryOptions {
  /** Inclusive, "YYYY-MM-DD". */
  readonly from?: string;
  readonly to?: string;
}

type Interval = readonly [number, number];

interface HrAcc {
  n: number;
  sum: number;
  min: number;
  max: number;
}

interface DayAcc {
  totals: Partial<Record<Exclude<Metric, "heartRate">, Map<string, number>>>;
  hr: Map<string, HrAcc>;
  sleep: Map<string, Map<SleepStage, Interval[]>>;
  sleepIso: Map<number, string>;
  workouts: WorkoutSummary[];
}

export function summarizeHealthExport(
  chunks: Chunks,
  options: SummaryOptions = {},
): Promise<HealthSummary> {
  return summarizeHealth(readHealthRecords(chunks), options);
}

export async function summarizeHealth(
  records: AsyncIterable<HealthRecord>,
  options: SummaryOptions = {},
): Promise<HealthSummary> {
  const days = new Map<string, DayAcc>();
  const seen = new Set<string>();
  const sources = new Set<string>();
  let duplicates = 0;

  const inRange = (day: string) =>
    (options.from === undefined || day >= options.from) &&
    (options.to === undefined || day <= options.to);
  const dayAcc = (day: string): DayAcc => {
    let d = days.get(day);
    if (!d) {
      d = {
        totals: {},
        hr: new Map(),
        sleep: new Map(),
        sleepIso: new Map(),
        workouts: [],
      };
      days.set(day, d);
    }
    return d;
  };

  for await (const r of records) {
    const day = r.kind === "sleep" ? r.end.day : r.start.day;
    if (!inRange(day)) continue;
    const key = recordKey(r);
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    sources.add(r.source);
    const d = dayAcc(day);

    if (r.kind === "quantity") {
      if (r.metric === "heartRate") {
        const a = d.hr.get(r.source) ?? {
          n: 0,
          sum: 0,
          min: Number.POSITIVE_INFINITY,
          max: Number.NEGATIVE_INFINITY,
        };
        a.n++;
        a.sum += r.value;
        a.min = Math.min(a.min, r.value);
        a.max = Math.max(a.max, r.value);
        d.hr.set(r.source, a);
      } else {
        const m = d.totals[r.metric] ?? new Map<string, number>();
        m.set(r.source, (m.get(r.source) ?? 0) + r.value);
        d.totals[r.metric] = m;
      }
    } else if (r.kind === "sleep") {
      const bySource = d.sleep.get(r.source) ?? new Map();
      const list = bySource.get(r.stage) ?? [];
      list.push([r.start.ms, r.end.ms]);
      bySource.set(r.stage, list);
      d.sleep.set(r.source, bySource);
      d.sleepIso.set(r.start.ms, r.start.iso);
      d.sleepIso.set(r.end.ms, r.end.iso);
    } else {
      d.workouts.push({
        type: r.type,
        sport: r.sport,
        source: r.source,
        start: r.start.iso,
        end: r.end.iso,
        durationSeconds: Math.round(r.durationSeconds),
        ...(r.distanceMeters === undefined
          ? {}
          : { distanceMeters: Math.round(r.distanceMeters) }),
        ...(r.energyKcal === undefined
          ? {}
          : { energyKcal: round1(r.energyKcal) }),
      });
    }
  }

  const out = [...days.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, d]) => ({
      date,
      steps: pickTotal(d.totals.steps, Math.round),
      distanceMeters: pickTotal(d.totals.distance, Math.round),
      activeEnergyKcal: pickTotal(d.totals.activeEnergy, round1),
      heartRate: pickHeartRate(d.hr),
      sleep: pickSleep(d.sleep, d.sleepIso),
      workouts: d.workouts.sort((a, b) => (a.start < b.start ? -1 : 1)),
    }));
  return { days: out, sources: [...sources].sort(), duplicates };
}

function recordKey(r: HealthRecord): string {
  const what =
    r.kind === "quantity"
      ? `${r.metric}|${r.value}`
      : r.kind === "sleep"
        ? r.stage
        : r.type;
  return `${r.kind}|${what}|${r.source}|${r.start.ms}|${r.end.ms}`;
}

/** Largest first; ties go to the alphabetically first source. */
function best<T>(entries: Iterable<[string, T]>, score: (v: T) => number) {
  let top: [string, T] | undefined;
  for (const e of entries) {
    if (
      !top ||
      score(e[1]) > score(top[1]) ||
      (score(e[1]) === score(top[1]) && e[0] < top[0])
    ) {
      top = e;
    }
  }
  return top;
}

function pickTotal(
  m: Map<string, number> | undefined,
  round: (n: number) => number,
): DayMetric | null {
  const top = m && best(m, (v) => v);
  if (!m || !top) return null;
  const bySource: Record<string, number> = {};
  for (const [s, v] of m) bySource[s] = round(v);
  return { value: round(top[1]), source: top[0], bySource };
}

function pickHeartRate(m: Map<string, HrAcc>): DayHeartRate | null {
  const top = best(m, (a) => a.n);
  if (!top) return null;
  const [source, a] = top;
  return {
    source,
    samples: a.n,
    min: a.min,
    average: round1(a.sum / a.n),
    max: a.max,
  };
}

const ASLEEP: readonly SleepStage[] = ["asleep", "core", "deep", "rem"];

function pickSleep(
  bySource: Map<string, Map<SleepStage, Interval[]>>,
  iso: Map<number, string>,
): SleepNight | null {
  const nights = new Map<string, Omit<SleepNight, "bySource" | "source">>();
  for (const [source, stages] of bySource) {
    const all = [...stages.values()].flat();
    const asleep = ASLEEP.flatMap((s) => stages.get(s) ?? []);
    const perStage: Partial<Record<SleepStage, number>> = {};
    for (const [stage, list] of stages) perStage[stage] = minutes(list);
    const start = Math.min(...all.map((i) => i[0]));
    const end = Math.max(...all.map((i) => i[1]));
    nights.set(source, {
      start: iso.get(start) ?? new Date(start).toISOString(),
      end: iso.get(end) ?? new Date(end).toISOString(),
      inBedMinutes: minutes(all),
      asleepMinutes: minutes(asleep),
      stages: perStage,
    });
  }
  // a source with real sleep beats one that only says "in bed"
  const score = (n: { asleepMinutes: number; inBedMinutes: number }) =>
    n.asleepMinutes > 0 ? 1e6 + n.asleepMinutes : n.inBedMinutes;
  const top = best(nights, score);
  if (!top) return null;
  const summary: Record<string, number> = {};
  for (const [s, n] of nights)
    summary[s] = n.asleepMinutes > 0 ? n.asleepMinutes : n.inBedMinutes;
  return { source: top[0], ...top[1], bySource: summary };
}

/** Length of the union of the intervals, in whole minutes. */
function minutes(list: readonly Interval[]): number {
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curStart = Number.NaN;
  let curEnd = Number.NaN;
  for (const [s, e] of sorted) {
    if (Number.isNaN(curEnd) || s > curEnd) {
      if (!Number.isNaN(curEnd)) total += curEnd - curStart;
      curStart = s;
      curEnd = e;
    } else curEnd = Math.max(curEnd, e);
  }
  if (!Number.isNaN(curEnd)) total += curEnd - curStart;
  return Math.round(total / 60_000);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
