import type { Activity } from "@trainload/core";
import { describe, expect, it } from "vitest";
import { activityLoad, dailyLoads, ewma, loadSeries } from "./index.ts";

const activity = (streams: Activity["streams"], seconds: number): Activity => ({
  sport: "cycling",
  startTime: new Date(0),
  durationSeconds: seconds,
  streams,
});

describe("activityLoad", () => {
  it("uses power when there is power and a CP", () => {
    const power = [...new Array(3600).fill(200), ...new Array(600).fill(350)];
    const load = activityLoad(activity({ power }, 4200), { cp: 300 });
    expect(load).toEqual({
      basis: "power",
      volume: (3600 * 200 + 600 * 350) / 1000,
      intensity: (600 * 50) / 1000,
    });
  });

  it("falls back to heart rate (tennis, walking)", () => {
    const heartRate = [
      ...new Array(1800).fill(120),
      ...new Array(600).fill(175),
    ];
    const load = activityLoad(activity({ heartRate }, 2400), {
      heartRate: { restHr: 50, maxHr: 190, sex: "male" },
    });
    expect(load?.basis).toBe("heartRate");
    expect(load?.intensity).toBeGreaterThan(0);
    expect(load?.intensity).toBeLessThan(load?.volume ?? 0);
  });

  it("returns null when it has nothing to work with", () => {
    expect(activityLoad(activity({ cadence: [80] }, 1), {})).toBeNull();
  });
});

describe("dailyLoads", () => {
  it("sums days and fills rest days with zeros", () => {
    const days = dailyLoads([
      { date: "2026-11-01", volume: 500, intensity: 20 },
      { date: "2026-11-01", volume: 100, intensity: 0 },
      { date: "2026-11-03", volume: 300, intensity: 10 },
    ]);
    expect(days).toEqual([
      { date: "2026-11-01", volume: 600, intensity: 20 },
      { date: "2026-11-02", volume: 0, intensity: 0 },
      { date: "2026-11-03", volume: 300, intensity: 10 },
    ]);
  });

  it("crosses month ends", () => {
    const days = dailyLoads(
      [{ date: "2026-11-30", volume: 1, intensity: 0 }],
      "2026-12-01",
    );
    expect(days.map((d) => d.date)).toEqual(["2026-11-30", "2026-12-01"]);
  });
});

describe("ewma", () => {
  it("covers ~63% of a step after one time constant", () => {
    const out = ewma(new Array(14).fill(100), 14);
    expect(out.at(-1)).toBeCloseTo(100 * (1 - Math.exp(-1)), 6);
  });

  it("converges to a constant input", () => {
    expect(ewma(new Array(500).fill(100), 14).at(-1)).toBeCloseTo(100, 6);
  });
});

describe("loadSeries", () => {
  it("reacts faster in the short average than the long one", () => {
    const days = dailyLoads(
      Array.from({ length: 21 }, (_, i) => ({
        date: `2026-11-${String(i + 1).padStart(2, "0")}`,
        volume: 1000,
        intensity: 0,
      })),
    );
    const last = loadSeries(days).at(-1);
    expect(last?.volumeShort).toBeGreaterThan(last?.volumeLong ?? 0);
    expect(last?.intensityShort).toBe(0);
  });
});
