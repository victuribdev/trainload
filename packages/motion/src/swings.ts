import {
  dynamicMagnitude,
  findPeaks,
  interpolateAt,
  magnitude,
  movingAverage,
  type Samples,
  type Segment,
} from "./signal.ts";

// Tennis swings, for a sensor on the wrist or forearm (watch, or phone in an
// armband). A swing is a short burst of rotation: gyroscope magnitude above
// 7 rad/s (~400°/s). Running between points stays well under that. Without a
// gyroscope, falls back to acceleration above 20 m/s² once gravity is removed.
// In a pocket the signal is mostly hip rotation and this won't work well.
// No forehand/backhand yet: that needs labelled recordings.

export interface Swing {
  readonly time: number; // seconds from the start of the recording
  readonly peak: number; // rad/s for gyro, m/s² for accel
}

export interface SwingResult {
  readonly count: number;
  readonly swings: Swing[];
  readonly signal: "gyro" | "accel";
}

export interface SwingOptions {
  readonly minGyro?: number; // rad/s, default 7
  readonly minAccel?: number; // m/s², default 20
  readonly minSeconds?: number; // between swings, default 1
}

export function detectSwings(
  accel: readonly Segment[],
  gyro?: Samples,
  options: SwingOptions = {},
): SwingResult {
  const swings: Swing[] = [];
  for (const seg of accel) {
    const times = seg.x.map((_, i) => seg.start + i / seg.rate);
    const raw =
      gyro === undefined
        ? dynamicMagnitude(seg)
        : magnitude(interpolateAt(gyro, times)).map((x) =>
            Number.isNaN(x) ? 0 : x,
          );
    const signal = movingAverage(raw, Math.round(0.04 * seg.rate));
    const height =
      gyro === undefined ? (options.minAccel ?? 20) : (options.minGyro ?? 7);
    const spacing = Math.round((options.minSeconds ?? 1) * seg.rate);
    for (const i of findPeaks(signal, height, spacing)) {
      swings.push({
        time: times[i] as number,
        peak: Math.max(...raw.slice(Math.max(0, i - 2), i + 3)),
      });
    }
  }
  return {
    count: swings.length,
    swings,
    signal: gyro === undefined ? "accel" : "gyro",
  };
}
