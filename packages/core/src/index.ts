import { Result } from "effect";
import { type CleanOptions, type CleanResult, cleanActivity } from "./clean.ts";
import { decodeRawActivity } from "./schema.ts";

export * from "./clean.ts";
export * from "./day.ts";
export * from "./model.ts";
export * from "./schema.ts";

export type ParseResult =
  | ({ readonly ok: true } & CleanResult)
  | { readonly ok: false; readonly error: string };

/** Validate unknown input and clean it into the 1 Hz model. */
export function parseActivity(
  input: unknown,
  options?: CleanOptions,
): ParseResult {
  const decoded = decodeRawActivity(input);
  if (Result.isFailure(decoded)) {
    return { ok: false, error: String(decoded.failure) };
  }
  return { ok: true, ...cleanActivity(decoded.success, options) };
}
