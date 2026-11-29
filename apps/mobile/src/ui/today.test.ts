import { describe, expect, it } from "vitest";
import { keepEarlier, onTime, type StoredDay } from "../store/days.ts";
import { exportText } from "./export.ts";
import { band, todayView } from "./today.ts";

// Made-up days. None comes from a real watch.

const empty: StoredDay = {
  date: "2026-01-11",
  steps: null,
  distanceMeters: null,
  activeEnergyKcal: null,
  heartRate: null,
  sleep: null,
  workouts: [],
};

const full: StoredDay = {
  ...empty,
  steps: { value: 12345, source: "K22", bySource: { K22: 12345 } },
  heartRate: { source: "K22", samples: 3, min: 58, average: 92.4, max: 151 },
  sleep: {
    source: "K22",
    start: "2026-01-10T23:30:00-03:00",
    end: "2026-01-11T06:30:00-03:00",
    inBedMinutes: 420,
    asleepMinutes: 390,
    stages: { core: 300, deep: 90, awake: 30 },
    bySource: { K22: 390 },
  },
  workouts: [
    {
      type: "watch sport 7",
      sport: "other",
      source: "K22",
      start: "2026-01-11T08:00:00-03:00",
      end: "2026-01-11T09:05:00-03:00",
      durationSeconds: 3900,
      energyKcal: 412.6,
    },
  ],
  detail: {
    stepsByHour: Array.from({ length: 24 }, (_, h) => (h === 8 ? 5000 : 0)),
    heartRate: Array.from({ length: 48 }, (_, i) => (i === 16 ? 151 : null)),
  },
};

describe("todayView", () => {
  it("shows dashes and empty rings with no data", () => {
    const v = todayView(null);
    expect(v.sleep).toEqual({ value: "–", unit: "", from: 0, to: 0 });
    expect(v.steps.value).toBe("–");
    expect(v.heart).toEqual({ value: "–", unit: "", from: 0, to: 0 });
    expect(v.insight).toEqual([
      "Nothing synced for this day yet. Sync with the watch nearby.",
    ]);
    expect(v.sleepRows).toEqual([]);
    expect(v.activityRows).toEqual([]);
    expect(v.workouts).toEqual([]);
    expect(v.sleepNight).toBeNull();
    expect(v.stepsByHour).toBeNull();
    expect(todayView(empty)).toEqual(v);
  });

  it("fills the rings from the watch's numbers", () => {
    const v = todayView(full);
    // 390 of 480 minutes
    expect(v.sleep).toEqual({ value: "81", unit: "%", from: 0, to: 0.81 });
    expect(v.steps).toEqual({ value: "154", unit: "%", from: 0, to: 1 });
    expect(v.heart).toEqual({
      value: "92",
      unit: "bpm",
      from: (58 - 40) / 160,
      to: (151 - 40) / 160,
    });
    expect(v.heartRange).toBe("58–151");
    expect(v.insight).toEqual([
      "You slept 6h30, 1h30 short of 8 hours.",
      "12,345 steps, past the 8,000 goal.",
    ]);
    expect(v.sleepRows[0]).toEqual({
      label: "Hours vs. needed",
      value: "81%",
      band: "sufficient",
    });
    expect(v.workouts).toEqual([
      {
        key: "2026-01-11T08:00:00-03:00",
        title: "Workout",
        time: "08:00–09:05",
        start: "08:00",
        end: "09:05",
        duration: "1h05",
        kcal: "413 kcal",
        distance: null,
        heartRate: null,
        steps: null,
      },
    ]);
    expect(v.sleepNight?.time).toBe("23:30–06:30");
    expect(v.heartByHalfHour?.[16]).toBe(151);
  });

  it("shows a walk with its per-minute heart rate, SpO2 and distance", () => {
    const base = full.workouts[0];
    if (!base) throw new Error("fixture has a workout");
    const walk: StoredDay = {
      ...full,
      distanceMeters: {
        value: 1514.2,
        source: "K22",
        bySource: { K22: 1514.2 },
      },
      workouts: [
        {
          ...base,
          sport: "walking",
          distanceMeters: 1371.4,
        },
      ],
      detail: {
        spo2: [96, null, 97, null],
        workouts: {
          "2026-01-11T08:00:00-03:00": {
            averageHeartRate: 112,
            heartRatePerMinute: [100, 0, 130, 120],
            steps: 1679,
          },
        },
      },
    };
    const v = todayView(walk);
    expect(v.spo2).toBe("97%");
    expect(v.distance).toBe("1.51 km");
    expect(v.workouts[0]).toMatchObject({
      title: "Walk",
      distance: "1.37 km",
      steps: "1,679",
      heartRate: {
        average: 112,
        min: 100,
        max: 130,
        perMinute: [100, 130, 120],
      },
    });
    expect(v.activityRows.find((r) => r.label === "Distance")?.value).toBe(
      "1.51 km",
    );
  });

  it("compares with the average of earlier days only", () => {
    const day = (date: string, steps: number): StoredDay => ({
      ...empty,
      date,
      steps: { value: steps, source: "K22", bySource: { K22: steps } },
    });
    const v = todayView(full, [
      day("2026-01-09", 10000),
      day("2026-01-10", 12000),
      day("2026-01-12", 1),
    ]);
    expect(v.activityRows[0]).toEqual({
      label: "Steps",
      value: "12,345",
      delta: { up: true, text: "1,345", days: 2 },
    });
    expect(todayView(full).activityRows[0]?.delta).toBeUndefined();
  });

  it("bands hours vs. needed", () => {
    expect([69, 70, 84, 85].map(band)).toEqual([
      "poor",
      "sufficient",
      "sufficient",
      "optimal",
    ]);
  });

  it("keeps the charts of an earlier sync", () => {
    const later: StoredDay = {
      ...empty,
      detail: { stepsByHour: Array(24).fill(1) },
    };
    const merged = keepEarlier(later, full);
    expect(merged.detail?.stepsByHour?.[0]).toBe(1);
    expect(merged.detail?.heartRate).toEqual(full.detail?.heartRate);
    expect(keepEarlier(empty, null).detail).toBeUndefined();
  });
});

describe("exportText", () => {
  it("keeps the days and the raw answers of the last sync", () => {
    const text = exportText(
      [full],
      {
        at: "2026-01-11T10:00:00.000Z",
        date: "2026-01-11",
        batteryPercent: 64,
        missing: [],
        raw: { battery: "40 34 0d 00 00" },
      },
      new Date("2026-01-11T10:05:00.000Z"),
    );
    const back = JSON.parse(text);
    expect(back.app).toBe("trainload");
    expect(back.lastSync.raw.battery).toBe("40 34 0d 00 00");
    expect(back.days[0].steps.value).toBe(12345);
  });
});

describe("onTime", () => {
  it("drops a night and a workout stamped by a wrong watch clock", () => {
    const off: StoredDay = { ...full, date: "2026-11-29" };
    expect(onTime(off).sleep).toBeNull();
    expect(onTime(off).workouts).toEqual([]);
    expect(onTime(full)).toBe(full);
    // and an earlier bad night does not come back on the next sync
    expect(keepEarlier({ ...empty, date: "2026-11-29" }, off).sleep).toBeNull();
  });
});
