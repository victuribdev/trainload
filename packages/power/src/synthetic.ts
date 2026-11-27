/**
 * Synthetic athletes: rides generated from a known CP and W′.
 *
 * This is the test oracle. With a real file nobody knows the athlete's true
 * CP, so a result of "287 W" can't be called right or wrong. Here we build the
 * ride from the model, so the engine must give the numbers back.
 */

export interface SyntheticAthlete {
  /** Critical Power, watts. */
  readonly cp: number;
  /** W′, joules. */
  readonly wPrime: number;
}

export interface SyntheticRideOptions {
  /** Maximal efforts to include, in seconds. Default: 3, 5, 8, 10, 12, 15, 20 min. */
  readonly efforts?: readonly number[];
  /**
   * Easy riding between efforts, in seconds. Default 1200: at 50% of CP,
   * W′ balance needs ~7 time constants (~15–20 min) to refill completely.
   * Shorter recoveries make the next effort start with W′ not full, and the
   * balance dips below zero even though CP and W′ are exactly right.
   */
  readonly recoverySeconds?: number;
  /** Standard deviation of per-second noise, watts. Default 0. */
  readonly noiseWatts?: number;
  /** Seed for the noise, so every run is identical. */
  readonly seed?: number;
}

/**
 * Warm-up, then each effort held at exactly the power the model says can be
 * held for that long (P = CP + W′/t, the time-to-exhaustion curve), with easy
 * riding at 50% of CP in between.
 */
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

/** Small seeded PRNG: same seed, same numbers, on any machine. */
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

/** Standard normal samples from a uniform source (Box–Muller). */
function gaussian(uniform: () => number): () => number {
  return () => {
    const u = 1 - uniform();
    const v = uniform();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
}
