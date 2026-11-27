import { fitCriticalPower, powerCurve, syntheticRide } from "@trainload/power";
import { describe, expect, it } from "vitest";
import { readFit, writeFitRide } from "./index.ts";

const startTime = Date.UTC(2026, 10, 27, 7, 0, 0);

describe("readFit", () => {
  it("rejects bytes that are not a FIT file", () => {
    const result = readFit(new TextEncoder().encode("hello, not a fit file"));
    expect(result).toEqual({ ok: false, error: "not a FIT file" });
  });

  it("round-trips a ride: write .FIT, read it back into the model", () => {
    const power = [200, 210, 220, 230];
    const bytes = writeFitRide(power, {
      startTime,
      heartRate: [120, 121, 122, 123],
    });
    const result = readFit(bytes);
    if (!result.ok) throw new Error(result.error);
    expect(result.activity.sport).toBe("cycling");
    expect(result.activity.startTime.getTime()).toBe(startTime);
    expect(result.activity.streams.power).toEqual(power);
    expect(result.activity.streams.heartRate).toEqual([120, 121, 122, 123]);
  });

  it("recovers a synthetic athlete's CP and W′ from a .FIT file", () => {
    const ride = syntheticRide({ cp: 280, wPrime: 18_000 }, { noiseWatts: 10 });
    const result = readFit(writeFitRide(ride, { startTime }));
    if (!result.ok) throw new Error(result.error);
    const fit = fitCriticalPower(
      powerCurve(result.activity.streams.power ?? []),
    );
    if (!fit.ok) throw new Error(fit.reason);
    expect(Math.abs(fit.cp - 280) / 280).toBeLessThan(0.01);
    expect(Math.abs(fit.wPrime - 18_000) / 18_000).toBeLessThan(0.06);
  });

  it("reads heart-rate-only activities like tennis", () => {
    const bytes = writeFitRide([], {
      startTime,
      sport: "tennis",
      heartRate: [100, 130, 160],
    });
    const result = readFit(bytes);
    if (!result.ok) throw new Error(result.error);
    expect(result.activity.sport).toBe("tennis");
    expect(result.activity.streams.power).toBeUndefined();
    expect(result.activity.streams.heartRate).toEqual([100, 130, 160]);
  });
});
