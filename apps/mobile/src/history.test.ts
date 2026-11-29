import { describe, expect, it } from "vitest";
import type { RawSync, StoredDay } from "./store/days.ts";
import {
  addSync,
  changed,
  importText,
  rebuild,
  withSync,
} from "./store/history.ts";

// Every answer here is made up in the test. None comes from a real watch.

const le = (n: number, bytes: number) =>
  Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 0xff);
const u32 = (n: number) => le(n, 4);
const clock = (iso: string) => Date.parse(`${iso}Z`) / 1000;
const hex = (b: number[]) =>
  b.map((x) => x.toString(16).padStart(2, "0")).join(" ");

const DATE = "2026-01-11";
const OFFSET = -180;

/** A 0x50 answer: a walk of `minutes` from `start` (local time). */
function walk(start: string, minutes: number, hr: number): string {
  const s = clock(start);
  return hex([
    5,
    0,
    hr,
    0,
    ...u32(s),
    ...u32(s + minutes * 60),
    ...u32(minutes * 60),
    ...u32(minutes * 100),
    ...u32(minutes * 30),
    ...u32(minutes * 800),
    ...Array.from({ length: minutes }, (_, i) => hr - 5 + (i % 10)),
  ]);
}

const steps = (n: number) =>
  hex(
    Array.from({ length: 24 }, (_, h) =>
      h === 18 ? [...le(n, 2), 0, 0] : [0, 0, 0, 0],
    ).flat(),
  );

function sync(at: string, answers: Record<string, string>): RawSync {
  return { at, date: DATE, utcOffsetMinutes: OFFSET, answers };
}

const first = sync("2026-01-11T22:00:00Z", {
  stepsByHour: steps(900),
  workout: walk("2026-01-11T18:00:00", 30, 110),
});
const second = sync("2026-01-11T22:30:00Z", {
  stepsByHour: steps(1200),
  workout: "00",
});

const day = (days: StoredDay[]) => {
  const d = days.find((x) => x.date === DATE);
  if (!d) throw new Error("no day");
  return d;
};

describe("history", () => {
  it("keeps a workout the watch sent once when the next sync gets 00", () => {
    const d = day(withSync(withSync([], first), second));
    expect(d.steps?.value).toBe(1200);
    expect(d.workouts).toHaveLength(1);
    expect(d.workouts[0]?.sport).toBe("walking");
    const extra = Object.values(d.detail?.workouts ?? {})[0];
    expect(extra?.heartRatePerMinute).toHaveLength(30);
    expect(extra?.averageHeartRate).toBe(110);
  });

  it("keeps two workouts of the same day", () => {
    const later = sync("2026-01-11T23:00:00Z", {
      workout: walk("2026-01-11T19:30:00", 20, 120),
    });
    const d = day(withSync(withSync([], first), later));
    expect(d.workouts.map((w) => w.durationSeconds)).toEqual([1800, 1200]);
    expect(Object.keys(d.detail?.workouts ?? {})).toHaveLength(2);
  });

  it("keeps steps from the newest sync and drops empty one-shot answers", () => {
    const list = addSync(addSync(undefined, second), first);
    expect(list.map((s) => Object.keys(s.answers))).toEqual([
      ["workout"],
      ["stepsByHour"],
    ]);
    // The same sync twice adds nothing.
    expect(addSync(list, first)).toEqual(list);
  });

  it("imports an older export over a day saved without its workout detail", () => {
    // What an older version kept: the workout's time and energy only.
    const { raw: _, ...base } = day(withSync([], second));
    const stored: StoredDay = {
      ...base,
      workouts: [
        {
          type: "watch sport 5",
          sport: "other",
          source: "K22",
          start: "2026-01-11T18:00:00-03:00",
          end: "2026-01-11T18:30:00-03:00",
          durationSeconds: 1800,
          energyKcal: 90,
        },
      ],
    };
    const text = JSON.stringify({
      app: "trainload",
      lastSync: { at: first.at, date: DATE, raw: first.answers },
      days: [],
    });
    const r = importText([stored], text, OFFSET);
    expect(r.syncs).toBe(1);
    const d = day(r.days);
    expect(d.workouts).toHaveLength(1);
    expect(d.workouts[0]?.sport).toBe("walking");
    expect(
      d.detail?.workouts?.["2026-01-11T18:00:00-03:00"]?.heartRatePerMinute,
    ).toHaveLength(30);
    expect(changed([stored], r.days)).toHaveLength(1);
  });

  it("refuses text that is not an export", () => {
    expect(() => importText([], "hello", OFFSET)).toThrow(/Send data/);
    expect(() => importText([], '{"app":"trainload"}', OFFSET)).toThrow(
      /No watch answers/,
    );
  });

  it("rebuilding twice changes nothing", () => {
    const once = rebuild(withSync(withSync([], first), second));
    expect(changed(once, rebuild(once))).toEqual([]);
  });
});
