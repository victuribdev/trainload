import { describe, expect, it } from "vitest";
import { fillShortGaps, parseActivity } from "./index.ts";

const start = Date.UTC(2026, 10, 27, 7, 0, 0);

describe("parseActivity", () => {
  it("rejects input that is not an activity, saying where", () => {
    const result = parseActivity({
      sport: "cycling",
      startTime: start,
      samples: [{ t: -1 }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("t");
  });

  it("rejects an unknown sport", () => {
    const result = parseActivity({
      sport: "chess",
      startTime: start,
      samples: [],
    });
    expect(result.ok).toBe(false);
  });

  it("places readings on a 1 Hz grid, last reading of a second wins", () => {
    const result = parseActivity({
      sport: "cycling",
      startTime: start,
      samples: [
        { t: 0, power: 100 },
        { t: 1.2, power: 150 },
        { t: 1.8, power: 200 },
        { t: 2, power: 210 },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.activity.durationSeconds).toBe(3);
    expect(result.activity.streams.power).toEqual([100, 200, 210]);
    expect(result.activity.startTime.toISOString()).toBe(
      "2026-11-27T07:00:00.000Z",
    );
  });

  it("drops spikes outside the plausible range and reports them", () => {
    const result = parseActivity({
      sport: "cycling",
      startTime: start,
      samples: [
        { t: 0, power: 200 },
        { t: 1, power: 65535 }, // classic power meter glitch
        { t: 2, power: 220 },
      ],
    });
    if (!result.ok) throw new Error(result.error);
    expect(result.activity.streams.power).toEqual([200, 210, 220]);
    expect(result.quality.power).toEqual({
      spikesRemoved: 1,
      secondsInterpolated: 1,
      secondsMissing: 0,
    });
  });

  it("keeps long gaps as null instead of inventing data", () => {
    const samples = [
      { t: 0, heartRate: 120 },
      { t: 60, heartRate: 130 }, // 59 s pause
    ];
    const result = parseActivity({
      sport: "walking",
      startTime: start,
      samples,
    });
    if (!result.ok) throw new Error(result.error);
    const hr = result.activity.streams.heartRate ?? [];
    expect(hr[0]).toBe(120);
    expect(hr[30]).toBeNull();
    expect(hr[60]).toBe(130);
    expect(result.quality.heartRate?.secondsMissing).toBe(59);
  });

  it("omits channels that never had a reading", () => {
    const result = parseActivity({
      sport: "tennis",
      startTime: start,
      samples: [{ t: 0, heartRate: 100, power: null }],
    });
    if (!result.ok) throw new Error(result.error);
    expect(Object.keys(result.activity.streams)).toEqual(["heartRate"]);
  });
});

describe("fillShortGaps", () => {
  it("interpolates linearly inside the limit", () => {
    const grid = [100, null, null, 400];
    expect(fillShortGaps(grid, 5)).toBe(2);
    expect(grid).toEqual([100, 200, 300, 400]);
  });

  it("never fills leading or trailing gaps", () => {
    const grid = [null, 100, null];
    expect(fillShortGaps(grid, 5)).toBe(0);
    expect(grid).toEqual([null, 100, null]);
  });
});
