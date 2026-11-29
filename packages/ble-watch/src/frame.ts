// NJJ frame: BC <cmd> <control> <len> <data…> <checksum>
// checksum = sum of the data bytes & 0xFF. Written to characteristic ff02,
// answers arrive as notifications on ff03, sometimes split in pieces.

export const CONTROL = {
  read: 0x01,
  write: 0x02,
  /** Watch events. This watch also answers reads with 03, not 04. */
  event: 0x03,
  response: 0x04,
} as const;

export const COMMANDS = {
  model: 0x3c,
  firmware: 0x3e,
  battery: 0x48,
  stepsByHour: 0x4a,
  history: 0x4b,
  sleep: 0x4f,
  workout: 0x50,
  todayTotals: 0x51,
  heartRateDay: 0x5f,
  spo2Day: 0x60,
  daySummary: 0x69,
} as const;
export type Command = keyof typeof COMMANDS;

export interface Frame {
  readonly cmd: number;
  readonly control: number;
  readonly data: Uint8Array;
}

const START = 0xbc;

function checksum(data: Uint8Array): number {
  let sum = 0;
  for (const b of data) sum += b;
  return sum & 0xff;
}

export function encodeFrame(
  cmd: number,
  control: number,
  data: ArrayLike<number>,
): Uint8Array {
  if (data.length > 255) throw new Error("NJJ frames carry at most 255 bytes.");
  const bytes = Uint8Array.from(data);
  return Uint8Array.from([
    START,
    cmd,
    control,
    bytes.length,
    ...bytes,
    checksum(bytes),
  ]);
}

/**
 * Read request for one of the known commands. Only reads: nothing here
 * changes the watch. `param` is the day for sleep (0 = today, 1–6 = days
 * ago) and 0 for the others.
 */
export function readRequest(command: Command, param = 0): Uint8Array {
  if (!Number.isInteger(param) || param < 0 || param > 255) {
    throw new Error(`param must be a byte, got ${param}.`);
  }
  return encodeFrame(COMMANDS[command], CONTROL.read, [param]);
}

export type FrameResult =
  | ({ readonly ok: true } & Frame)
  | { readonly ok: false; readonly error: string };

export function decodeFrame(bytes: Uint8Array): FrameResult {
  if (bytes.length < 5 || bytes[0] !== START) {
    return { ok: false, error: "Not an NJJ frame (must start with BC)." };
  }
  const len = bytes[3] ?? 0;
  if (bytes.length !== 4 + len + 1) {
    return {
      ok: false,
      error: `Length byte says ${len} data bytes, frame has ${bytes.length - 5}.`,
    };
  }
  const data = bytes.slice(4, 4 + len);
  if (checksum(data) !== bytes[4 + len]) {
    return { ok: false, error: "Checksum does not match." };
  }
  return { ok: true, cmd: bytes[1] ?? 0, control: bytes[2] ?? 0, data };
}

/**
 * Joins notifications into whole frames. A notification starting with BC
 * opens a new frame. While a frame is unfinished, data bytes can be BC too:
 * a notification that fits in what is missing is taken as the rest of that
 * frame. A longer one that holds a whole valid frame drops the unfinished one.
 */
export class FrameAssembler {
  #buf: number[] = [];

  push(chunk: Uint8Array): FrameResult[] {
    const opens = chunk[0] === START && chunk.length >= 4;
    const missing = 4 + (this.#buf[3] ?? 0) + 1 - this.#buf.length;
    const restart =
      this.#buf.length === 0 || (chunk.length > missing && holdsFrame(chunk));
    if (opens && restart) {
      this.#buf = [...chunk];
    } else if (this.#buf.length > 0) this.#buf.push(...chunk);
    else return [];
    const out: FrameResult[] = [];
    while (this.#buf.length >= 4) {
      const total = 4 + (this.#buf[3] ?? 0) + 1;
      if (this.#buf.length < total) break;
      out.push(decodeFrame(Uint8Array.from(this.#buf.slice(0, total))));
      this.#buf = this.#buf.slice(total);
      if (this.#buf[0] !== START) this.#buf = [];
    }
    return out;
  }
}

function holdsFrame(chunk: Uint8Array): boolean {
  const total = 4 + (chunk[3] ?? 0) + 1;
  return chunk.length >= total && decodeFrame(chunk.slice(0, total)).ok;
}
