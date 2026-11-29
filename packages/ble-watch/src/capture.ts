import type { WatchReading } from "./day.ts";
import {
  decodeHalfHourly,
  decodeSleep,
  decodeStepsByHour,
  decodeWorkout,
} from "./decode.ts";
import { COMMANDS, CONTROL, type Frame, FrameAssembler } from "./frame.ts";

// "bc 4a 03 …", "bc:4a:03:…" or "bc4a03…"
const HEX_RUN = /\b(?:[0-9a-fA-F]{2}){5,}\b|(?:\b[0-9a-fA-F]{2}[ :]?){5,}/g;

/**
 * Frames from a text capture: any text where each line may hold one
 * notification as hex bytes ("bc 4a 03 60 …", with or without spaces).
 * Requests (control 01) and frames with a bad checksum are left out.
 */
export function parseCapture(text: string): Frame[] {
  const assembler = new FrameAssembler();
  const frames: Frame[] = [];
  for (const line of text.split(/\r?\n/)) {
    for (const run of line.match(HEX_RUN) ?? []) {
      const hex = run.replace(/[^0-9a-fA-F]/g, "");
      const bytes = Uint8Array.from(hex.match(/../g) ?? [], (h) =>
        Number.parseInt(h, 16),
      );
      for (const f of assembler.push(bytes)) {
        if (f.ok && f.control !== CONTROL.read) frames.push(f);
      }
    }
  }
  return frames;
}

/**
 * A reading for `date` from the last answer of each command in a capture.
 * Steps and heart rate carry no date: the capture must be from that day.
 * Sleep is taken as asked in the capture (normally "today").
 */
export function readingFromFrames(
  frames: readonly Frame[],
  date: string,
): WatchReading {
  const last = (cmd: number) => frames.findLast((f) => f.cmd === cmd)?.data;
  const steps = last(COMMANDS.stepsByHour);
  const hr = last(COMMANDS.heartRateDay);
  const sleep = last(COMMANDS.sleep);
  const workout = last(COMMANDS.workout);
  return {
    date,
    ...(steps ? { stepsByHour: decodeStepsByHour(steps) } : {}),
    ...(hr ? { heartRate: decodeHalfHourly(hr) } : {}),
    ...(sleep ? { sleep: decodeSleep(sleep) } : {}),
    ...(workout ? { workout: decodeWorkout(workout) } : {}),
  };
}
