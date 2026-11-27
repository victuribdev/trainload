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

// One value per second. null = not measured (not the same as 0).
// Units: W, bpm, rpm, m/s, m.
export type Stream = ReadonlyArray<number | null>;
export type Streams = Partial<Record<Channel, Stream>>;

export interface Activity {
  readonly sport: Sport;
  readonly startTime: Date;
  readonly durationSeconds: number;
  readonly streams: Streams;
}

export interface ChannelQuality {
  readonly spikesRemoved: number;
  readonly secondsInterpolated: number;
  readonly secondsMissing: number;
}

export type DataQuality = Partial<Record<Channel, ChannelQuality>>;
