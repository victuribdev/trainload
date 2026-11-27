import {
  Decoder,
  Encoder,
  type FileIdMesg,
  Profile,
  type RecordMesg,
  type SessionMesg,
  Stream,
} from "@garmin/fitsdk";
import {
  type CleanOptions,
  type ParseResult,
  parseActivity,
  type Sport,
} from "@trainload/core";

const SPORT_MAP: Record<string, Sport> = {
  cycling: "cycling",
  eBiking: "cycling",
  running: "running",
  walking: "walking",
  hiking: "walking",
  tennis: "tennis",
};

/** Decode a .FIT file (Garmin SDK) and run it through parseActivity. */
export function readFit(
  bytes: Uint8Array,
  options?: CleanOptions,
): ParseResult {
  const stream = Stream.fromByteArray(Array.from(bytes));
  if (!Decoder.isFIT(stream)) {
    return { ok: false, error: "not a FIT file" };
  }
  const { messages, errors } = new Decoder(stream).read({
    convertDateTimesToDates: true,
  });
  const records = messages.recordMesgs ?? [];
  if (records.length === 0) {
    const detail = errors.length > 0 ? `: ${errors[0]?.message}` : "";
    return { ok: false, error: `FIT file has no records${detail}` };
  }

  const firstTime = toMillis(records[0]?.timestamp);
  const session = messages.sessionMesgs?.[0];
  const samples = records.flatMap((r) => {
    const time = toMillis(r.timestamp);
    if (time === undefined || firstTime === undefined) return [];
    return [
      {
        t: (time - firstTime) / 1000,
        power: r.power ?? null,
        heartRate: r.heartRate ?? null,
        cadence: r.cadence ?? null,
        speed: r.enhancedSpeed ?? r.speed ?? null,
        altitude: r.enhancedAltitude ?? r.altitude ?? null,
      },
    ];
  });

  return parseActivity(
    {
      sport: SPORT_MAP[String(session?.sport ?? "")] ?? "other",
      startTime: toMillis(session?.startTime) ?? firstTime ?? 0,
      samples,
    },
    options,
  );
}

function toMillis(value: unknown): number | undefined {
  if (value instanceof Date) return value.getTime();
  return typeof value === "number" ? value : undefined;
}

function mesgNum(name: "FILE_ID" | "RECORD" | "SESSION"): number {
  const num = Profile.MesgNum[name];
  if (num === undefined) throw new Error(`unknown FIT message ${name}`);
  return num;
}

export interface WriteFitOptions {
  readonly startTime: number;
  readonly sport?: "cycling" | "running" | "walking" | "tennis";
  readonly heartRate?: readonly (number | null)[];
}

/** Minimal .FIT writer for test fixtures and the demo command. Pass [] as power for HR-only files. */
export function writeFitRide(
  power: readonly (number | null)[],
  options: WriteFitOptions,
): Uint8Array {
  const encoder = new Encoder();
  const start = new Date(options.startTime);
  const length = Math.max(power.length, options.heartRate?.length ?? 0);
  const fileId: FileIdMesg = {
    manufacturer: "development",
    product: 1,
    timeCreated: start,
    type: "activity",
  };
  encoder.onMesg(mesgNum("FILE_ID"), fileId);
  for (let i = 0; i < length; i++) {
    const watts = power[i];
    const heartRate = options.heartRate?.[i];
    const record: RecordMesg = {
      timestamp: new Date(options.startTime + i * 1000),
      ...(watts === null || watts === undefined
        ? {}
        : { power: Math.round(watts) }),
      ...(heartRate === null || heartRate === undefined ? {} : { heartRate }),
    };
    encoder.onMesg(mesgNum("RECORD"), record);
  }
  const session: SessionMesg = {
    timestamp: new Date(options.startTime + length * 1000),
    startTime: start,
    sport: options.sport ?? "cycling",
    totalElapsedTime: length,
    totalTimerTime: length,
  };
  encoder.onMesg(mesgNum("SESSION"), session);
  return encoder.close();
}
