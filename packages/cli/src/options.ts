import type { HeartRateProfile } from "@trainload/hr";

export interface Values {
  cp?: string | undefined;
  wprime?: string | undefined;
  "rest-hr"?: string | undefined;
  "max-hr"?: string | undefined;
  sex?: string | undefined;
  days?: string | undefined;
  gyro?: string | undefined;
  units?: string | undefined;
  date?: string | undefined;
  health?: string | undefined;
  watch?: string | undefined;
  "utc-offset"?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  out?: string | undefined;
  seed?: string | undefined;
  json?: boolean | undefined;
  help?: boolean | undefined;
}

export function numberOption(
  value: string | undefined,
  fallback: number,
): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Expected a positive number, got "${value}".`);
  }
  return n;
}

/** --rest-hr, --max-hr and --sex together, or nothing. */
export function heartRateProfile(values: Values): HeartRateProfile | undefined {
  const given = [values["rest-hr"], values["max-hr"], values.sex];
  if (given.every((v) => v === undefined)) return undefined;
  if (given.some((v) => v === undefined)) {
    throw new Error("Heart rate needs all of --rest-hr, --max-hr and --sex.");
  }
  if (values.sex !== "male" && values.sex !== "female") {
    throw new Error(`--sex must be "male" or "female", got "${values.sex}".`);
  }
  const restHr = numberOption(values["rest-hr"], 0);
  const maxHr = numberOption(values["max-hr"], 0);
  if (maxHr <= restHr) throw new Error("--max-hr must be above --rest-hr.");
  return { restHr, maxHr, sex: values.sex };
}
