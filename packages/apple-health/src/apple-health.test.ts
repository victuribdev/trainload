import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  type HealthRecord,
  readHealthRecords,
  summarizeHealthExport,
  workoutToActivity,
} from "./index.ts";
import { scanTags } from "./scan.ts";
import { parseHealthDate } from "./time.ts";

// Synthetic export: two sources counting the same walk, duplicates written
// twice, units in mi and kJ, a night with stages, HR (never seen in a real
// export yet) and a DOCTYPE with an internal subset.
const xml = await readFile(
  new URL("../fixtures/export.xml", import.meta.url),
  "utf8",
);
const bytes = new TextEncoder().encode(xml);

async function* inChunks(size: number) {
  for (let i = 0; i < bytes.length; i += size) yield bytes.slice(i, i + size);
}

async function* once<T>(value: T) {
  yield value;
}

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

describe("scanTags", () => {
  it("gives the same tags whatever the chunk size", async () => {
    const names = new Set(["Record", "Workout"]);
    const whole = await collect(scanTags(once(xml), names));
    expect(whole).toHaveLength(26);
    for (const size of [1, 7, 64]) {
      expect(await collect(scanTags(inChunks(size), names))).toEqual(whole);
    }
  });

  it("decodes entities and multi-byte characters", async () => {
    const tags = await collect(scanTags(inChunks(3), new Set(["Record"])));
    const sources = new Set(tags.map((t) => t.attrs.sourceName));
    expect(sources).toContain("Tom & Co");
    expect(sources).toContain("Watch·App");
  });

  it("fails on a file cut in the middle of a tag", async () => {
    await expect(
      collect(scanTags(once('<a><Record type="x'), new Set(["Record"]))),
    ).rejects.toThrow(/middle of a tag/);
  });
});

describe("parseHealthDate", () => {
  it("keeps the local day as written, whatever the offset", () => {
    const t = parseHealthDate("2026-01-12 00:30:00 +0100");
    expect(t?.day).toBe("2026-01-12");
    expect(t?.iso).toBe("2026-01-12T00:30:00+01:00");
    expect(new Date(t?.ms ?? 0).toISOString()).toBe("2026-01-11T23:30:00.000Z");
  });
});

describe("readHealthRecords", () => {
  it("converts units and skips types it doesn't use", async () => {
    const records: HealthRecord[] = await collect(
      readHealthRecords(inChunks(64)),
    );
    const watchMiles = records.find(
      (r) =>
        r.kind === "quantity" &&
        r.metric === "distance" &&
        r.source === "Watch·App",
    );
    expect(watchMiles).toMatchObject({ value: 402.336 });
    const kj = records.find(
      (r) =>
        r.kind === "quantity" && r.metric === "activeEnergy" && r.value < 6,
    );
    expect(kj).toMatchObject({ value: 5 });
    // basal energy is not read
    expect(records.filter((r) => r.kind === "quantity")).toHaveLength(15);
  });

  it("turns a workout into a core activity", async () => {
    const records = await collect(readHealthRecords(once(xml)));
    const run = records.find((r) => r.kind === "workout");
    if (run?.kind !== "workout") throw new Error("no workout");
    expect(workoutToActivity(run)).toEqual({
      sport: "running",
      startTime: new Date("2026-01-10T09:00:00Z"),
      durationSeconds: 1800,
      streams: {},
    });
  });
});

describe("summarizeHealthExport", () => {
  const summary = summarizeHealthExport(inChunks(5));

  it("uses one source per metric and never adds sources together", async () => {
    const day = (await summary).days.find((d) => d.date === "2026-01-10");
    expect(day?.steps).toEqual({
      value: 1200,
      source: "Watch·App",
      bySource: { Phone: 1000, Watch·App: 1200 },
    });
    expect(day?.distanceMeters).toEqual({
      value: 800,
      source: "Phone",
      bySource: { Phone: 800, Watch·App: 402 },
    });
    expect(day?.activeEnergyKcal?.value).toBe(15);
    expect(day?.heartRate).toEqual({
      source: "Strap",
      samples: 3,
      min: 60,
      average: 80,
      max: 100,
    });
    expect(day?.workouts).toEqual([
      {
        type: "Running",
        sport: "running",
        source: "Phone",
        start: "2026-01-10T06:00:00-03:00",
        end: "2026-01-10T06:30:00-03:00",
        durationSeconds: 1800,
        distanceMeters: 5000,
      },
    ]);
  });

  it("drops exact duplicates", async () => {
    expect((await summary).duplicates).toBe(2);
  });

  it("files a night under the wake-up day, with stages", async () => {
    const day = (await summary).days.find((d) => d.date === "2026-01-11");
    expect(day?.sleep).toEqual({
      source: "Watch·App",
      start: "2026-01-10T23:00:00-03:00",
      end: "2026-01-11T07:00:00-03:00",
      inBedMinutes: 480,
      asleepMinutes: 420,
      stages: { inBed: 480, core: 300, deep: 60, rem: 60, awake: 10 },
      bySource: { Watch·App: 420, "Sleep Diary": 480 },
    });
    expect(day?.steps?.value).toBe(300);
  });

  it("filters by day, inclusive", async () => {
    const s = await summarizeHealthExport(once(xml), {
      from: "2026-01-10",
      to: "2026-01-11",
    });
    expect(s.days.map((d) => d.date)).toEqual(["2026-01-10", "2026-01-11"]);
    expect(s.sources).toEqual(["Phone", "Sleep Diary", "Strap", "Watch·App"]);
  });

  it("keeps workouts from apps without a sport of their own", async () => {
    const day = (await summary).days.find((d) => d.date === "2026-01-12");
    expect(day?.workouts[0]).toMatchObject({
      type: "TraditionalStrengthTraining",
      sport: "other",
      durationSeconds: 2700,
    });
    expect(day?.steps).toMatchObject({ value: 50, source: "Tom & Co" });
    expect(day?.sleep).toBeNull();
  });
});
