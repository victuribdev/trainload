import { parseActivity } from "@trainload/core";
import { describe, expect, it } from "vitest";
import {
  bestAverage,
  detectEfforts,
  fitCriticalPower,
  mulberry32,
  powerCurve,
  syntheticRide,
  wPrimeBalance,
} from "./index.ts";

const athlete = { cp: 300, wPrime: 20_000 };

describe("bestAverage", () => {
  it("finds the best window and where it starts", () => {
    expect(bestAverage([100, 300, 300, 100], 2)).toEqual({
      seconds: 2,
      watts: 300,
      start: 1,
    });
  });

  it("skips windows that contain missing seconds", () => {
    expect(bestAverage([500, null, 200, 200], 2)?.watts).toBe(200);
  });

  it("returns null when the ride is shorter than the window", () => {
    expect(bestAverage([100], 5)).toBeNull();
  });
});

describe("fitCriticalPower on a synthetic athlete", () => {
  it("recovers CP and W′ exactly from a clean ride", () => {
    const fit = fitCriticalPower(powerCurve(syntheticRide(athlete)));
    if (!fit.ok) throw new Error(fit.reason);
    expect(fit.cp).toBeCloseTo(300, 6);
    expect(fit.wPrime).toBeCloseTo(20_000, 3);
    expect(fit.r2).toBeCloseTo(1, 9);
  });

  it.each([
    { cp: 180, wPrime: 12_000 },
    { cp: 300, wPrime: 20_000 },
    { cp: 420, wPrime: 30_000 },
  ])(
    "CP $cp W, W′ $wPrime J: worst case over 100 noise seeds stays within CP 1%, W′ 6%",
    (a) => {
      // 15 W of per-second noise moves each best average a little, and W′ is the
      // intercept of the line, so it is far more sensitive than CP (the slope).
      let worstCp = 0;
      let worstW = 0;
      for (let seed = 1; seed <= 100; seed++) {
        const fit = fitCriticalPower(
          powerCurve(syntheticRide(a, { noiseWatts: 15, seed })),
        );
        if (!fit.ok) throw new Error(fit.reason);
        worstCp = Math.max(worstCp, Math.abs(fit.cp - a.cp) / a.cp);
        worstW = Math.max(worstW, Math.abs(fit.wPrime - a.wPrime) / a.wPrime);
      }
      expect(worstCp).toBeLessThan(0.01);
      expect(worstW).toBeLessThan(0.06);
    },
  );

  it("survives the full pipeline: dropouts and spikes cleaned, then fitted", () => {
    const ride = syntheticRide(athlete, { noiseWatts: 10, seed: 7 });
    // What a real power meter does: a 3 s dropout and a 65535 W glitch.
    const samples = ride
      .map((power, t) => ({ t, power }))
      .filter(({ t }) => t < 2000 || t > 2002)
      .map((s) => (s.t === 3000 ? { ...s, power: 65_535 } : s));
    const parsed = parseActivity({ sport: "cycling", startTime: 0, samples });
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.quality.power?.spikesRemoved).toBe(1);
    expect(parsed.quality.power?.secondsInterpolated).toBe(4);

    const fit = fitCriticalPower(
      powerCurve(parsed.activity.streams.power ?? []),
    );
    if (!fit.ok) throw new Error(fit.reason);
    expect(Math.abs(fit.cp - 300) / 300).toBeLessThan(0.01);
    expect(Math.abs(fit.wPrime - 20_000) / 20_000).toBeLessThan(0.06);
  });

  it("handles smart recording (a sample every 3–10 s)", () => {
    const ride = syntheticRide(athlete, { noiseWatts: 10 });
    const random = mulberry32(5);
    const samples = [];
    for (let t = 0; t < ride.length; t += 3 + Math.floor(random() * 8)) {
      samples.push({ t, power: ride[t] ?? null });
    }
    const parsed = parseActivity({ sport: "cycling", startTime: 0, samples });
    if (!parsed.ok) throw new Error(parsed.error);
    const fit = fitCriticalPower(
      powerCurve(parsed.activity.streams.power ?? []),
    );
    if (!fit.ok) throw new Error(fit.reason);
    expect(Math.abs(fit.cp - 300) / 300).toBeLessThan(0.01);
    expect(Math.abs(fit.wPrime - 20_000) / 20_000).toBeLessThan(0.06);
  });

  it("rejects a steady ride: a perfect line, but no maximal efforts", () => {
    const random = mulberry32(3);
    const steady = Array.from(
      { length: 3600 },
      () => 250 + (random() - 0.5) * 40,
    );
    const fit = fitCriticalPower(powerCurve(steady));
    expect(fit.ok).toBe(false);
    if (!fit.ok) expect(fit.reason).toContain("not maximal");
  });

  it("refuses to fit when there are not enough efforts", () => {
    const fit = fitCriticalPower(powerCurve(new Array(200).fill(250)));
    expect(fit.ok).toBe(false);
  });
});

describe("wPrimeBalance", () => {
  it("empties exactly at the end of a maximal effort", () => {
    const ride = syntheticRide(athlete, { efforts: [180] });
    const balance = wPrimeBalance(ride, athlete.cp, athlete.wPrime);
    const endOfEffort = 900 + 180 - 1;
    expect(balance[899]).toBeCloseTo(20_000, 6); // warm-up below CP: still full
    expect(balance[endOfEffort]).toBeCloseTo(0, 6);
  });

  it("never goes meaningfully below zero when CP and W′ are right", () => {
    const balance = wPrimeBalance(syntheticRide(athlete), 300, 20_000);
    expect(Math.min(...balance)).toBeGreaterThan(-0.01 * 20_000);
  });

  it("recharges below CP, faster when emptier", () => {
    const balance = wPrimeBalance(new Array(10).fill(150), 300, 20_000);
    expect(balance.every((b) => b === 20_000)).toBe(true);
    const drained = wPrimeBalance([400, 400, 150, 150], 300, 20_000);
    const firstRecovery = (drained[2] ?? 0) - (drained[1] ?? 0);
    const secondRecovery = (drained[3] ?? 0) - (drained[2] ?? 0);
    expect(firstRecovery).toBeGreaterThan(secondRecovery);
  });
});

describe("detectEfforts", () => {
  it("finds every effort above CP with the work done before it", () => {
    const efforts = detectEfforts(syntheticRide(athlete), {
      thresholdWatts: athlete.cp,
    });
    const expected = [180, 300, 480, 600, 720, 900, 1200];
    expect(efforts).toHaveLength(expected.length);
    // Edges are refined on raw data after smoothing: within a few seconds.
    efforts.forEach((e, i) => {
      expect(Math.abs(e.seconds - (expected[i] ?? 0))).toBeLessThanOrEqual(3);
    });
    // Warm-up: 900 s at 180 W = 162 kJ.
    expect(Math.abs((efforts[0]?.workBeforeKJ ?? 0) - 162)).toBeLessThan(3);
    expect(efforts[1]?.workBeforeKJ).toBeGreaterThan(
      efforts[0]?.workBeforeKJ ?? 0,
    );
  });

  it("keeps each effort whole on a noisy power meter (±60 W per second)", () => {
    const ride = syntheticRide(athlete, { noiseWatts: 60, seed: 9 });
    expect(detectEfforts(ride, { thresholdWatts: athlete.cp })).toHaveLength(7);
  });

  it("does not split an effort on a short dip, but does on missing data", () => {
    const hard = new Array(70).fill(350);
    const withDip = [...hard, ...new Array(10).fill(100), ...hard];
    expect(detectEfforts(withDip, { thresholdWatts: 300 })).toHaveLength(1);
    const withGap = [...hard, null, ...hard];
    expect(detectEfforts(withGap, { thresholdWatts: 300 })).toHaveLength(2);
  });
});
