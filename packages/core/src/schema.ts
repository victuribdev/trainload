import { Schema } from "effect";
import { SPORTS } from "./model.ts";

// Input from any source is decoded once here; the rest of the code trusts the types.

const Reading = Schema.optionalKey(Schema.NullOr(Schema.Finite));

export const RawSample = Schema.Struct({
  t: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)), // seconds from start
  power: Reading,
  heartRate: Reading,
  cadence: Reading,
  speed: Reading,
  altitude: Reading,
});
export type RawSample = typeof RawSample.Type;

export const RawActivity = Schema.Struct({
  sport: Schema.Literals(SPORTS),
  startTime: Schema.Finite, // epoch ms
  samples: Schema.Array(RawSample),
});
export type RawActivity = typeof RawActivity.Type;

export const decodeRawActivity = Schema.decodeUnknownResult(RawActivity);
