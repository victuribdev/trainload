import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTROL, encodeFrame } from "@trainload/ble-watch";
import { writeFitRide } from "@trainload/fit";
import { type Samples, syntheticSkate, syntheticWalk } from "@trainload/motion";
import { afterAll, describe, expect, it } from "vitest";
import { run } from "./cli.ts";

const dir = await mkdtemp(join(tmpdir(), "trainload-"));
afterAll(() => rm(dir, { recursive: true, force: true }));

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) },
    out,
    err,
  };
}

describe("trainload CLI", () => {
  it("demo writes a ride that analyze turns back into CP and W′", async () => {
    const file = join(dir, "demo.fit");
    const demo = capture();
    expect(await run(["demo", "--out", file, "--cp", "260"], demo.io)).toBe(0);

    const analyze = capture();
    expect(await run(["analyze", file, "--json"], analyze.io)).toBe(0);
    const report = JSON.parse(analyze.out.join("\n"));
    expect(report.model.source).toBe("fitted");
    expect(Math.abs(report.model.cp - 260) / 260).toBeLessThan(0.02);
    expect(report.efforts).toHaveLength(7);
  });

  it("prints a readable report", async () => {
    const file = join(dir, "readable.fit");
    await run(["demo", "--out", file], capture().io);
    const { io, out } = capture();
    await run(["analyze", file], io);
    const text = out.join("\n");
    expect(text).toContain("Power curve");
    expect(text).toMatch(/Model \(fitted\): CP 30\d W/);
    expect(text).toContain("Efforts above CP");
  });

  it("uses known CP and W′ when given", async () => {
    const file = join(dir, "given.fit");
    await run(["demo", "--out", file], capture().io);
    const { io, out } = capture();
    await run(
      ["analyze", file, "--cp", "290", "--wprime", "15000", "--json"],
      io,
    );
    const report = JSON.parse(out.join("\n"));
    expect(report.model).toEqual({ source: "given", cp: 290, wPrime: 15000 });
  });

  it("fails clearly on a file that is not FIT", async () => {
    const { io, err } = capture();
    expect(await run(["analyze", import.meta.filename], io)).toBe(1);
    expect(err[0]).toContain("not a FIT file");
  });

  it("rejects --cp without --wprime, and non-numbers", async () => {
    const file = join(dir, "options.fit");
    await run(["demo", "--out", file], capture().io);
    const half = capture();
    expect(await run(["analyze", file, "--cp", "290"], half.io)).toBe(1);
    expect(half.err[0]).toContain("both --cp and --wprime");
    const nan = capture();
    expect(
      await run(["analyze", file, "--cp", "abc", "--wprime", "1"], nan.io),
    ).toBe(1);
    expect(nan.err[0]).toContain('got "abc"');
  });

  it("fails on an unknown command", async () => {
    const { io, err } = capture();
    expect(await run(["dance"], io)).toBe(1);
    expect(err[0]).toContain("Unknown command");
  });

  it("adds heart rate, TRIMP and zones to analyze", async () => {
    const file = join(dir, "tennis.fit");
    const heartRate = [
      ...new Array(1800).fill(130),
      ...new Array(600).fill(170),
    ];
    await writeFile(
      file,
      writeFitRide([], { startTime: 0, sport: "tennis", heartRate }),
    );
    const { io, out } = capture();
    const code = await run(
      [
        "analyze",
        file,
        "--rest-hr",
        "50",
        "--max-hr",
        "190",
        "--sex",
        "male",
        "--json",
      ],
      io,
    );
    expect(code).toBe(0);
    const report = JSON.parse(out.join("\n"));
    expect(report.sport).toBe("tennis");
    expect(report.model.source).toBe("none");
    expect(report.heartRate.max).toBe(170);
    expect(report.heartRate.trimp).toBeGreaterThan(0);
    expect(
      report.heartRate.secondsInZones.reduce((a: number, b: number) => a + b),
    ).toBe(2400);
  });

  it("builds daily load from a folder, by power and by heart rate", async () => {
    const folder = join(dir, "season");
    await mkdir(folder);
    const day = (n: number) => Date.UTC(2026, 10, n, 8);
    const ride = new Array(3600).fill(200);
    await writeFile(
      join(folder, "a.fit"),
      writeFitRide(ride, { startTime: day(1) }),
    );
    await writeFile(
      join(folder, "b.fit"),
      writeFitRide(ride, { startTime: day(3) }),
    );
    await writeFile(
      join(folder, "c.fit"),
      writeFitRide([], {
        startTime: day(2),
        sport: "tennis",
        heartRate: new Array(3600).fill(140),
      }),
    );
    await writeFile(join(folder, "broken.fit"), "not a fit file");

    const { io, out } = capture();
    const args = [
      "load",
      folder,
      "--cp",
      "250",
      "--rest-hr",
      "50",
      "--max-hr",
      "190",
      "--sex",
      "male",
      "--json",
    ];
    expect(await run(args, io)).toBe(0);
    const report = JSON.parse(out.join("\n"));
    expect(report.power.map((p: { date: string }) => p.date)).toEqual([
      "2026-11-01",
      "2026-11-02",
      "2026-11-03",
    ]);
    expect(report.heartRate).toHaveLength(1);
    expect(report.skipped).toEqual(["broken.fit"]);
  });

  it("asks for a profile before computing load", async () => {
    const { io, err } = capture();
    expect(await run(["load", dir], io)).toBe(1);
    expect(err[0]).toContain("--cp");
  });

  it("counts steps and skate turns from sensor CSV files", async () => {
    const csv = (s: Samples) =>
      [
        "seconds_elapsed,z,y,x",
        ...s.t.map((t, i) => `${t},${s.z[i]},${s.y[i]},${s.x[i]}`),
      ].join("\n");
    const walk = syntheticWalk({ seed: 2 });
    await writeFile(join(dir, "walk.csv"), csv(walk.accel));
    const steps = capture();
    expect(
      await run(["motion", "walk", join(dir, "walk.csv"), "--json"], steps.io),
    ).toBe(0);
    expect(JSON.parse(steps.out.join("\n")).steps.count).toBe(walk.steps);

    const ride = syntheticSkate({ seed: 2 });
    await writeFile(join(dir, "accel.csv"), csv(ride.accel));
    await writeFile(join(dir, "gyro.csv"), csv(ride.gyro));
    const skate = capture();
    const args = [
      "motion",
      "skate",
      join(dir, "accel.csv"),
      "--gyro",
      join(dir, "gyro.csv"),
    ];
    expect(await run(args, skate.io)).toBe(0);
    expect(skate.out.join("\n")).toContain(`Turns: ${ride.turns.length}`);

    const noGyro = capture();
    expect(
      await run(["motion", "skate", join(dir, "accel.csv")], noGyro.io),
    ).toBe(1);
    expect(noGyro.err[0]).toContain("gyroscope");
  });

  it("rejects an incomplete heart rate profile", async () => {
    const { io, err } = capture();
    expect(await run(["load", dir, "--max-hr", "190"], io)).toBe(1);
    expect(err[0]).toContain("--rest-hr, --max-hr and --sex");
  });

  it("summarizes an Apple Health export by day", async () => {
    const xml = fileURLToPath(
      new URL("../../apple-health/fixtures/export.xml", import.meta.url),
    );
    const text = capture();
    expect(await run(["health", xml, "--from", "2026-01-10"], text.io)).toBe(0);
    expect(text.out[1]).toMatch(
      /^2026-01-10\s+1,200\s+0\.80\s+-\s+Running 30:00$/,
    );
    expect(text.out[2]).toMatch(/^2026-01-11\s+300\s+-\s+7h00$/);
    expect(text.out.join("\n")).toContain("Skipped 2 duplicate records.");

    const json = capture();
    await run(["health", xml, "--to", "2026-01-09", "--json"], json.io);
    expect(JSON.parse(json.out.join("\n")).days).toHaveLength(1);

    const bad = capture();
    expect(await run(["health", xml, "--from", "28/11"], bad.io)).toBe(1);
    expect(bad.err[0]).toContain("--from must be a date");
  });

  it("joins the phone export and a watch capture for one day", async () => {
    const xml = fileURLToPath(
      new URL("../../apple-health/fixtures/export.xml", import.meta.url),
    );
    // made-up watch answers: 1,500 steps at 07h, heart rate 60 at 07:00
    const steps = new Array(96).fill(0);
    steps.splice(7 * 4, 4, 0xdc, 0x05, 0x64, 0x00);
    const hr = new Array(48).fill(0);
    hr[14] = 60;
    const hex = (cmd: number, data: number[]) =>
      [...encodeFrame(cmd, CONTROL.event, data)]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ");
    const watchFile = join(dir, "watch.txt");
    await writeFile(
      watchFile,
      [`<- ${hex(0x4a, steps)}`, `<- ${hex(0x5f, hr)}`].join("\n"),
    );

    const text = capture();
    const args = ["day", "--date", "2026-01-10", "--health", xml];
    expect(
      await run([...args, "--watch", watchFile, "--utc-offset=-180"], text.io),
    ).toBe(0);
    const out = text.out.join("\n");
    expect(out).toContain(
      "Steps      1,500 · K22 (also Phone 1,000, Watch·App 1,200)",
    );
    expect(out).toContain("Heart rate avg 80 bpm (60–100), 3 readings · Strap");
    expect(out).toContain("06:00 Running 30:00 · Phone");

    const json = capture();
    await run([...args, "--json"], json.io);
    expect(JSON.parse(json.out.join("\n")).steps.source).toBe("Watch·App");

    const none = capture();
    expect(await run(["day"], none.io)).toBe(1);
  });
});
