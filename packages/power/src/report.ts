import type { Activity, DataQuality } from "@trainload/core";
import { fitCriticalPower } from "./criticalPower.ts";
import { type CurvePoint, powerCurve } from "./curve.ts";
import { detectEfforts } from "./efforts.ts";
import { wPrimeBalance } from "./wPrimeBalance.ts";

export interface RideReport {
  readonly sport: string;
  readonly startTime: string;
  readonly durationSeconds: number;
  readonly quality: DataQuality;
  readonly curve: readonly CurvePoint[];
  readonly model:
    | {
        readonly source: "given" | "fitted";
        readonly cp: number;
        readonly wPrime: number;
        readonly r2?: number;
      }
    | { readonly source: "none"; readonly reason: string };
  readonly minWPrimeBalance?: {
    readonly joules: number;
    readonly second: number;
  };
  readonly efforts?: ReturnType<typeof detectEfforts>;
}

/** Everything trainload knows about one ride; used by the CLI and the MCP server. */
export function analyzeRide(
  activity: Activity,
  quality: DataQuality,
  given: { cp?: number | undefined; wPrime?: number | undefined },
): RideReport {
  const power = activity.streams.power;
  const base = {
    sport: activity.sport,
    startTime: activity.startTime.toISOString(),
    durationSeconds: activity.durationSeconds,
    quality,
  };
  if (power === undefined) {
    return {
      ...base,
      curve: [],
      model: { source: "none", reason: "this activity has no power data" },
    };
  }

  const curve = powerCurve(power);
  let model: RideReport["model"];
  if (given.cp !== undefined && given.wPrime !== undefined) {
    model = { source: "given", cp: given.cp, wPrime: given.wPrime };
  } else {
    const fit = fitCriticalPower(curve);
    model = fit.ok
      ? { source: "fitted", cp: fit.cp, wPrime: fit.wPrime, r2: fit.r2 }
      : { source: "none", reason: fit.reason };
  }
  if (model.source === "none") return { ...base, curve, model };

  const balance = wPrimeBalance(power, model.cp, model.wPrime);
  let second = 0;
  balance.forEach((b, i) => {
    if (b < (balance[second] ?? Number.POSITIVE_INFINITY)) second = i;
  });
  return {
    ...base,
    curve,
    model,
    minWPrimeBalance: { joules: balance[second] ?? model.wPrime, second },
    efforts: detectEfforts(power, { thresholdWatts: model.cp }),
  };
}
