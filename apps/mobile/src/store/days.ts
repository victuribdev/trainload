import type { DaySummary } from "@trainload/core";

type Param = string | number | null;

/** The part of expo-sqlite's database the store uses. Tests pass node:sqlite. */
export interface SqlDb {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: Param[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, params: Param[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params: Param[]): Promise<T[]>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS days (
  date TEXT PRIMARY KEY NOT NULL,
  summary TEXT NOT NULL,
  synced_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS syncs (
  at TEXT PRIMARY KEY NOT NULL,
  date TEXT NOT NULL,
  battery_percent INTEGER,
  missing TEXT NOT NULL
);`;

/** The raw series behind the day, for the charts. Old rows don't have it. */
export interface DayDetail {
  /** Steps per hour, 24 values from 00:00. */
  readonly stepsByHour?: readonly number[];
  /** Heart rate per half hour, 48 values from 00:00, null if not measured. */
  readonly heartRate?: readonly (number | null)[];
  /** SpO2 % per half hour, same slots. */
  readonly spo2?: readonly (number | null)[];
  /** What the watch keeps about each workout, by its start time. */
  readonly workouts?: Readonly<Record<string, WorkoutDetail>>;
}

export interface WorkoutDetail {
  readonly averageHeartRate: number | null;
  /** One value per minute from the start. */
  readonly heartRatePerMinute: readonly number[];
  readonly steps: number;
}

/**
 * One sync's answers, as hex, keyed like `SyncResult.raw`. Kept on the day
 * so the day can be built again when a decoder gets better: the watch hands
 * some answers (a workout) over once only (confirmar).
 */
export interface RawSync {
  readonly at: string;
  /** The phone's local date at the sync. */
  readonly date: string;
  readonly utcOffsetMinutes: number;
  readonly answers: Readonly<Record<string, string>>;
}

export type StoredDay = DaySummary & {
  readonly detail?: DayDetail;
  /** Watch answers behind the day, oldest first. Old rows don't have it. */
  readonly raw?: readonly RawSync[];
};

export interface SyncLog {
  readonly at: string;
  readonly date: string;
  readonly batteryPercent: number | null;
  readonly missing: readonly string[];
  /** Latest heart rate from 0x69. Kept by the web store only. */
  readonly heartRateNow?: number | null;
  /** Hex of each answer. Kept by the web store only, for "Send data". */
  readonly raw?: Readonly<Record<string, string>>;
}

/** What the app needs from a store: SQLite on the phone, browser storage on the web. */
export interface Days {
  init(): Promise<void>;
  save(day: StoredDay, log: SyncLog): Promise<StoredDay>;
  /** Writes the days as they are, no merge, and the log if given. */
  put(days: readonly StoredDay[], log?: SyncLog): Promise<void>;
  get(date: string): Promise<StoredDay | null>;
  recent(limit?: number): Promise<StoredDay[]>;
  lastSync(): Promise<SyncLog | null>;
}

/**
 * One row per day with the DaySummary as JSON. Days are small and the app
 * reads them whole, so a column per metric would buy nothing yet.
 */
export class DayStore implements Days {
  readonly db: SqlDb;

  constructor(db: SqlDb) {
    this.db = db;
  }

  async init(): Promise<void> {
    await this.db.execAsync(SCHEMA);
  }

  /**
   * Saves a sync of `day`. What the new reading lacks (a command that timed
   * out, say) keeps the value from an earlier sync of the same day.
   */
  async save(day: StoredDay, log: SyncLog): Promise<StoredDay> {
    const merged = keepEarlier(day, await this.get(day.date));
    await this.db.runAsync(
      `INSERT INTO days (date, summary, synced_at) VALUES (?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET summary = excluded.summary, synced_at = excluded.synced_at`,
      [merged.date, JSON.stringify(merged), log.at],
    );
    await this.db.runAsync(
      "INSERT OR REPLACE INTO syncs (at, date, battery_percent, missing) VALUES (?, ?, ?, ?)",
      [log.at, log.date, log.batteryPercent, JSON.stringify(log.missing)],
    );
    return merged;
  }

  async put(days: readonly StoredDay[], log?: SyncLog): Promise<void> {
    const at = log?.at ?? new Date().toISOString();
    for (const day of days) {
      await this.db.runAsync(
        `INSERT INTO days (date, summary, synced_at) VALUES (?, ?, ?)
         ON CONFLICT(date) DO UPDATE SET summary = excluded.summary, synced_at = excluded.synced_at`,
        [day.date, JSON.stringify(day), at],
      );
    }
    if (log) {
      await this.db.runAsync(
        "INSERT OR REPLACE INTO syncs (at, date, battery_percent, missing) VALUES (?, ?, ?, ?)",
        [log.at, log.date, log.batteryPercent, JSON.stringify(log.missing)],
      );
    }
  }

  async get(date: string): Promise<StoredDay | null> {
    const row = await this.db.getFirstAsync<{ summary: string }>(
      "SELECT summary FROM days WHERE date = ?",
      [date],
    );
    return row ? (JSON.parse(row.summary) as StoredDay) : null;
  }

  /** Most recent first. */
  async recent(limit = 30): Promise<StoredDay[]> {
    const rows = await this.db.getAllAsync<{ summary: string }>(
      "SELECT summary FROM days ORDER BY date DESC LIMIT ?",
      [limit],
    );
    return rows.map((r) => JSON.parse(r.summary) as StoredDay);
  }

  async lastSync(): Promise<SyncLog | null> {
    const row = await this.db.getFirstAsync<{
      at: string;
      date: string;
      battery_percent: number | null;
      missing: string;
    }>("SELECT * FROM syncs ORDER BY at DESC LIMIT 1", []);
    if (!row) return null;
    return {
      at: row.at,
      date: row.date,
      batteryPercent: row.battery_percent,
      missing: JSON.parse(row.missing) as string[],
    };
  }
}

/** A later sync of the same day keeps what it did not read. */
export function keepEarlier(
  next: StoredDay,
  prev: StoredDay | null,
): StoredDay {
  return onTime(merge(onTime(next), prev ? onTime(prev) : null));
}

/** Days between two "YYYY-MM-DD…" dates, ignoring the time. */
function daysApart(a: string, b: string): number {
  return (
    Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 864e5
  );
}

/**
 * Drops a night or workout dated more than 2 days from the day it is filed
 * under. The watch stamps them with its own clock, which resets when the
 * battery runs out (29/11 it said 10 Jan 2024).
 */
export function onTime(day: StoredDay): StoredDay {
  const sleep =
    day.sleep && daysApart(day.sleep.end, day.date) <= 2 ? day.sleep : null;
  const workouts = day.workouts.filter(
    (w) => daysApart(w.start, day.date) <= 2,
  );
  return sleep === day.sleep && workouts.length === day.workouts.length
    ? day
    : { ...day, sleep, workouts };
}

function merge(next: StoredDay, prev: StoredDay | null): StoredDay {
  if (!prev) return next;
  const detail: DayDetail = {};
  for (const key of ["stepsByHour", "heartRate", "spo2"] as const) {
    const v = next.detail?.[key] ?? prev.detail?.[key];
    if (v) Object.assign(detail, { [key]: v });
  }
  const extra = { ...prev.detail?.workouts, ...next.detail?.workouts };
  if (Object.keys(extra).length > 0) Object.assign(detail, { workouts: extra });
  // By start time: a sync that sees only the latest workout keeps the
  // earlier ones, and a rebuilt workout replaces its old copy.
  const byStart = new Map(prev.workouts.map((w) => [w.start, w]));
  for (const w of next.workouts) byStart.set(w.start, w);
  const workouts = [...byStart.values()].sort((a, b) =>
    a.start.localeCompare(b.start),
  );
  const raw = next.raw ?? prev.raw;
  return {
    date: next.date,
    steps: next.steps ?? prev.steps,
    distanceMeters: next.distanceMeters ?? prev.distanceMeters,
    activeEnergyKcal: next.activeEnergyKcal ?? prev.activeEnergyKcal,
    heartRate: next.heartRate ?? prev.heartRate,
    sleep: next.sleep ?? prev.sleep,
    workouts,
    ...(Object.keys(detail).length > 0 ? { detail } : {}),
    ...(raw ? { raw } : {}),
  };
}
