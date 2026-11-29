// Decoders for the data part of each answer (after BC cmd control len).
// Layouts come from the protocol notes; what has not been checked against a
// real frame from the watch is marked "unconfirmed".

export interface Battery {
  readonly percent: number;
  readonly millivolts: number;
}

/** 0x48. Checked on the watch. */
export function decodeBattery(data: Uint8Array): Battery {
  need(data, 3, "battery");
  return { percent: u8(data, 0), millivolts: u16(data, 1) };
}

/** 0x3c model and 0x3e firmware: ASCII. Checked on the watch. */
export function decodeText(data: Uint8Array): string {
  return String.fromCharCode(...data);
}

export interface HourSteps {
  readonly hour: number;
  readonly steps: number;
  /** Unconfirmed whether this is active or total kcal. */
  readonly kcal: number;
}

/** 0x4a, today: 24 × (steps u16, kcal×10 u16). Checked on the watch. */
export function decodeStepsByHour(data: Uint8Array): HourSteps[] {
  need(data, 96, "steps by hour");
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    steps: u16(data, hour * 4),
    kcal: u16(data, hour * 4 + 2) / 10,
  }));
}

/**
 * 0x5f heart rate and 0x60 SpO2, today: one byte per half hour from 00:00.
 * 0 means not measured and becomes null. Whether a value is the average or
 * the last reading of the half hour is unconfirmed.
 */
export function decodeHalfHourly(data: Uint8Array): (number | null)[] {
  need(data, 48, "half-hourly values");
  return Array.from({ length: 48 }, (_, i) => u8(data, i) || null);
}

export interface WatchSleep {
  readonly awakeMinutes: number;
  readonly lightMinutes: number;
  readonly deepMinutes: number;
  /** Local wall-clock time, "YYYY-MM-DDTHH:MM:SS" (no offset). */
  readonly start: string | null;
  readonly end: string | null;
  /** The night in order: (stage, minutes) pairs after the 20-byte header. */
  readonly segments: Uint8Array;
  /** True when the totals come from the segments, false from the header. */
  readonly fromSegments: boolean;
}

const STAGE = { awake: 0, light: 1, deep: 2 } as const;

/**
 * 0x4f for one day (request param 0 = today, 1–6 = days ago). A 1-byte
 * answer means no sleep recorded.
 *
 * Bytes 0–11 hold awake/light/deep totals, but the first real night
 * (29/11) gave 600 minutes in a 3 h window, and the vendor SDK
 * (NjjAnalysisData.parserSleepData) ignores them too. Like the SDK, the
 * totals are summed from the segments: pairs of stage (0 awake, 1 light,
 * 2 deep) and minutes, skipping awake before the first sleep and stopping
 * at the end time. Without segments, the header totals are kept.
 */
export function decodeSleep(data: Uint8Array): WatchSleep | null {
  if (data.length <= 1) return null;
  need(data, 20, "sleep");
  const startRaw = u32(data, 12);
  const endRaw = u32(data, 16);
  const segments = data.slice(20);
  const totals = { awake: 0, light: 0, deep: 0 };
  const window = endRaw > startRaw ? (endRaw - startRaw) / 60 : Infinity;
  let elapsed = 0;
  let slept = false;
  let known = false;
  for (let i = 0; i + 1 < segments.length; i += 2) {
    const stage = u8(segments, i);
    const minutes = u8(segments, i + 1);
    if (stage === STAGE.awake && !slept) continue;
    if (stage === STAGE.awake) totals.awake += minutes;
    else if (stage === STAGE.light) totals.light += minutes;
    else if (stage === STAGE.deep) totals.deep += minutes;
    else continue;
    known = true;
    if (stage !== STAGE.awake) slept = true;
    elapsed += minutes;
    if (elapsed >= window) break;
  }
  return {
    awakeMinutes: known ? totals.awake : u32(data, 0),
    lightMinutes: known ? totals.light : u32(data, 4),
    deepMinutes: known ? totals.deep : u32(data, 8),
    start: wallClock(startRaw),
    end: wallClock(endRaw),
    segments,
    fromSegments: known,
  };
}

export interface WatchWorkout {
  /** Sport code used by the watch; the mapping to names is unknown. */
  readonly sportCode: number;
  /** Not the max: 0 on a real walk whose per-minute max was 149. Unknown. */
  readonly heartRate: number;
  readonly averageHeartRate: number;
  readonly custom: number;
  /** Raw u32 times. Read as local wall clock below; unconfirmed. */
  readonly startRaw: number;
  readonly endRaw: number;
  readonly start: string | null;
  readonly end: string | null;
  readonly durationSeconds: number;
  readonly steps: number;
  readonly kcal: number;
  /** Tenths of a metre: see `distanceMeters`. */
  readonly distanceRaw: number;
  /** One value per minute, at most 120. */
  readonly heartRatePerMinute: number[];
}

/**
 * 0x50, the last workout started on the watch. A 1-byte answer means none.
 * Checked on a real 28 min walk (29/11): sport code, average heart rate,
 * start and end as local time, duration, steps, kcal×10, distance and one
 * heart rate per minute. The end needs no 8 h correction on this firmware.
 */
export function decodeWorkout(data: Uint8Array): WatchWorkout | null {
  if (data.length <= 1) return null;
  need(data, 28, "workout");
  const startRaw = u32(data, 4);
  const endRaw = u32(data, 8);
  const durationSeconds = u32(data, 12);
  const minutes = Math.min(Math.floor(durationSeconds / 60), 120);
  return {
    sportCode: u8(data, 0),
    heartRate: u8(data, 1),
    averageHeartRate: u8(data, 2),
    custom: u8(data, 3),
    startRaw,
    endRaw,
    start: wallClock(startRaw),
    end: wallClock(endRaw),
    durationSeconds,
    steps: u32(data, 16),
    kcal: u32(data, 20) / 10,
    distanceRaw: u32(data, 24),
    heartRatePerMinute: [...data.slice(28, 28 + minutes)],
  };
}

export interface TodayTotals {
  readonly steps: number;
  readonly distanceRaw: number;
  readonly kcal: number;
  readonly seconds: number;
}

/**
 * Distances come in tenths of a metre. Checked 29/11: 0x69 gave 15142
 * (1.51 km for 1869 steps) and 0x50 gave 13714 (1.37 km for 1679 steps).
 */
export function distanceMeters(raw: number): number {
  return Math.round(raw) / 10;
}

/** 0x51, today's totals. Layout and units unconfirmed. */
export function decodeTodayTotals(data: Uint8Array): TodayTotals {
  need(data, 16, "today's totals");
  return {
    steps: u32(data, 0),
    distanceRaw: u32(data, 4),
    kcal: u32(data, 8) / 10,
    seconds: u32(data, 12),
  };
}

export interface DaySnapshot {
  readonly steps: number;
  readonly kcal: number;
  readonly distanceRaw: number;
  /** Last reading, not live; null if not measured. */
  readonly heartRate: number | null;
  readonly spo2: number | null;
}

/**
 * 0x69, today at a glance. Checked 29/11: steps and kcal×10 match the sum
 * of 0x4a, distance is in tenths of a metre. The heart rate is the last
 * reading, not a live one: it stayed the same for hours.
 */
export function decodeDaySnapshot(data: Uint8Array): DaySnapshot {
  need(data, 14, "day summary");
  return {
    steps: u32(data, 0),
    kcal: u32(data, 4) / 10,
    distanceRaw: u32(data, 8),
    heartRate: u8(data, 12) || null,
    spo2: u8(data, 13) || null,
  };
}

export interface HistoryDay {
  /** Raw u32; the date encoding is unconfirmed. */
  readonly dateRaw: number;
  readonly steps: number;
  readonly distanceRaw: number;
  readonly kcal: number;
  readonly timeRaw: number;
  readonly stepsByHour: number[];
}

/** 0x4b, one of the last 7 days. Never read from the watch: unconfirmed. */
export function decodeHistoryDay(data: Uint8Array): HistoryDay {
  need(data, 20 + 48, "history day");
  return {
    dateRaw: u32(data, 0),
    steps: u32(data, 4),
    distanceRaw: u32(data, 8),
    kcal: u32(data, 12) / 10,
    timeRaw: u32(data, 16),
    stepsByHour: Array.from({ length: 24 }, (_, h) => u16(data, 20 + h * 2)),
  };
}

/**
 * The watch keeps local time as if it were UTC seconds. 0 means not set.
 * Returns "YYYY-MM-DDTHH:MM:SS" without an offset.
 */
export function wallClock(seconds: number): string | null {
  if (seconds === 0) return null;
  return new Date(seconds * 1000).toISOString().slice(0, 19);
}

function need(data: Uint8Array, n: number, what: string): void {
  if (data.length < n) {
    throw new Error(`${what}: expected ${n} bytes, got ${data.length}.`);
  }
}

function u8(b: Uint8Array, i: number): number {
  return b[i] ?? 0;
}

function u16(b: Uint8Array, i: number): number {
  return u8(b, i) | (u8(b, i + 1) << 8);
}

function u32(b: Uint8Array, i: number): number {
  return (u16(b, i) + u16(b, i + 2) * 0x10000) >>> 0;
}
