import { magnitude, percentile, type Samples } from "./signal.ts";

export const G = 9.80665;

export type AccelUnits = "g" | "m/s2";

/**
 * Accelerometer units, guessed from gravity: a median magnitude near 1 means g,
 * near 9.8 means m/s². Null when gravity was removed (user acceleration only),
 * because then the scale can't be told apart and has to be given.
 */
export function detectUnits(accel: Samples): AccelUnits | null {
  const m = percentile(
    magnitude({ x: [...accel.x], y: [...accel.y], z: [...accel.z] }),
    0.5,
  );
  if (m > 0.7 && m < 1.3) return "g";
  if (m > 7 && m < 12.5) return "m/s2";
  return null;
}

export function toMetersPerSecond2(accel: Samples, units: AccelUnits): Samples {
  if (units === "m/s2") return accel;
  const scale = (v: readonly number[]) => v.map((x) => x * G);
  return {
    t: accel.t,
    x: scale(accel.x),
    y: scale(accel.y),
    z: scale(accel.z),
  };
}
