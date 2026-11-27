/**
 * The activity model: one shape for every data source and every sport.
 *
 * Every stream is sampled at 1 Hz, so index `i` is second `i` from the start.
 * A `null` sample means "no valid reading for that second" (sensor dropout,
 * pause, or a spike that was removed). It is never the same as zero:
 * zero watts is coasting, `null` is "we don't know".
 */

export const SPORTS = [
  "cycling",
  "running",
  "walking",
  "tennis",
  "surfskate",
  "other",
] as const;
export type Sport = (typeof SPORTS)[number];

export const CHANNELS = [
  "power",
  "heartRate",
  "cadence",
  "speed",
  "altitude",
] as const;
export type Channel = (typeof CHANNELS)[number];

/** Units: power W, heartRate bpm, cadence rpm/spm, speed m/s, altitude m. */
export type Stream = ReadonlyArray<number | null>;

export type Streams = Partial<Record<Channel, Stream>>;

export interface Activity {
  readonly sport: Sport;
  readonly startTime: Date;
  /** Length of every stream, in seconds. */
  readonly durationSeconds: number;
  /** Only channels that had at least one valid reading are present. */
  readonly streams: Streams;
}

/** What the cleaning step did to one channel. */
export interface ChannelQuality {
  /** Readings outside the plausible range, dropped as sensor spikes. */
  readonly spikesRemoved: number;
  /** Seconds filled by linear interpolation (short dropouts). */
  readonly secondsInterpolated: number;
  /** Seconds left as `null` (pauses or dropouts too long to guess). */
  readonly secondsMissing: number;
}

export type DataQuality = Partial<Record<Channel, ChannelQuality>>;
