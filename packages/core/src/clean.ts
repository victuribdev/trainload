import {
  type Activity,
  CHANNELS,
  type Channel,
  type ChannelQuality,
  type DataQuality,
  type Streams,
} from "./model.ts";
import type { RawActivity } from "./schema.ts";

export interface CleanOptions {
  /** Interpolate gaps up to this length. Default 10 s (covers smart recording). */
  readonly maxGapSeconds?: number;
  /** Plausible range per channel; anything outside is dropped as a spike. */
  readonly limits?: Partial<
    Record<Channel, readonly [min: number, max: number]>
  >;
}

export const DEFAULT_LIMITS: Record<Channel, readonly [number, number]> = {
  power: [0, 2500],
  heartRate: [25, 250],
  cadence: [0, 250],
  speed: [0, 40],
  altitude: [-500, 9000],
};

export interface CleanResult {
  readonly activity: Activity;
  readonly quality: DataQuality;
}

export function cleanActivity(
  raw: RawActivity,
  options: CleanOptions = {},
): CleanResult {
  const maxGap = options.maxGapSeconds ?? 10;
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const samples = [...raw.samples].sort((a, b) => a.t - b.t);
  const last = samples.at(-1);
  const durationSeconds = last === undefined ? 0 : Math.floor(last.t) + 1;

  const streams: Record<string, (number | null)[]> = {};
  const quality: Record<string, ChannelQuality> = {};

  for (const channel of CHANNELS) {
    const [min, max] = limits[channel];
    const grid: (number | null)[] = new Array(durationSeconds).fill(null);
    let seen = false;
    let spikesRemoved = 0;

    for (const sample of samples) {
      const value = sample[channel];
      if (value === null || value === undefined) continue;
      seen = true;
      if (value < min || value > max) {
        spikesRemoved++;
        continue;
      }
      grid[Math.floor(sample.t)] = value; // last reading in a second wins
    }

    if (!seen) continue;
    const secondsInterpolated = fillShortGaps(grid, maxGap);
    streams[channel] = grid;
    quality[channel] = {
      spikesRemoved,
      secondsInterpolated,
      secondsMissing: grid.filter((v) => v === null).length,
    };
  }

  return {
    activity: {
      sport: raw.sport,
      startTime: new Date(raw.startTime),
      durationSeconds,
      streams: streams as Streams,
    },
    quality: quality as DataQuality,
  };
}

/** Linear interpolation of interior gaps up to maxGap. Mutates grid, returns seconds filled. */
export function fillShortGaps(grid: (number | null)[], maxGap: number): number {
  let filled = 0;
  let prev = -1;
  for (let i = 0; i < grid.length; i++) {
    const value = grid[i];
    if (value === null || value === undefined) continue;
    const gap = i - prev - 1;
    if (prev >= 0 && gap > 0 && gap <= maxGap) {
      const from = grid[prev] as number;
      for (let k = 1; k <= gap; k++) {
        grid[prev + k] = from + ((value - from) * k) / (gap + 1);
      }
      filled += gap;
    }
    prev = i;
  }
  return filled;
}
