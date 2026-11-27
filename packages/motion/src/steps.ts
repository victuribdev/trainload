import {
  dominantPeriod,
  findPeaks,
  magnitude,
  movingAverage,
  percentile,
  type Segment,
} from "./signal.ts";

// Steps from accelerometer magnitude, so phone orientation doesn't matter.
// 1. Remove gravity and slow posture changes: subtract a 1 s average.
// 2. Smooth over 0.2 s (low-pass, ~3 Hz) to merge heel strike and push-off.
// 3. Peaks above max(0.6 m/s², 35% of the 95th percentile): relative to the
//    walk's own intensity, with a floor so standing still gives nothing.
// 4. Minimum spacing from the step period (autocorrelation), else 0.3 s.
// 5. Keep only bouts of 4+ steps, less than 1.5 s apart and at a steady
//    beat: one bump or random noise isn't a walk.

export interface StepResult {
  readonly count: number;
  readonly times: number[]; // seconds from the start of the recording
  readonly cadence: number | null; // steps per minute while walking
}

export interface StepOptions {
  readonly minPeak?: number; // m/s², default 0.6
  readonly minBout?: number; // steps, default 4
  readonly maxInterval?: number; // seconds, default 1.5
}

export function detectSteps(
  accel: readonly Segment[],
  options: StepOptions = {},
): StepResult {
  const minPeak = options.minPeak ?? 0.6;
  const minBout = options.minBout ?? 4;
  const maxInterval = options.maxInterval ?? 1.5;

  const peaks: number[] = [];
  for (const seg of accel) {
    const signal = stepSignal(seg);
    const height = Math.max(minPeak, 0.35 * percentile(signal, 0.95));
    const period = dominantPeriod(
      signal,
      Math.round(0.3 * seg.rate),
      Math.round(1.2 * seg.rate),
    );
    const spacing = period === null ? 0.3 * seg.rate : 0.6 * period;
    for (const i of findPeaks(signal, height, Math.round(spacing)))
      peaks.push(seg.start + i / seg.rate);
  }

  const times: number[] = [];
  let walking = 0;
  let intervals = 0;
  let bout: number[] = [];
  const close = () => {
    if (bout.length >= minBout && rhythmic(bout)) {
      times.push(...bout);
      walking += (bout.at(-1) as number) - (bout[0] as number);
      intervals += bout.length - 1;
    }
    bout = [];
  };
  for (const t of peaks) {
    if (bout.length > 0 && t - (bout.at(-1) as number) > maxInterval) close();
    bout.push(t);
  }
  close();

  return {
    count: times.length,
    times,
    cadence: walking > 0 ? (intervals / walking) * 60 : null,
  };
}

/**
 * Steps come at a steady beat (a few % variation); noise peaks don't.
 * Coefficient of variation of the intervals under 0.35.
 */
function rhythmic(bout: readonly number[]): boolean {
  const gaps = bout.slice(1).map((t, i) => t - (bout[i] as number));
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const sd = Math.sqrt(
    gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / gaps.length,
  );
  return sd / mean < 0.35;
}

/** Gravity-free, smoothed acceleration magnitude. */
export function stepSignal(seg: Segment): number[] {
  const m = magnitude(seg);
  const slow = movingAverage(m, seg.rate);
  const fast = m.map((x, i) => x - (slow[i] as number));
  return movingAverage(fast, Math.round(0.2 * seg.rate));
}
