import {
  type Activity,
  CHANNELS,
  type Channel,
  type ChannelQuality,
  type DataQuality,
  type Streams,
} from "./model.ts";
import type { RawActivity, RawSample } from "./schema.ts";

export interface CleanOptions {
  /**
   * Gaps up to this many seconds are filled by linear interpolation.
   * Longer gaps stay `null`: guessing 2 minutes of power would invent data.
   */
  readonly maxGapSeconds?: number;
  /** Plausible range per channel. Readings outside it are treated as spikes. */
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

/**
 * 10 s covers "smart recording" (devices that log every 1–10 s and only when
 * something changes). Real stops last longer and stay as gaps.
 */
const DEFAULT_MAX_GAP_SECONDS = 10;

export interface CleanResult {
  readonly activity: Activity;
  readonly quality: DataQuality;
}

/**
 * Turn irregular raw samples into the 1 Hz activity model:
 * 1. place each reading on its second (the last one wins if two share it),
 * 2. drop readings outside the plausible range (spikes),
 * 3. interpolate short gaps, keep long ones as `null`.
 */
export function cleanActivity(
  raw: RawActivity,
  options: CleanOptions = {},
): CleanResult {
  const maxGap = options.maxGapSeconds ?? DEFAULT_MAX_GAP_SECONDS;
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
      const value = readingOf(sample, channel);
      if (value === null || value === undefined) continue;
      seen = true;
      if (value < min || value > max) {
        spikesRemoved++;
        continue;
      }
      grid[Math.floor(sample.t)] = value;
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

function readingOf(sample: RawSample, channel: Channel) {
  return sample[channel];
}

/**
 * Linear interpolation across interior gaps of at most `maxGap` seconds.
 * Mutates `grid` and returns how many seconds it filled.
 * Leading and trailing gaps are never filled: there is no value on one side.
 */
export function fillShortGaps(grid: (number | null)[], maxGap: number): number {
  let filled = 0;
  let prev = -1; // index of the last known value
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
