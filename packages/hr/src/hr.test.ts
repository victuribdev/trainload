import { describe, expect, it } from "vitest";
import { decoupling, timeInZones, trimp } from "./index.ts";

const profile = { restHr: 50, maxHr: 190, sex: "male" } as const;

describe("timeInZones", () => {
  it("puts each second in its zone and skips missing ones", () => {
    const hr = [100, 120, 140, 160, 180, null];
    // 100/190 = 0.53 → z1, 0.63 → z2, 0.74 → z3, 0.84 → z4, 0.95 → z5
    expect(timeInZones(hr, 190)).toEqual([1, 1, 1, 1, 1]);
  });
});

describe("trimp", () => {
  it("matches the Banister formula for a steady hour", () => {
    const hr = new Array(3600).fill(120); // HRr = (120 − 50) / 140 = 0.5
    expect(trimp(hr, profile)).toBeCloseTo(60 * 0.5 * 0.64 * Math.exp(0.96), 6);
  });

  it("weights hard minutes far more than easy ones", () => {
    const easy = trimp(new Array(600).fill(110), profile);
    const hard = trimp(new Array(600).fill(175), profile);
    expect(hard / easy).toBeGreaterThan(3);
  });

  it("uses the female constants when asked", () => {
    const hr = new Array(3600).fill(120);
    const female = trimp(hr, { ...profile, sex: "female" });
    expect(female).toBeCloseTo(60 * 0.5 * 0.86 * Math.exp(0.835), 6);
  });
});

describe("decoupling", () => {
  it("is zero when heart rate stays steady", () => {
    expect(
      decoupling(new Array(100).fill(200), new Array(100).fill(140)),
    ).toBeCloseTo(0, 9);
  });

  it("measures heart rate drift at the same power", () => {
    const power = new Array(100).fill(200);
    const hr = [...new Array(50).fill(140), ...new Array(50).fill(147)];
    // ratio 200/140 → 200/147: a 4.76% drop
    expect(decoupling(power, hr)).toBeCloseTo((1 - 140 / 147) * 100, 6);
  });

  it("returns null without overlapping data", () => {
    expect(decoupling([200, 200], [null, null])).toBeNull();
  });
});
