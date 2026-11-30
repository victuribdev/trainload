/// <reference types="node" />

import { DatabaseSync } from "node:sqlite";
import {
  COMMANDS,
  CONTROL,
  decodeFrame,
  encodeFrame,
} from "@trainload/ble-watch";
import { describe, expect, it } from "vitest";
import { DayStore, type Days, type SqlDb } from "./store/days.ts";
import { WebDayStore } from "./store/web.ts";
import { isK22, notFoundMessage } from "./watch/match.ts";
import { localDay, step, syncToday, type WatchLink } from "./watch/sync.ts";

// Every frame here is made up in the test. None comes from a real watch.

const le = (n: number, bytes: number) =>
  Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 0xff);
const u16 = (n: number) => le(n, 2);
const u32 = (n: number) => le(n, 4);
const clock = (iso: string) => Date.parse(`${iso}Z`) / 1000;

const DATE = "2026-01-11";

/** Answers the watch would send, keyed by command. */
function answers(): Map<number, number[]> {
  const steps = Array.from({ length: 24 }, (_, h) =>
    h === 8
      ? [...u16(1200), ...u16(450)]
      : h === 18
        ? [...u16(800), ...u16(300)]
        : [0, 0, 0, 0],
  ).flat();
  const hr = Array.from({ length: 48 }, (_, i) =>
    i === 16 ? 62 : i === 17 ? 110 : i === 36 ? 74 : 0,
  );
  const sleep = [
    ...u32(30),
    ...u32(300),
    ...u32(90),
    ...u32(clock("2026-01-10T23:30:00")),
    ...u32(clock("2026-01-11T06:30:00")),
  ];
  return new Map([
    [COMMANDS.stepsByHour, steps],
    [COMMANDS.heartRateDay, hr],
    [COMMANDS.spo2Day, Array(48).fill(0)],
    [COMMANDS.sleep, sleep],
    [COMMANDS.workout, [0]],
    [COMMANDS.daySummary, [...u32(2000), ...u32(750), ...u32(0), 74, 0]],
    [COMMANDS.battery, [81, ...u16(3950), 0, 0]],
  ]);
}

/**
 * A fake watch. Answers with control 03, like the real one, split into
 * 20-byte notifications. Records every request it gets.
 */
function fakeWatch(skip: number[] = [], replace = new Map<number, number[]>()) {
  const data = answers();
  for (const [cmd, bytes] of replace) data.set(cmd, bytes);
  const written: Uint8Array[] = [];
  let listener: ((c: Uint8Array) => void) | null = null;
  const link: WatchLink = {
    async write(bytes) {
      written.push(bytes);
      const req = decodeFrame(bytes);
      if (!req.ok || skip.includes(req.cmd)) return;
      const frame = encodeFrame(
        req.cmd,
        CONTROL.event,
        data.get(req.cmd) ?? [],
      );
      setTimeout(() => {
        for (let i = 0; i < frame.length; i += 20)
          listener?.(frame.slice(i, i + 20));
      }, 1);
    },
    onNotify(l) {
      listener = l;
      return () => {
        listener = null;
      };
    },
  };
  return { link, written, listening: () => listener !== null };
}

/** node:sqlite behind the same calls as expo-sqlite. */
function memoryDb(): SqlDb {
  const db = new DatabaseSync(":memory:");
  return {
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, p) => db.prepare(sql).run(...p),
    getFirstAsync: async <T>(sql: string, p: (string | number | null)[]) =>
      (db.prepare(sql).get(...p) as T | undefined) ?? null,
    getAllAsync: async <T>(sql: string, p: (string | number | null)[]) =>
      db.prepare(sql).all(...p) as T[],
  };
}

const opts = { date: DATE, utcOffsetMinutes: -180, timeoutMs: 50 };

describe("syncToday", () => {
  it("files earlier nights under the day they ended", async () => {
    // The fake answers every sleep read with the night ending 2026-01-11.
    const r = await syncToday(fakeWatch().link, {
      ...opts,
      date: "2026-01-13",
    });
    expect(r.nights.map((d) => d.date)).toEqual(Array(6).fill("2026-01-11"));
    expect(r.nights[0]?.sleep?.asleepMinutes).toBe(390);
    expect(r.raw["sleep-6"]).toBeDefined();
    // the same night is today's on 2026-01-11, so not an earlier one
    const same = await syncToday(fakeWatch().link, opts);
    expect(same.nights).toEqual([]);
  });

  it("says when the watch's clock is off", async () => {
    const r = await syncToday(fakeWatch().link, {
      ...opts,
      date: "2026-11-29",
    });
    expect(r.watchClockDate).toBe("2026-01-11");
  });

  it("sends only the read requests, in order", async () => {
    const w = fakeWatch();
    await syncToday(w.link, opts);
    const sent = w.written.map((b) => decodeFrame(b));
    expect(sent.every((f) => f.ok && f.control === CONTROL.read)).toBe(true);
    expect(sent.map((f) => f.ok && f.cmd)).toEqual([
      0x4a, 0x5f, 0x60, 0x4f, 0x50, 0x69, 0x48, 0x4f, 0x4f, 0x4f, 0x4f, 0x4f,
      0x4f,
    ]);
    // the six extra sleep reads ask for nights 1 to 6
    expect(sent.slice(7).map((f) => f.ok && f.data[0])).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    expect(w.listening()).toBe(false);
  });

  it("builds the day from split notifications", async () => {
    const r = await syncToday(fakeWatch().link, opts);
    expect(r.missing).toEqual([]);
    expect(r.batteryPercent).toBe(81);
    expect(r.lastHeartRate).toBe(74);
    expect(r.day.steps?.value).toBe(2000);
    expect(r.day.heartRate).toMatchObject({ min: 62, max: 110, samples: 3 });
    expect(r.day.sleep).toMatchObject({
      start: "2026-01-10T23:30:00-03:00",
      asleepMinutes: 390,
    });
    expect(r.day.workouts).toEqual([]);
  });

  it("keeps the rest when one answer cannot be decoded", async () => {
    const short = new Map([[COMMANDS.sleep, [1, 2, 3, 4, 5, 6, 7, 8]]]);
    const r = await syncToday(fakeWatch([], short).link, opts);
    expect(r.unreadable).toEqual(["sleep"]);
    expect(r.day.sleep).toBeNull();
    expect(r.day.steps?.value).toBe(2000);
  });

  it("goes on when the watch does not answer", async () => {
    const r = await syncToday(
      fakeWatch([COMMANDS.heartRateDay, COMMANDS.battery]).link,
      opts,
    );
    expect(r.missing).toEqual(["heartRateDay", "battery"]);
    expect(r.day.heartRate).toBeNull();
    expect(r.batteryPercent).toBeNull();
    expect(r.day.steps?.value).toBe(2000);
    expect(r.raw.heartRateDay).toBeUndefined();
    expect(r.watchClockDate).toBeNull();
    expect(r.raw.stepsByHour?.split(" ")).toHaveLength(96);
  });
});

function memoryKv() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
}

const stores: [string, () => Days][] = [
  ["SQLite", () => new DayStore(memoryDb())],
  ["web", () => new WebDayStore(memoryKv())],
];

describe.each(stores)("%s store", (_, make) => {
  it("saves a day and reads it back", async () => {
    const store = make();
    await store.init();
    const r = await syncToday(fakeWatch().link, opts);
    const log = {
      at: "2026-01-11T21:00:00Z",
      date: DATE,
      batteryPercent: 81,
      missing: [],
    };
    await store.save(r.day, log);
    expect(await store.get(DATE)).toEqual(r.day);
    expect(await store.lastSync()).toEqual(log);
    expect(await store.recent()).toHaveLength(1);
  });

  it("keeps what a later sync of the same day missed", async () => {
    const store = make();
    await store.init();
    const full = await syncToday(fakeWatch().link, opts);
    await store.save(full.day, {
      at: "2026-01-11T12:00:00Z",
      date: DATE,
      batteryPercent: 90,
      missing: [],
    });
    const partial = await syncToday(
      fakeWatch([COMMANDS.heartRateDay]).link,
      opts,
    );
    const merged = await store.save(partial.day, {
      at: "2026-01-11T13:00:00Z",
      date: DATE,
      batteryPercent: 88,
      missing: partial.missing,
    });
    expect(merged.heartRate).toEqual(full.day.heartRate);
    expect((await store.get(DATE))?.heartRate).toEqual(full.day.heartRate);
    expect((await store.lastSync())?.batteryPercent).toBe(88);
  });
});

describe("isK22", () => {
  it("matches the service data or the manufacturer id", () => {
    expect(
      isK22({
        advertising: {
          serviceData: { "01ff": { bytes: [9, 9, 0x4b, 0x32, 0x32] } },
        },
      }),
    ).toBe(true);
    expect(
      isK22({
        advertising: { manufacturerRawData: { bytes: [0xbc, 0xbc, 1, 2] } },
      }),
    ).toBe(true);
    expect(
      isK22({
        name: "Other",
        advertising: { serviceData: { "01ff": { bytes: [2, 0, 0] } } },
      }),
    ).toBe(false);
  });
});

describe("step", () => {
  it("names the step that failed", async () => {
    await expect(
      step("ff03", Promise.reject(new Error("not found"))),
    ).rejects.toThrow("ff03: not found");
    await expect(step("connect", Promise.resolve(1))).resolves.toBe(1);
  });
});

describe("localDay", () => {
  it("uses the phone's offset", () => {
    const d = localDay(new Date("2026-01-12T01:30:00Z"));
    expect(d.date).toBe(
      new Date(Date.UTC(2026, 0, 12, 1, 30) + d.utcOffsetMinutes * 60_000)
        .toISOString()
        .slice(0, 10),
    );
  });
});

describe("notFoundMessage", () => {
  it("says how many devices were seen and what to do", () => {
    expect(notFoundMessage(11)).toMatch(/Saw 11 Bluetooth devices, none/);
    expect(notFoundMessage(1)).toMatch(/Saw 1 Bluetooth device,/);
    expect(notFoundMessage(0)).toMatch(/no devices at all/);
    expect(notFoundMessage(3)).toMatch(/Forget This Device/);
  });
});
