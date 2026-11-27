// Synthetic rides built from a known CP and W′, used as a test oracle:
// each effort is held at P = CP + W′/t, with easy riding (50% CP) in between.

export interface SyntheticAthlete {
  readonly cp: number;
  readonly wPrime: number;
}

export interface SyntheticRideOptions {
  readonly efforts?: readonly number[]; // seconds, default 3–20 min
  readonly recoverySeconds?: number; // default 1200, enough for W′ to refill
  readonly noiseWatts?: number; // std dev, default 0
  readonly seed?: number;
}

export function syntheticRide(
  athlete: SyntheticAthlete,
  options: SyntheticRideOptions = {},
): number[] {
  const efforts = options.efforts ?? [180, 300, 480, 600, 720, 900, 1200];
  const recovery = options.recoverySeconds ?? 1200;
  const noise = options.noiseWatts ?? 0;
  const random = gaussian(mulberry32(options.seed ?? 1));
  const easy = athlete.cp * 0.5;

  const ride: number[] = [];
  const hold = (watts: number, seconds: number) => {
    for (let s = 0; s < seconds; s++) {
      ride.push(Math.max(0, watts + noise * random()));
    }
  };

  hold(athlete.cp * 0.6, 900); // warm-up
  for (const seconds of efforts) {
    hold(athlete.cp + athlete.wPrime / seconds, seconds);
    hold(easy, recovery);
  }
  return ride;
}

/** Seeded PRNG, same sequence on every machine. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Box–Muller
function gaussian(uniform: () => number): () => number {
  return () => {
    const u = 1 - uniform();
    const v = uniform();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
}
