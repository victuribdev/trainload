import {
  interpolateAt,
  movingAverage,
  type Samples,
  type Segment,
} from "./signal.ts";

// Turns from the gyroscope. What matters is rotation around the vertical
// (yaw), whatever way the phone sits in the pocket. Gravity tells where
// vertical is: the accelerometer averaged over 4 s points up. Yaw is the
// gyroscope projected on that direction; positive is counter-clockwise seen
// from above, so a left turn.
// Without gravity in the data, the gyroscope axis with the most variance is
// used instead and the direction is unknown.

export type Direction = "left" | "right" | "unknown";

export interface Turn {
  readonly start: number; // seconds from the start of the recording
  readonly end: number;
  readonly direction: Direction;
  readonly angleDegrees: number;
  readonly peakRate: number; // rad/s
}

export interface TurnResult {
  readonly count: number;
  readonly turns: Turn[];
  readonly perMinute: number | null; // carving rhythm
  readonly yawFrom: "gravity" | "largest-axis";
}

export interface TurnOptions {
  readonly minRate?: number; // rad/s, default 0.6 (~35°/s)
  readonly minAngle?: number; // degrees, default 20
  readonly minSeconds?: number; // default 0.3
}

export function detectTurns(
  accel: readonly Segment[],
  gyro: Samples,
  hasGravity: boolean,
  options: TurnOptions = {},
): TurnResult {
  const minRate = options.minRate ?? 0.6;
  const minAngle = options.minAngle ?? 20;
  const minSeconds = options.minSeconds ?? 0.3;

  const turns: Turn[] = [];
  for (const seg of accel) {
    const times = seg.x.map((_, i) => seg.start + i / seg.rate);
    const yaw = movingAverage(
      yawRate(seg, interpolateAt(gyro, times), hasGravity),
      Math.round(0.3 * seg.rate),
    );

    let from = -1;
    const close = (to: number) => {
      const part = yaw.slice(from, to);
      const angle =
        (part.reduce((a, b) => a + b, 0) / seg.rate) * (180 / Math.PI);
      const seconds = (to - from) / seg.rate;
      if (seconds >= minSeconds && Math.abs(angle) >= minAngle) {
        turns.push({
          start: times[from] as number,
          end: times[to - 1] as number,
          direction: !hasGravity ? "unknown" : angle > 0 ? "left" : "right",
          angleDegrees: Math.abs(angle),
          peakRate: Math.max(...part.map(Math.abs)),
        });
      }
      from = -1;
    };
    for (let i = 0; i < yaw.length; i++) {
      const w = yaw[i] as number;
      const turning = Math.abs(w) > minRate;
      const sameSign =
        from >= 0 && Math.sign(w) === Math.sign(yaw[from] as number);
      if (from >= 0 && !(turning && sameSign)) close(i);
      if (turning && from < 0) from = i;
    }
    if (from >= 0) close(yaw.length);
  }

  const first = turns[0];
  const last = turns.at(-1);
  const span = first && last ? last.end - first.start : 0;
  return {
    count: turns.length,
    turns,
    perMinute:
      turns.length >= 2 && span > 0 ? (turns.length / span) * 60 : null,
    yawFrom: hasGravity ? "gravity" : "largest-axis",
  };
}

function yawRate(
  seg: Segment,
  gyro: { x: number[]; y: number[]; z: number[] },
  hasGravity: boolean,
): number[] {
  const clean = (v: number[]) => v.map((x) => (Number.isNaN(x) ? 0 : x));
  const g = { x: clean(gyro.x), y: clean(gyro.y), z: clean(gyro.z) };
  if (!hasGravity) {
    const axes = [g.x, g.y, g.z];
    const variance = axes.map((v) => {
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      return v.reduce((a, x) => a + (x - mean) ** 2, 0);
    });
    return axes[variance.indexOf(Math.max(...variance))] as number[];
  }
  const width = 4 * seg.rate;
  const up = {
    x: movingAverage(seg.x, width),
    y: movingAverage(seg.y, width),
    z: movingAverage(seg.z, width),
  };
  return g.x.map((gx, i) => {
    const ux = up.x[i] as number;
    const uy = up.y[i] as number;
    const uz = up.z[i] as number;
    const norm = Math.hypot(ux, uy, uz) || 1;
    return (gx * ux + (g.y[i] as number) * uy + (g.z[i] as number) * uz) / norm;
  });
}
