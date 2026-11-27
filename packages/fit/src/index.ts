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

/** FIT sport names → trainload sports. Anything else becomes "other". */
const SPORT_MAP: Record<string, Sport> = {
  cycling: "cycling",
  eBiking: "cycling",
  running: "running",
  walking: "walking",
  hiking: "walking",
  tennis: "tennis",
};

/**
 * Read a .FIT activity file into the trainload model.
 *
 * The Garmin SDK does the binary decoding. This function only maps FIT
 * "record" messages (one per recorded second, roughly) to raw samples and
 * hands them to `parseActivity`, which validates and cleans them like any
 * other source.
 */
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

/** The SDK types message numbers as optional; they always exist in the profile. */
function mesgNum(name: "FILE_ID" | "RECORD" | "SESSION"): number {
  const num = Profile.MesgNum[name];
  if (num === undefined) throw new Error(`unknown FIT message ${name}`);
  return num;
}

export interface EncodeRideOptions {
  /** Start of the ride, epoch ms. */
  readonly startTime: number;
  readonly heartRate?: readonly number[];
}

/**
 * Write a 1 Hz power stream as a minimal .FIT activity file.
 * Used for test fixtures and demos (e.g. a synthetic athlete you can open in
 * any FIT viewer), not as a full activity writer.
 */
export function writeFitRide(
  power: readonly number[],
  options: EncodeRideOptions,
): Uint8Array {
  const encoder = new Encoder();
  const start = new Date(options.startTime);
  const fileId: FileIdMesg = {
    manufacturer: "development",
    product: 1,
    timeCreated: start,
    type: "activity",
  };
  encoder.onMesg(mesgNum("FILE_ID"), fileId);
  power.forEach((watts, i) => {
    const heartRate = options.heartRate?.[i];
    const record: RecordMesg = {
      timestamp: new Date(options.startTime + i * 1000),
      power: Math.round(watts),
      ...(heartRate === undefined ? {} : { heartRate }),
    };
    encoder.onMesg(mesgNum("RECORD"), record);
  });
  const session: SessionMesg = {
    timestamp: new Date(options.startTime + power.length * 1000),
    startTime: start,
    sport: "cycling",
    totalElapsedTime: power.length,
    totalTimerTime: power.length,
  };
  encoder.onMesg(mesgNum("SESSION"), session);
  return encoder.close();
}
