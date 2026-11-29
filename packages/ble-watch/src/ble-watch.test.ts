import { describe, expect, it } from "vitest";
import {
  COMMANDS,
  CONTROL,
  decodeBattery,
  decodeDaySnapshot,
  decodeFrame,
  decodeHalfHourly,
  decodeHistoryDay,
  decodeSleep,
  decodeStepsByHour,
  decodeText,
  decodeTodayTotals,
  decodeWorkout,
  distanceMeters,
  encodeFrame,
  FrameAssembler,
  parseCapture,
  readingFromFrames,
  readRequest,
  wallClock,
  watchDay,
} from "./index.ts";

// Every frame here is made up in the test. None comes from a real watch.

function le(n: number, bytes: number): number[] {
  return Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 0xff);
}
const u16 = (n: number) => le(n, 2);
const u32 = (n: number) => le(n, 4);
/** Seconds the watch would send for a local wall-clock time. */
const clock = (iso: string) => Date.parse(`${iso}Z`) / 1000;

function answer(cmd: number, data: number[]): Uint8Array {
  return encodeFrame(cmd, CONTROL.event, data);
}

function dataOf(frame: Uint8Array): Uint8Array {
  const f = decodeFrame(frame);
  if (!f.ok) throw new Error(f.error);
  return f.data;
}

describe("frames", () => {
  it("builds read requests with the checksum", () => {
    expect([...readRequest("battery")]).toEqual([0xbc, 0x48, 1, 1, 0, 0]);
    expect([...readRequest("sleep", 2)]).toEqual([0xbc, 0x4f, 1, 1, 2, 2]);
    expect(() => readRequest("sleep", 300)).toThrow(/byte/);
  });

  it("rejects bad checksums and lengths", () => {
    const good = answer(COMMANDS.battery, [50, ...u16(3900), 0, 0]);
    expect(decodeFrame(good)).toMatchObject({
      ok: true,
      cmd: 0x48,
      control: 3,
    });
    const badSum = good.slice();
    badSum[badSum.length - 1] = (badSum.at(-1) ?? 0) ^ 1;
    expect(decodeFrame(badSum)).toMatchObject({ ok: false, error: /Checksum/ });
    expect(decodeFrame(good.slice(0, -2))).toMatchObject({ ok: false });
    expect(decodeFrame(Uint8Array.from([1, 2, 3, 4, 5]))).toMatchObject({
      ok: false,
    });
  });

  it("joins an answer split across notifications", () => {
    const frame = answer(COMMANDS.stepsByHour, new Array(96).fill(7));
    const a = new FrameAssembler();
    expect(a.push(frame.slice(0, 20))).toEqual([]);
    expect(a.push(frame.slice(20, 60))).toEqual([]);
    const [done] = a.push(frame.slice(60));
    expect(done).toMatchObject({ ok: true, cmd: 0x4a });
    // stray bytes with no frame open are ignored
    expect(a.push(Uint8Array.from([1, 2, 3]))).toEqual([]);
  });

  it("keeps a data byte BC that starts a notification", () => {
    const data = new Array(96).fill(0);
    data.splice(76, 2, ...u16(700)); // 700 = BC 02, at frame byte 80
    const frame = answer(COMMANDS.stepsByHour, data);
    const a = new FrameAssembler();
    for (let i = 0; i < 80; i += 20) a.push(frame.slice(i, i + 20));
    expect(frame[80]).toBe(0xbc);
    const [done] = a.push(frame.slice(80));
    expect(done).toMatchObject({ ok: true, cmd: 0x4a });
  });

  it("drops an unfinished frame when a whole new one arrives", () => {
    const lost = answer(COMMANDS.stepsByHour, new Array(96).fill(7));
    const next = answer(COMMANDS.stepsByHour, new Array(96).fill(9));
    const a = new FrameAssembler();
    a.push(lost.slice(0, 20));
    const [done] = a.push(next);
    expect(done?.ok && done.data[0]).toBe(9);
  });

  it("returns two frames that arrive in one notification", () => {
    const one = answer(COMMANDS.model, [0x4b, 0x32, 0x32]);
    const two = answer(COMMANDS.battery, [80, ...u16(4000), 0, 0]);
    const out = new FrameAssembler().push(Uint8Array.from([...one, ...two]));
    expect(out.map((f) => f.ok && f.cmd)).toEqual([0x3c, 0x48]);
  });
});

describe("decoders", () => {
  it("battery and text", () => {
    expect(
      decodeBattery(dataOf(answer(0x48, [42, ...u16(3800), 0, 0]))),
    ).toEqual({ percent: 42, millivolts: 3800 });
    expect(decodeText(Uint8Array.from([0x41, 0x2d, 0x31]))).toBe("A-1");
  });

  it("steps per hour", () => {
    const data = new Array(96).fill(0);
    data.splice(8 * 4, 4, ...u16(1500), ...u16(620));
    data.splice(23 * 4, 4, ...u16(40), ...u16(15));
    const hours = decodeStepsByHour(dataOf(answer(0x4a, data)));
    expect(hours).toHaveLength(24);
    expect(hours[8]).toEqual({ hour: 8, steps: 1500, kcal: 62 });
    expect(hours[23]).toEqual({ hour: 23, steps: 40, kcal: 1.5 });
    expect(() => decodeStepsByHour(new Uint8Array(10))).toThrow(/96 bytes/);
  });

  it("half-hourly heart rate, 0 as not measured", () => {
    const data = new Array(48).fill(0);
    data[0] = 55;
    data[47] = 70;
    const hr = decodeHalfHourly(dataOf(answer(0x5f, data)));
    expect(hr[0]).toBe(55);
    expect(hr[1]).toBeNull();
    expect(hr[47]).toBe(70);
  });

  it("sleep, and no sleep", () => {
    const data = [
      ...u32(20),
      ...u32(300),
      ...u32(90),
      ...u32(clock("2026-01-10T23:10:00")),
      ...u32(clock("2026-01-11T06:40:00")),
      9,
      9,
    ];
    expect(decodeSleep(dataOf(answer(0x4f, data)))).toEqual({
      awakeMinutes: 20,
      lightMinutes: 300,
      deepMinutes: 90,
      start: "2026-01-10T23:10:00",
      end: "2026-01-11T06:40:00",
      segments: Uint8Array.from([9, 9]),
      fromSegments: false,
    });
    expect(decodeSleep(Uint8Array.from([0]))).toBeNull();
  });

  it("sums sleep from the segments, not the header", () => {
    // Made up, shaped like the first real night: header totals that can't
    // fit the window (600 min in 178), then the segments.
    const data = [
      ...u32(437),
      ...u32(163),
      ...u32(0),
      ...u32(clock("2026-01-11T05:02:00")),
      ...u32(clock("2026-01-11T08:00:00")),
      ...[0, 10], // awake before falling asleep: skipped
      ...[1, 60, 2, 30, 1, 50, 0, 10, 1, 28],
      ...[1, 99], // past the end time: dropped
    ];
    expect(decodeSleep(dataOf(answer(0x4f, data)))).toMatchObject({
      awakeMinutes: 10,
      lightMinutes: 138,
      deepMinutes: 30,
      fromSegments: true,
    });
  });

  it("workout with heart rate per minute", () => {
    const data = [
      7,
      160,
      130,
      0,
      ...u32(clock("2026-01-10T18:00:00")),
      ...u32(clock("2026-01-10T18:03:30")),
      ...u32(210),
      ...u32(400),
      ...u32(255),
      ...u32(31),
      120,
      140,
      150,
      99, // past the 3 whole minutes: not heart rate
    ];
    const w = decodeWorkout(dataOf(answer(0x50, data)));
    expect(w).toMatchObject({
      sportCode: 7,
      heartRate: 160,
      averageHeartRate: 130,
      start: "2026-01-10T18:00:00",
      end: "2026-01-10T18:03:30",
      durationSeconds: 210,
      steps: 400,
      kcal: 25.5,
      distanceRaw: 31,
      heartRatePerMinute: [120, 140, 150],
    });
    expect(decodeWorkout(Uint8Array.from([0]))).toBeNull();
  });

  it("caps heart rate per minute at 120 values", () => {
    const data = [1, 0, 0, 0, ...u32(1), ...u32(2), ...u32(3 * 3600)];
    data.push(...new Array(16).fill(0), ...new Array(200).fill(100));
    expect(
      decodeWorkout(Uint8Array.from(data))?.heartRatePerMinute,
    ).toHaveLength(120);
  });

  it("today's totals, day snapshot and history", () => {
    expect(
      decodeTodayTotals(
        Uint8Array.from([...u32(5000), ...u32(37), ...u32(1805), ...u32(3600)]),
      ),
    ).toEqual({ steps: 5000, distanceRaw: 37, kcal: 180.5, seconds: 3600 });

    const snapshot = [...u32(1234), ...u32(456), ...u32(9), 88, 0, 0, 0, 0];
    expect(decodeDaySnapshot(Uint8Array.from(snapshot))).toEqual({
      steps: 1234,
      kcal: 45.6,
      distanceRaw: 9,
      heartRate: 88,
      spo2: null,
    });

    const hourly = Array.from({ length: 24 }, (_, h) => u16(h * 10)).flat();
    const day = decodeHistoryDay(
      Uint8Array.from([
        ...u32(1),
        ...u32(2760),
        ...u32(20),
        ...u32(100),
        ...u32(5),
        ...hourly,
      ]),
    );
    expect(day.steps).toBe(2760);
    expect(day.stepsByHour[23]).toBe(230);
  });

  it("reads watch times as local wall clock", () => {
    expect(wallClock(clock("2026-03-01T00:00:05"))).toBe("2026-03-01T00:00:05");
    expect(wallClock(0)).toBeNull();
    // largest u32 still decodes
    expect(
      decodeTodayTotals(Uint8Array.from(new Array(16).fill(0xff))).steps,
    ).toBe(0xffffffff);
  });
});

describe("watchDay", () => {
  const stepsByHour = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    steps: hour === 7 ? 1000 : hour === 18 ? 500 : 0,
    kcal: hour === 7 ? 40.2 : hour === 18 ? 20.1 : 0,
  }));
  const heartRate = new Array<number | null>(48).fill(null);
  heartRate[14] = 60;
  heartRate[15] = 90;
  heartRate[36] = 75;

  it("builds the shared day model with the phone's offset", () => {
    const day = watchDay(
      {
        date: "2026-01-11",
        stepsByHour,
        heartRate,
        sleep: {
          awakeMinutes: 20,
          lightMinutes: 300,
          deepMinutes: 90,
          start: "2026-01-10T23:10:00",
          end: "2026-01-11T06:40:00",
          segments: new Uint8Array(),
          fromSegments: false,
        },
        workout: null,
      },
      { utcOffsetMinutes: -180 },
    );
    expect(day).toEqual({
      date: "2026-01-11",
      steps: { value: 1500, source: "K22", bySource: { K22: 1500 } },
      distanceMeters: null,
      activeEnergyKcal: { value: 60.3, source: "K22", bySource: { K22: 60.3 } },
      heartRate: { source: "K22", samples: 3, min: 60, average: 75, max: 90 },
      sleep: {
        source: "K22",
        start: "2026-01-10T23:10:00-03:00",
        end: "2026-01-11T06:40:00-03:00",
        inBedMinutes: 410,
        asleepMinutes: 390,
        stages: { core: 300, deep: 90, awake: 20 },
        bySource: { K22: 390 },
      },
      workouts: [],
    });
  });

  it("keeps the last workout only on the day it started", () => {
    const workout = decodeWorkout(
      Uint8Array.from([
        3,
        0,
        0,
        0,
        ...u32(clock("2026-01-11T18:00:00")),
        ...u32(clock("2026-01-11T18:30:00")),
        ...u32(1800),
        ...new Array(16).fill(0),
      ]),
    );
    const opts = { utcOffsetMinutes: 60, source: "my watch" };
    const today = watchDay({ date: "2026-01-11", workout }, opts);
    expect(today.workouts).toEqual([
      {
        type: "watch sport 3",
        sport: "other",
        source: "my watch",
        start: "2026-01-11T18:00:00+01:00",
        end: "2026-01-11T18:30:00+01:00",
        durationSeconds: 1800,
        distanceMeters: 0,
        energyKcal: 0,
      },
    ]);
    expect(today.steps).toBeNull();
    expect(watchDay({ date: "2026-01-12", workout }, opts).workouts).toEqual(
      [],
    );
    expect(() =>
      watchDay({ date: "2026-01-12" }, { utcOffsetMinutes: 9999 }),
    ).toThrow(/OffsetMinutes out of range/);
  });
});

describe("parseCapture", () => {
  const hex = (b: Uint8Array) =>
    [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");
  const steps = new Array(96).fill(0);
  steps.splice(5 * 4, 4, ...u16(800), ...u16(300));
  const stepsFrame = answer(0x4a, steps);
  const hr = new Array(48).fill(0);
  hr[12] = 64;

  it("reads answers from a log, joining split notifications", () => {
    const log = [
      `-> ${hex(readRequest("stepsByHour"))}  (steps)`,
      `<- ${hex(stepsFrame.slice(0, 30))}`,
      `<- ${hex(stepsFrame.slice(30))}`,
      "steps: ok at 06:50",
      `<- ${hex(answer(0x5f, hr)).replaceAll(" ", "")}`,
      `<- ${hex(answer(0x4f, [0]))}`,
    ].join("\n");
    const frames = parseCapture(log);
    expect(frames.map((f) => f.cmd)).toEqual([0x4a, 0x5f, 0x4f]);

    const r = readingFromFrames(frames, "2026-01-11");
    expect(r.stepsByHour?.[5]).toEqual({ hour: 5, steps: 800, kcal: 30 });
    expect(r.heartRate?.[12]).toBe(64);
    expect(r.sleep).toBeNull();
    expect(r.workout).toBeUndefined();
  });

  it("drops frames with a bad checksum", () => {
    const bad = stepsFrame.slice();
    bad[bad.length - 1] = (bad.at(-1) ?? 0) ^ 1;
    expect(parseCapture(hex(bad))).toEqual([]);
  });
});

describe("distance", () => {
  it("comes in tenths of a metre", () => {
    expect(distanceMeters(15142)).toBe(1514.2);
    expect(distanceMeters(0)).toBe(0);
  });
});
