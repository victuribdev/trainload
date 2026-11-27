import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
});
