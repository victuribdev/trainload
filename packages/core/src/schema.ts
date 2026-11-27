import { Schema } from "effect";
import { SPORTS } from "./model.ts";

/**
 * The boundary: whatever a source produces (a parsed .FIT file, a BLE packet
 * log, JSON from somewhere) is decoded here, once. Code past this point
 * trusts the types and never validates again.
 */

const Reading = Schema.optionalKey(Schema.NullOr(Schema.Finite));

export const RawSample = Schema.Struct({
  /** Seconds since the start of the activity. */
  t: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  power: Reading,
  heartRate: Reading,
  cadence: Reading,
  speed: Reading,
  altitude: Reading,
});
export type RawSample = typeof RawSample.Type;

export const RawActivity = Schema.Struct({
  sport: Schema.Literals(SPORTS),
  /** Epoch milliseconds. */
  startTime: Schema.Finite,
  samples: Schema.Array(RawSample),
});
export type RawActivity = typeof RawActivity.Type;

/** Decode unknown input. Returns a Result: success or a SchemaError saying what and where. */
export const decodeRawActivity = Schema.decodeUnknownResult(RawActivity);
