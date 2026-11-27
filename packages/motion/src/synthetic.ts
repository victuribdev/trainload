import type { Samples } from "./signal.ts";
import { G } from "./units.ts";

// Synthetic recordings with a known answer, for tests. Each one puts the
// phone in a random orientation, samples at an irregular rate and adds sensor
// noise, so the detectors can't lean on any of that. The shapes and ranges
// here are picked independently of the detector thresholds.

export interface Recording {
  readonly accel: Samples; // m/s², gravity included
  readonly gyro: Samples; // rad/s
}

export interface SyntheticOptions {
  readonly seed?: number;
  readonly rate?: number; // Hz, default 100
  readonly jitter?: number; // fraction of the sample period, default 0.2
  readonly accelNoise?: number; // m/s², default 0.3
  readonly gyroNoise?: number; // rad/s, default 0.03
}

type V3 = [number, number, number];
interface World {
  readonly accel: V3; // m/s², world frame, z up, gravity not included
  readonly gyro: V3; // rad/s, world frame
}

export function syntheticWalk(
  options: SyntheticOptions & { readonly seconds?: number } = {},
): Recording & { readonly steps: number } {
  const random = mulberry32(options.seed ?? 1);
  const seconds = options.seconds ?? 60;
  const still = 5;
  const period = 1 / (1.6 + 0.5 * random()); // 96–126 steps/min
  const amplitude = 1.5 + 2.5 * random();
  const gauss = gaussian(random);

  const bounds = [still];
  while ((bounds.at(-1) as number) + period * 1.2 < seconds - still) {
    bounds.push((bounds.at(-1) as number) + period * (1 + 0.05 * gauss()));
  }
  const steps = bounds.length - 1;

  const world = (t: number): World => {
    let k = 0;
    while (k < steps && (bounds[k + 1] as number) <= t) k++;
    const a = bounds[k] as number;
    const b = bounds[k + 1];
    if (t < still || b === undefined)
      return { accel: [0, 0, 0], gyro: [0, 0, 0] };
    const phase = (t - a) / (b - a);
    const p = 2 * Math.PI * phase;
    const vertical = amplitude * (Math.sin(p) + 0.3 * Math.sin(2 * p + 0.5));
    const sway = 0.4 * amplitude * Math.sin(Math.PI * (k + phase));
    const forward = 0.3 * amplitude * Math.sin(p + 1);
    return {
      accel: [sway, forward, vertical],
      gyro: [0, 0, 0.2 * Math.sin(Math.PI * (k + phase))],
    };
  };
  return { ...record(seconds, world, random, options), steps };
}

export function syntheticStill(
  options: SyntheticOptions & {
    readonly seconds?: number;
    readonly bump?: boolean;
  } = {},
): Recording {
  const random = mulberry32(options.seed ?? 1);
  const seconds = options.seconds ?? 30;
  const world = (t: number): World => {
    const sway = 0.1 * Math.sin(2 * Math.PI * 0.3 * t);
    const bump = options.bump
      ? 4 * Math.exp(-(((t - seconds / 2) / 0.1) ** 2))
      : 0;
    return { accel: [sway, 0, bump], gyro: [0, 0, 0] };
  };
  return record(seconds, world, random, options);
}

export interface SkateTruth {
  readonly pushes: number;
  readonly turns: ("left" | "right")[];
}

/** Pushing in a straight line, a glide, then carving S-turns. */
export function syntheticSkate(
  options: SyntheticOptions & { readonly carve?: boolean } = {},
): Recording & SkateTruth {
  const random = mulberry32(options.seed ?? 1);
  const pushes = 5 + Math.floor(6 * random());
  const turnCount = options.carve === false ? 0 : 8 + Math.floor(9 * random());
  const speed = 2 + 3 * random(); // m/s
  const rate = 1.5 + random(); // peak turn rate, rad/s
  const freq = 0.3 + 0.3 * random(); // carving cycles per second
  const pushTimes: number[] = [2];
  for (let i = 1; i < pushes; i++)
    pushTimes.push((pushTimes.at(-1) as number) + 1 + 0.4 * random());
  const carveStart = (pushTimes.at(-1) as number) + 3;
  const carveEnd = carveStart + turnCount / (2 * freq);
  const seconds = carveEnd + 3;

  const world = (t: number): World => {
    const wobble = 0.15 * Math.sin(2 * Math.PI * 0.7 * t);
    let accel: V3 = [0, 0, 0];
    for (const p of pushTimes) {
      const pulse = Math.exp(-(((t - p) / 0.12) ** 2));
      accel = [accel[0], accel[1] + 2.5 * pulse, accel[2] + 0.8 * pulse];
    }
    if (t < carveStart || t >= carveEnd) {
      return { accel, gyro: [0, 0, wobble] };
    }
    const tau = t - carveStart;
    const w = 2 * Math.PI * freq;
    const yaw = rate * Math.sin(w * tau);
    const heading = (rate / w) * (1 - Math.cos(w * tau));
    const lateral = speed * yaw; // centripetal
    accel = [
      accel[0] - lateral * Math.sin(heading),
      accel[1] + lateral * Math.cos(heading),
      accel[2],
    ];
    return { accel, gyro: [0, 0, yaw + wobble] };
  };
  const turns = Array.from({ length: turnCount }, (_, i) =>
    i % 2 === 0 ? ("left" as const) : ("right" as const),
  );
  return { ...record(seconds, world, random, options), pushes, turns };
}

/** Sensor on the wrist: arm movement between points, then short swings. */
export function syntheticTennis(
  options: SyntheticOptions & { readonly swings?: boolean } = {},
): Recording & { readonly swings: number } {
  const random = mulberry32(options.seed ?? 1);
  const count = options.swings === false ? 0 : 6 + Math.floor(7 * random());
  const arm = 1.5 + 2.5 * random(); // rad/s, jogging between points
  const times: number[] = [3];
  for (let i = 1; i < count; i++)
    times.push((times.at(-1) as number) + 2.5 + 3.5 * random());
  const swings = times.slice(0, count).map((time) => ({
    time,
    peak: 10 + 15 * random(),
    axis: unit([random() - 0.5, random() - 0.5, random() - 0.5]),
    force: 30 + 30 * random(),
  }));
  const seconds = (times.at(-1) as number) + 3;

  const world = (t: number): World => {
    const gyro: V3 = [
      arm * Math.sin(2 * Math.PI * 0.8 * t),
      0.5 * arm * Math.cos(2 * Math.PI * 0.5 * t),
      0,
    ];
    const accel: V3 = [4 * Math.sin(2 * Math.PI * 0.8 * t), 0, 0];
    for (const s of swings) {
      const pulse = Math.exp(-(((t - s.time) / 0.07) ** 2));
      for (let i = 0; i < 3; i++) {
        gyro[i] = (gyro[i] as number) + s.peak * pulse * (s.axis[i] as number);
      }
      accel[1] += s.force * pulse;
    }
    return { accel, gyro };
  };
  return { ...record(seconds, world, random, options), swings: count };
}

// Sampling: world vectors rotated into a random phone orientation. The
// accelerometer reads specific force, so +g up when still.
function record(
  seconds: number,
  world: (t: number) => World,
  random: () => number,
  options: SyntheticOptions,
): Recording {
  const rate = options.rate ?? 100;
  const jitter = options.jitter ?? 0.2;
  const accelNoise = options.accelNoise ?? 0.3;
  const gyroNoise = options.gyroNoise ?? 0.03;
  const gauss = gaussian(random);
  const m = randomRotation(random);

  const accel = {
    t: [] as number[],
    x: [] as number[],
    y: [] as number[],
    z: [] as number[],
  };
  const gyro = {
    t: [] as number[],
    x: [] as number[],
    y: [] as number[],
    z: [] as number[],
  };
  for (let t = 0; t < seconds; t += (1 + jitter * (2 * random() - 1)) / rate) {
    const w = world(t);
    const f = rotate(m, [w.accel[0], w.accel[1], w.accel[2] + G]);
    const g = rotate(m, w.gyro);
    for (const [out, v, noise] of [
      [accel, f, accelNoise],
      [gyro, g, gyroNoise],
    ] as const) {
      out.t.push(t);
      out.x.push(v[0] + noise * gauss());
      out.y.push(v[1] + noise * gauss());
      out.z.push(v[2] + noise * gauss());
    }
  }
  return { accel, gyro };
}

type M3 = [V3, V3, V3];

function rotate(m: M3, v: V3): V3 {
  return m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]) as V3;
}

/** Uniform random rotation (Shoemake's quaternion method). */
function randomRotation(random: () => number): M3 {
  const [u1, u2, u3] = [random(), random(), random()];
  const a = Math.sqrt(1 - u1);
  const b = Math.sqrt(u1);
  const [w, x, y, z] = [
    a * Math.sin(2 * Math.PI * u2),
    a * Math.cos(2 * Math.PI * u2),
    b * Math.sin(2 * Math.PI * u3),
    b * Math.cos(2 * Math.PI * u3),
  ];
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
}

function unit(v: V3): V3 {
  const n = Math.hypot(...v) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(random: () => number): () => number {
  return () => {
    const u = 1 - random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
  };
}
