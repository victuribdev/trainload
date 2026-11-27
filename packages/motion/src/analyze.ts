import {
  dynamicMagnitude,
  findPeaks,
  percentile,
  resample,
  type Samples,
} from "./signal.ts";
import { detectSteps, type StepResult } from "./steps.ts";
import { detectSwings, type SwingResult } from "./swings.ts";
import { detectTurns, type TurnResult } from "./turns.ts";
import { type AccelUnits, detectUnits, toMetersPerSecond2 } from "./units.ts";

export type Sport = "walk" | "tennis" | "skate";

export interface MotionInput {
  readonly accel: Samples;
  readonly gyro?: Samples; // rad/s
  readonly units?: AccelUnits; // needed when gravity was removed
}

export interface Pushes {
  readonly count: number;
  readonly times: number[];
}

export type MotionReport =
  | {
      readonly sport: "walk";
      readonly seconds: number;
      readonly steps: StepResult;
    }
  | {
      readonly sport: "tennis";
      readonly seconds: number;
      readonly swings: SwingResult;
    }
  | {
      readonly sport: "skate";
      readonly seconds: number;
      readonly turns: TurnResult;
      readonly pushes: Pushes;
    };

export type MotionResult =
  | ({ readonly ok: true } & MotionReport)
  | { readonly ok: false; readonly error: string };

export function analyzeMotion(sport: Sport, input: MotionInput): MotionResult {
  const detected = detectUnits(input.accel);
  const units = input.units ?? detected;
  if (units === null) {
    return {
      ok: false,
      error:
        "Can't tell the accelerometer units: the data has no gravity in it. Pass units (g or m/s2).",
    };
  }
  const hasGravity = detected !== null;
  const accel = toMetersPerSecond2(input.accel, units);
  const segments = resample(accel, sport === "tennis" ? 100 : 50);
  if (segments.length === 0) {
    return { ok: false, error: "Not enough accelerometer data." };
  }
  const seconds = (accel.t.at(-1) as number) - (accel.t[0] as number);

  if (sport === "walk") {
    return { ok: true, sport, seconds, steps: detectSteps(segments) };
  }
  if (sport === "tennis") {
    return {
      ok: true,
      sport,
      seconds,
      swings: detectSwings(segments, input.gyro),
    };
  }
  if (input.gyro === undefined) {
    return { ok: false, error: "Skate turns need the gyroscope file too." };
  }
  const turns = detectTurns(segments, input.gyro, hasGravity);

  // Pushes: a kick is mostly horizontal, which barely changes the raw
  // magnitude, so this uses the magnitude after removing gravity per axis.
  // Carving accelerates sideways too (centripetal), so turns are masked out,
  // including when setting the threshold.
  const times: number[] = [];
  for (const seg of segments) {
    const signal = dynamicMagnitude(seg, Math.round(0.12 * seg.rate));
    const inTurn = (t: number) =>
      turns.turns.some((x) => t > x.start - 0.6 && t < x.end + 0.6);
    const straight = signal.filter((_, i) => !inTurn(seg.start + i / seg.rate));
    if (straight.length === 0) continue;
    // Pushes are sparse, so the median is the road and sensor noise.
    const height = Math.max(
      1,
      0.35 * percentile(straight, 0.95),
      3 * percentile(straight, 0.5),
    );
    for (const i of findPeaks(signal, height, Math.round(0.5 * seg.rate))) {
      const t = seg.start + i / seg.rate;
      if (!inTurn(t)) times.push(t);
    }
  }
  return {
    ok: true,
    sport,
    seconds,
    turns,
    pushes: { count: times.length, times },
  };
}
