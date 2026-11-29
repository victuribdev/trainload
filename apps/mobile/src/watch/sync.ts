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
  type Frame,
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
  /** Data part of each answer, as hex, to check the decoders against. */
  readonly raw: Readonly<Partial<Record<Command, string>>>;
}

export async function syncToday(
  link: WatchLink,
  { date, utcOffsetMinutes, timeoutMs = 5000 }: SyncOptions,
): Promise<SyncResult> {
  let assembler = new FrameAssembler();
  const frames: Frame[] = [];
  let waiting: { cmd: number; done: () => void } | null = null;

  const stop = link.onNotify((chunk) => {
    for (const f of assembler.push(chunk)) {
      if (!f.ok || f.control === CONTROL.read) continue;
      frames.push(f);
      if (waiting?.cmd === f.cmd) waiting.done();
    }
  });

  const missing: Command[] = [];
  try {
    for (const command of SYNC_READS) {
      const cmd = COMMANDS[command];
      const answered = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), timeoutMs);
        waiting = {
          cmd,
          done: () => {
            clearTimeout(timer);
            resolve(true);
          },
        };
      });
      // Fresh per request: a tail lost from the last answer can't spoil this one.
      assembler = new FrameAssembler();
      await link.write(readRequest(command, 0));
      if (!(await answered)) missing.push(command);
      waiting = null;
    }
  } finally {
    stop();
  }

  // Decode each answer on its own: a layout that is still (confirmar),
  // like sleep, must not throw away the steps.
  const unreadable: Command[] = [];
  const read = <T>(command: Command, decode: (d: Uint8Array) => T) => {
    const data = frames.findLast((f) => f.cmd === COMMANDS[command])?.data;
    if (!data) return undefined;
    try {
      return decode(data);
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

  const reading: WatchReading = {
    date,
    ...(stepsByHour ? { stepsByHour } : {}),
    ...(heartRate ? { heartRate } : {}),
    ...(sleep !== undefined ? { sleep } : {}),
    ...(workout !== undefined ? { workout } : {}),
  };

  const detail = {
    ...(stepsByHour ? { stepsByHour: stepsByHour.map((h) => h.steps) } : {}),
    ...(heartRate ? { heartRate } : {}),
  };
  const day = watchDay(reading, { utcOffsetMinutes });

  const raw: Partial<Record<Command, string>> = {};
  for (const command of SYNC_READS) {
    const data = frames.findLast((f) => f.cmd === COMMANDS[command])?.data;
    if (data) raw[command] = hex(data);
  }

  const stamped = sleep?.end ?? workout?.start ?? null;
  const watchClockDate =
    stamped &&
    Math.abs(Date.parse(stamped.slice(0, 10)) - Date.parse(date)) / 864e5 > 2
      ? stamped.slice(0, 10)
      : null;

  return {
    watchClockDate,
    raw,
    day: stepsByHour || heartRate ? { ...day, detail } : day,
    batteryPercent: battery?.percent ?? null,
    lastHeartRate: snapshot?.heartRate ?? null,
    missing,
    unreadable,
  };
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
