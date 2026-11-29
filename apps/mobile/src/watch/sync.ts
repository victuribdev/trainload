import {
  COMMANDS,
  CONTROL,
  type Command,
  decodeBattery,
  decodeDaySnapshot,
  decodeHalfHourly,
  decodeSleep,
  decodeStepsByHour,
  decodeWorkout,
  distanceMeters,
  FrameAssembler,
  readRequest,
  type WatchReading,
  watchDay,
} from "@trainload/ble-watch";
import type { StoredDay } from "../store/days.ts";

/**
 * The NJJ channel as the sync sees it: write a request to ff02, get the
 * raw notifications from ff03. The BLE library lives behind this, so the
 * sync can be tested without a phone.
 */
export interface WatchLink {
  write(bytes: Uint8Array): Promise<void>;
  /** Returns a function that stops listening. */
  onNotify(listener: (chunk: Uint8Array) => void): () => void;
}

/** Read requests only, in the order they are sent. Nothing here writes to the watch. */
export const SYNC_READS: readonly Command[] = [
  "stepsByHour",
  "heartRateDay",
  "spo2Day",
  "sleep",
  "workout",
  "daySummary",
  "battery",
];

/** Sleep is the only read with a day: 1–6 = nights before today's. */
export const EARLIER_NIGHTS = [1, 2, 3, 4, 5, 6] as const;

export interface SyncOptions {
  /** Local date of the phone, "YYYY-MM-DD". 0x4a and 0x5f answer for "today". */
  readonly date: string;
  readonly utcOffsetMinutes: number;
  /** How long to wait for each answer. */
  readonly timeoutMs?: number;
}

export interface SyncResult {
  /** The day with the raw series it came from. */
  readonly day: StoredDay;
  readonly batteryPercent: number | null;
  /** Latest heart rate from 0x69, null if not measured or not answered. */
  readonly lastHeartRate: number | null;
  /** Commands the watch did not answer in time. */
  readonly missing: readonly Command[];
  /** Commands that answered with data the decoder could not read. */
  readonly unreadable: readonly Command[];
  /**
   * The watch's own date when it is more than 2 days from the phone's,
   * read from the sleep or workout times. Null when it looks right or
   * nothing carries a date.
   */
  readonly watchClockDate: string | null;
  /** Earlier nights (0x4f days 1–6), each filed under its wake-up date. */
  readonly nights: readonly StoredDay[];
  /** Data part of each answer, as hex, to check the decoders against. */
  readonly raw: Readonly<Record<string, string>>;
}

export async function syncToday(
  link: WatchLink,
  { date, utcOffsetMinutes, timeoutMs = 5000 }: SyncOptions,
): Promise<SyncResult> {
  let assembler = new FrameAssembler();
  // One answer per request, keyed "sleep" for today and "sleep-2" for two nights ago.
  const answers = new Map<string, Uint8Array>();
  let waiting: { cmd: number; key: string; done: () => void } | null = null;

  const stop = link.onNotify((chunk) => {
    for (const f of assembler.push(chunk)) {
      if (!f.ok || f.control === CONTROL.read) continue;
      if (waiting?.cmd === f.cmd) {
        answers.set(waiting.key, f.data);
        waiting.done();
      }
    }
  });

  const requests = [
    ...SYNC_READS.map((command) => ({ command, param: 0, key: command })),
    ...EARLIER_NIGHTS.map((n) => ({
      command: "sleep" as const,
      param: n,
      key: `sleep-${n}`,
    })),
  ];
  const missing: Command[] = [];
  try {
    for (const { command, param, key } of requests) {
      const cmd = COMMANDS[command];
      const answered = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), timeoutMs);
        waiting = {
          cmd,
          key,
          done: () => {
            clearTimeout(timer);
            resolve(true);
          },
        };
      });
      // Fresh per request: a tail lost from the last answer can't spoil this one.
      assembler = new FrameAssembler();
      await link.write(readRequest(command, param));
      if (!(await answered) && param === 0) missing.push(command);
      waiting = null;
    }
  } finally {
    stop();
  }

  const raw: Record<string, string> = {};
  for (const [key, data] of answers) raw[key] = hex(data);
  return { ...dayFromRaw(raw, { date, utcOffsetMinutes }), raw, missing };
}

/** What a set of watch answers says, without the watch. */
export type RawReading = Omit<SyncResult, "raw" | "missing">;

/**
 * Builds the day from the watch's answers (hex, keyed as in `raw`). The
 * sync, the import and the rebuild of stored days all go through here, so
 * a better decoder fixes the history too.
 */
export function dayFromRaw(
  raw: Readonly<Record<string, string>>,
  { date, utcOffsetMinutes }: Pick<SyncOptions, "date" | "utcOffsetMinutes">,
): RawReading {
  // Decode each answer on its own: a layout that is still (confirmar),
  // like sleep, must not throw away the steps.
  const unreadable: Command[] = [];
  const bytes = (key: string) => {
    const h = raw[key];
    return h === undefined ? undefined : fromHex(h);
  };
  const read = <T>(command: Command, decode: (d: Uint8Array) => T) => {
    try {
      const data = bytes(command);
      return data ? decode(data) : undefined;
    } catch {
      unreadable.push(command);
      return undefined;
    }
  };

  const stepsByHour = read("stepsByHour", decodeStepsByHour);
  const heartRate = read("heartRateDay", decodeHalfHourly);
  const sleep = read("sleep", decodeSleep);
  const workout = read("workout", decodeWorkout);
  const battery = read("battery", decodeBattery);
  const snapshot = read("daySummary", decodeDaySnapshot);
  const spo2 = read("spo2Day", decodeHalfHourly);

  const reading: WatchReading = {
    date,
    ...(stepsByHour ? { stepsByHour } : {}),
    ...(heartRate ? { heartRate } : {}),
    ...(sleep !== undefined ? { sleep } : {}),
    ...(workout !== undefined ? { workout } : {}),
    ...(snapshot
      ? { distanceMeters: distanceMeters(snapshot.distanceRaw) }
      : {}),
  };

  const day = watchDay(reading, { utcOffsetMinutes });
  const kept = day.workouts[0];
  const detail = {
    ...(stepsByHour ? { stepsByHour: stepsByHour.map((h) => h.steps) } : {}),
    ...(heartRate ? { heartRate } : {}),
    ...(spo2 ? { spo2 } : {}),
    ...(kept && workout
      ? {
          workouts: {
            [kept.start]: {
              averageHeartRate: workout.averageHeartRate || null,
              heartRatePerMinute: workout.heartRatePerMinute,
              steps: workout.steps,
            },
          },
        }
      : {}),
  };

  // Earlier nights, filed under the day they ended. Only the last week:
  // with a wrong watch clock they would land on far-off dates.
  const nights: StoredDay[] = [];
  for (const n of EARLIER_NIGHTS) {
    let night: ReturnType<typeof decodeSleep> = null;
    try {
      const data = bytes(`sleep-${n}`);
      night = data ? decodeSleep(data) : null;
    } catch {
      continue;
    }
    if (!night?.end) continue;
    const woke = night.end.slice(0, 10);
    const ago = (Date.parse(date) - Date.parse(woke)) / 864e5;
    if (ago < 1 || ago > 7) continue;
    nights.push(watchDay({ date: woke, sleep: night }, { utcOffsetMinutes }));
  }

  const stamped = sleep?.end ?? workout?.start ?? null;
  const watchClockDate =
    stamped &&
    Math.abs(Date.parse(stamped.slice(0, 10)) - Date.parse(date)) / 864e5 > 2
      ? stamped.slice(0, 10)
      : null;

  return {
    watchClockDate,
    nights,
    day: Object.keys(detail).length > 0 ? { ...day, detail } : day,
    batteryPercent: battery?.percent ?? null,
    lastHeartRate: snapshot?.heartRate ?? null,
    unreadable,
  };
}

function fromHex(h: string): Uint8Array {
  const parts = h.trim() ? h.trim().split(/\s+/) : [];
  return Uint8Array.from(parts, (x) => {
    const n = Number.parseInt(x, 16);
    if (!/^[0-9a-f]{1,2}$/i.test(x)) throw new Error(`Not hex: ${x}`);
    return n;
  });
}

function hex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(" ");
}

/** The phone's local date and UTC offset, as the sync wants them. */
export function localDay(now = new Date()): {
  date: string;
  utcOffsetMinutes: number;
} {
  const utcOffsetMinutes = -now.getTimezoneOffset();
  const local = new Date(now.getTime() + utcOffsetMinutes * 60_000);
  return { date: local.toISOString().slice(0, 10), utcOffsetMinutes };
}

/**
 * Runs one setup step and names it in the error, so a failure on the phone
 * says where it stopped (picker, connect, service…).
 */
export async function step<T>(name: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    throw new Error(`${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
