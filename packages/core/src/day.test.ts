import { describe, expect, it } from "vitest";
import { type DaySummary, mergeDays } from "./day.ts";

const empty = (date: string): DaySummary => ({
  date,
  steps: null,
  distanceMeters: null,
  activeEnergyKcal: null,
  heartRate: null,
  sleep: null,
  workouts: [],
});

const phone: DaySummary = {
  ...empty("2026-01-11"),
  steps: { value: 900, source: "Phone", bySource: { Phone: 900 } },
  distanceMeters: { value: 700, source: "Phone", bySource: { Phone: 700 } },
  sleep: {
    source: "Diary",
    start: "2026-01-10T23:00:00-03:00",
    end: "2026-01-11T07:00:00-03:00",
    inBedMinutes: 480,
    asleepMinutes: 0,
    stages: { inBed: 480 },
    bySource: { Diary: 480 },
  },
  workouts: [
    {
      type: "Running",
      sport: "running",
      source: "Phone",
      start: "2026-01-11T18:00:00-03:00",
      end: "2026-01-11T18:30:00-03:00",
      durationSeconds: 1800,
    },
  ],
};

const watch: DaySummary = {
  ...empty("2026-01-11"),
  steps: { value: 1500, source: "Watch", bySource: { Watch: 1500 } },
  heartRate: { source: "Watch", samples: 20, min: 50, average: 70, max: 120 },
  sleep: {
    source: "Watch",
    start: "2026-01-10T23:30:00-03:00",
    end: "2026-01-11T06:30:00-03:00",
    inBedMinutes: 420,
    asleepMinutes: 390,
    stages: { core: 300, deep: 90, awake: 30 },
    bySource: { Watch: 390 },
  },
  workouts: [
    {
      type: "watch sport 1",
      sport: "other",
      source: "Watch",
      start: "2026-01-11T07:00:00-03:00",
      end: "2026-01-11T07:20:00-03:00",
      durationSeconds: 1200,
    },
  ],
};

describe("mergeDays", () => {
  it("picks one source per metric and keeps the others", () => {
    const day = mergeDays([phone, watch]);
    expect(day.steps).toEqual({
      value: 1500,
      source: "Watch",
      bySource: { Phone: 900, Watch: 1500 },
    });
    expect(day.distanceMeters?.source).toBe("Phone");
    expect(day.heartRate?.source).toBe("Watch");
    expect(day.activeEnergyKcal).toBeNull();
  });

  it("prefers real sleep over time in bed", () => {
    const sleep = mergeDays([phone, watch]).sleep;
    expect(sleep?.source).toBe("Watch");
    expect(sleep?.bySource).toEqual({ Diary: 480, Watch: 390 });
  });

  it("lists workouts from every source in time order", () => {
    const types = mergeDays([phone, watch]).workouts.map((w) => w.type);
    expect(types).toEqual(["watch sport 1", "Running"]);
  });

  it("only joins the same date", () => {
    expect(() => mergeDays([phone, empty("2026-01-12")])).toThrow(/same date/);
    expect(() => mergeDays([])).toThrow(/at least one/);
    expect(mergeDays([empty("2026-01-12")])).toEqual(empty("2026-01-12"));
  });
});
