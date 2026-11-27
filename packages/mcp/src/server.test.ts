import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { writeFitRide } from "@trainload/fit";
import { syntheticRide } from "@trainload/power";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "./server.ts";

const root = await mkdtemp(join(tmpdir(), "trainload-mcp-"));
const client = new Client({ name: "test", version: "0" });

beforeAll(async () => {
  const athlete = { cp: 300, wPrime: 20_000 };
  // Two rides: short efforts in one, long efforts in the other.
  const short = syntheticRide(athlete, {
    efforts: [180, 300, 480],
    noiseWatts: 5,
  });
  const long = syntheticRide(athlete, {
    efforts: [600, 900, 1200],
    noiseWatts: 5,
  });
  await mkdir(join(root, "rides"));
  await writeFile(
    join(root, "rides/short.fit"),
    writeFitRide(short, { startTime: 0 }),
  );
  await writeFile(
    join(root, "rides/long.fit"),
    writeFitRide(long, { startTime: 0 }),
  );

  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer({ root }).connect(a);
  await client.connect(b);
});

afterAll(async () => {
  await client.close();
  await rm(root, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text: string }[];
  return { isError: result.isError === true, text: content[0]?.text ?? "" };
}

describe("trainload MCP server", () => {
  it("exposes three tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "analyze_ride",
      "critical_power",
      "list_fit_files",
    ]);
  });

  it("lists .FIT files", async () => {
    const { text } = await call("list_fit_files", { folder: "rides" });
    expect(JSON.parse(text).files).toHaveLength(2);
  });

  it("analyses one ride with given CP and W′", async () => {
    const { text } = await call("analyze_ride", {
      path: "rides/short.fit",
      cp: 300,
      wPrime: 20_000,
    });
    const report = JSON.parse(text);
    expect(report.model.source).toBe("given");
    expect(report.efforts).toHaveLength(3);
  });

  it("fits CP and W′ better from several rides than from one", async () => {
    const one = JSON.parse(
      (await call("critical_power", { paths: ["rides/short.fit"] })).text,
    );
    const both = JSON.parse(
      (
        await call("critical_power", {
          paths: ["rides/short.fit", "rides/long.fit"],
        })
      ).text,
    );
    expect(both.fit.ok).toBe(true);
    expect(Math.abs(both.fit.cp - 300) / 300).toBeLessThan(0.01);
    expect(Math.abs(both.fit.wPrime - 20_000) / 20_000).toBeLessThan(0.06);
    // The short ride has no maximal long efforts, so on its own CP comes out low.
    const oneError = one.fit.ok ? Math.abs(one.fit.cp - 300) : Infinity;
    expect(oneError).toBeGreaterThan(Math.abs(both.fit.cp - 300) * 5);
  });

  it("refuses paths outside the allowed folder", async () => {
    const result = await call("analyze_ride", { path: "../secret.fit" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("outside the allowed folder");
  });
});
