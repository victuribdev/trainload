import type { CurvePoint } from "./curve.ts";

/**
 * Two-parameter Critical Power model (Monod & Scherrer; Jones et al.):
 *
 *     work = CP · t + W′
 *
 * For a maximal effort of duration t, the work done (watts × seconds) grows
 * linearly with t. The slope is Critical Power (W): the highest power that can
 * be sustained from aerobic metabolism. The intercept is W′ (J): a fixed
 * amount of work available above CP. A straight-line fit (least squares) over
 * maximal efforts between ~3 and ~20 minutes gives both.
 */
export interface CriticalPowerFit {
  /** Critical Power, watts. */
  readonly cp: number;
  /** W′, joules. */
  readonly wPrime: number;
  /** Goodness of fit, 0..1. Close to 1 means the points sit on a line. */
  readonly r2: number;
  /** The curve points used for the fit. */
  readonly points: readonly CurvePoint[];
}

export type CriticalPowerResult =
  | ({ readonly ok: true } & CriticalPowerFit)
  | { readonly ok: false; readonly reason: string };

export interface FitOptions {
  /** Shortest effort used. Below ~2–3 min, anaerobic power dominates. Default 180 s. */
  readonly minSeconds?: number;
  /** Longest effort used. Above ~20 min the model overestimates. Default 1200 s. */
  readonly maxSeconds?: number;
  /**
   * Plausible W′ range in joules. Default 2–60 kJ. A steady ride fits a line
   * almost perfectly with W′ near zero: mathematically fine, physiologically
   * meaningless (no maximal efforts in it), so it's rejected.
   */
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

  // Least squares on (x = t, y = work = watts · t).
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
      reason: `fit is not physiological (CP ${cp.toFixed(0)} W, W′ ${wPrime.toFixed(0)} J, expected W′ between ${minW} and ${maxW} J): the efforts were probably not maximal`,
    };
  }
  return { ok: true, cp, wPrime, r2, points };
}
