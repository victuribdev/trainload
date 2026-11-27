import type { CurvePoint } from "./curve.ts";

// Two-parameter model: work = CP · t + W′, fitted on maximal efforts of 3–20 min.

export interface CriticalPowerFit {
  readonly cp: number; // W
  readonly wPrime: number; // J
  readonly r2: number;
  readonly points: readonly CurvePoint[];
}

export type CriticalPowerResult =
  | ({ readonly ok: true } & CriticalPowerFit)
  | { readonly ok: false; readonly reason: string };

export interface FitOptions {
  readonly minSeconds?: number; // default 180
  readonly maxSeconds?: number; // default 1200
  /** Plausible W′ in J, default [2000, 60000]. A steady ride gives W′ ≈ 0 and is rejected. */
  readonly wPrimeRange?: readonly [min: number, max: number];
}

export function fitCriticalPower(
  curve: readonly CurvePoint[],
  options: FitOptions = {},
): CriticalPowerResult {
  const min = options.minSeconds ?? 180;
  const max = options.maxSeconds ?? 1200;
  const points = curve.filter((p) => p.seconds >= min && p.seconds <= max);

  if (points.length < 3) {
    return {
      ok: false,
      reason: `need at least 3 efforts between ${min} and ${max} s, got ${points.length}`,
    };
  }

  // Least squares on (t, work).
  const xs = points.map((p) => p.seconds);
  const ys = points.map((p) => p.watts * p.seconds);
  const n = points.length;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] ?? 0) - meanX;
    const dy = (ys[i] ?? 0) - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  const cp = sxy / sxx;
  const wPrime = meanY - cp * meanX;
  const r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);

  const [minW, maxW] = options.wPrimeRange ?? [2_000, 60_000];
  if (cp <= 0 || wPrime < minW || wPrime > maxW) {
    return {
      ok: false,
      reason: `fit is not physiological (CP ${cp.toFixed(0)} W, W′ ${wPrime.toFixed(0)} J): the efforts were probably not maximal`,
    };
  }
  return { ok: true, cp, wPrime, r2, points };
}
