import { describe, expect, it } from "vitest";
import {
  analyzeMotion,
  type MotionReport,
  type MotionResult,
  type Sport,
} from "./analyze.ts";
import { parseMotionCsv } from "./csv.ts";
import { resample, type Samples } from "./signal.ts";
import {
  syntheticSkate,
  syntheticStill,
  syntheticTennis,
  syntheticWalk,
} from "./synthetic.ts";
import { G } from "./units.ts";

// Synthetic recordings only: random phone orientation, irregular sampling,
// sensor noise. Real recordings are still needed to trust these numbers.

const seeds = Array.from({ length: 20 }, (_, i) => i + 1);
const rates = [25, 50, 100, 200];

function get<S extends Sport>(
  r: MotionResult,
  sport: S,
): Extract<MotionReport, { sport: S }> {
  if (!r.ok || r.sport !== sport) throw new Error(JSON.stringify(r));
  return r as unknown as Extract<MotionReport, { sport: S }>;
}

describe("resample", () => {
  it("splits at gaps instead of interpolating across them", () => {
    const t = [0, 0.1, 0.2, 0.3, 2.0, 2.1, 2.2];
    const zeros = t.map(() => 0);
    const segments = resample({ t, x: zeros, y: zeros, z: zeros }, 10);
    expect(segments.map((s) => [s.start, s.x.length])).toEqual([
      [0, 4],
      [2, 3],
    ]);
  });
});

describe("steps", () => {
  it.each(rates)("counts steps within 2%% at %i Hz", (rate) => {
    for (const seed of seeds) {
      const walk = syntheticWalk({ seed, rate, accelNoise: 0.5, jitter: 0.5 });
      const r = get(analyzeMotion("walk", { accel: walk.accel }), "walk");
      expect(Math.abs(r.steps.count - walk.steps) / walk.steps).toBeLessThan(
        0.02,
      );
      expect(r.steps.cadence).toBeGreaterThan(90);
      expect(r.steps.cadence).toBeLessThan(135);
    }
  });

  it("gives zero when standing still or after one bump", () => {
    for (const seed of seeds) {
      for (const bump of [false, true]) {
        const still = syntheticStill({ seed, bump });
        const r = get(analyzeMotion("walk", { accel: still.accel }), "walk");
        expect(r.steps.count).toBe(0);
      }
    }
  });

  it("reads accelerometers in g", () => {
    const walk = syntheticWalk({ seed: 3 });
    const inG = (v: readonly number[]) => v.map((x) => x / G);
    const accel = {
      t: walk.accel.t,
      x: inG(walk.accel.x),
      y: inG(walk.accel.y),
      z: inG(walk.accel.z),
    };
    const r = get(analyzeMotion("walk", { accel }), "walk");
    expect(r.steps.count).toBe(walk.steps);
  });

  it("asks for units when gravity was removed", () => {
    const walk = syntheticWalk({ seed: 3 });
    const noGravity = {
      ...walk.accel,
      x: walk.accel.x.map(() => 0),
      y: walk.accel.y.map(() => 0),
    };
    const r = analyzeMotion("walk", {
      accel: { ...noGravity, z: noGravity.z.map(() => 0.1) },
    });
    expect(r.ok).toBe(false);
  });
});

describe("skate", () => {
  it.each(rates)("counts turns, directions and pushes at %i Hz", (rate) => {
    for (const seed of seeds) {
      const ride = syntheticSkate({ seed, rate });
      const r = get(analyzeMotion("skate", ride), "skate");
      expect(r.turns.turns.map((t) => t.direction)).toEqual(ride.turns);
      expect(r.pushes.count).toBe(ride.pushes);
    }
  });

  it("finds no turns when rolling straight", () => {
    for (const seed of seeds) {
      const ride = syntheticSkate({ seed, carve: false, gyroNoise: 0.1 });
      expect(get(analyzeMotion("skate", ride), "skate").turns.count).toBe(0);
    }
  });

  it("still counts turns without gravity, but not their direction", () => {
    const ride = syntheticSkate({ seed: 5 });
    const mean = (v: readonly number[]) =>
      v.reduce((a, b) => a + b, 0) / v.length;
    const strip = (v: readonly number[]) => v.map((x) => x - mean(v));
    const accel: Samples = {
      t: ride.accel.t,
      x: strip(ride.accel.x),
      y: strip(ride.accel.y),
      z: strip(ride.accel.z),
    };
    const r = get(
      analyzeMotion("skate", { accel, gyro: ride.gyro, units: "m/s2" }),
      "skate",
    );
    expect(r.turns.count).toBe(ride.turns.length);
    expect(r.turns.yawFrom).toBe("largest-axis");
    expect(r.turns.turns.every((t) => t.direction === "unknown")).toBe(true);
  });

  it("needs the gyroscope", () => {
    const ride = syntheticSkate({ seed: 1 });
    expect(analyzeMotion("skate", { accel: ride.accel }).ok).toBe(false);
  });
});

describe("tennis", () => {
  it.each(rates)(
    "counts swings from the gyroscope or accelerometer at %i Hz",
    (rate) => {
      for (const seed of seeds) {
        const session = syntheticTennis({ seed, rate, jitter: 0.5 });
        const withGyro = get(analyzeMotion("tennis", session), "tennis");
        expect(withGyro.swings.count).toBe(session.swings);
        const accelOnly = get(
          analyzeMotion("tennis", { accel: session.accel }),
          "tennis",
        );
        expect(accelOnly.swings.signal).toBe("accel");
        expect(accelOnly.swings.count).toBe(session.swings);
      }
    },
  );

  it("ignores running between points", () => {
    for (const seed of seeds) {
      const session = syntheticTennis({ seed, swings: false });
      expect(get(analyzeMotion("tennis", session), "tennis").swings.count).toBe(
        0,
      );
    }
  });
});

describe("parseMotionCsv", () => {
  it("reads a logger export with nanosecond timestamps and z,y,x order", () => {
    const csv =
      "time,seconds_elapsed,z,y,x\n1700000000000000000,0,9.8,0.1,0.2\n1700000000010000000,0.01,9.7,0.1,0.3\n";
    const r = parseMotionCsv(csv);
    expect(r.ok && r.timeUnit).toBe("s");
    expect(r.ok && r.samples.z).toEqual([9.8, 9.7]);
    expect(r.ok && r.samples.t).toEqual([0, 0.01]);
  });

  it("reads quoted headers with units, and guesses ms timestamps", () => {
    const csv =
      '"Time","Acceleration x (m/s^2)","Acceleration y (m/s^2)","Acceleration z (m/s^2)"\n1000,0,0,9.8\n1020,0,0,9.8\n1040,0,0,9.8\n';
    const r = parseMotionCsv(csv);
    expect(r.ok && r.timeUnit).toBe("ms");
    expect(r.ok && r.samples.t).toEqual([0, 0.02, 0.04]);
  });

  it("reads camelCase axes and nanosecond gaps", () => {
    const csv = "timestamp;gyroX;gyroY;gyroZ\n5000000;1;2;3\n15000000;1;2;3\n";
    const r = parseMotionCsv(csv);
    expect(r.ok && r.timeUnit).toBe("ns");
    expect(r.ok && r.samples.x).toEqual([1, 1]);
  });

  it("says which column is missing", () => {
    const r = parseMotionCsv("time,a,b\n0,1,2\n");
    expect(!r.ok && r.error).toContain("Missing x, y, z");
  });
});
