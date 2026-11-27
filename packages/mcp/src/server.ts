import { readdir, readFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readFit } from "@trainload/fit";
import {
  analyzeRide,
  fitCriticalPower,
  mergeCurves,
  powerCurve,
} from "@trainload/power";
import { z } from "zod";

export interface ServerOptions {
  /** Tools can only read files inside this folder. */
  readonly root: string;
}

export function createServer({ root }: ServerOptions): McpServer {
  const base = resolve(root);
  const server = new McpServer({ name: "trainload", version: "0.1.0" });

  const inside = (path: string) => {
    const full = resolve(base, path);
    const rel = relative(base, full);
    if (rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error(`${path} is outside the allowed folder`);
    }
    return full;
  };

  const load = async (path: string) => {
    const parsed = readFit(new Uint8Array(await readFile(inside(path))));
    if (!parsed.ok) throw new Error(`${path}: ${parsed.error}`);
    return parsed;
  };

  server.registerTool(
    "list_fit_files",
    {
      description: "List .FIT activity files in the allowed folder.",
      inputSchema: { folder: z.string().default(".") },
    },
    async ({ folder }) => {
      const entries = await readdir(inside(folder), { recursive: true });
      const files = entries
        .filter((f) => f.toLowerCase().endsWith(".fit"))
        .map((f) => join(folder, f).replaceAll("\\", "/"));
      return json({ files });
    },
  );

  server.registerTool(
    "analyze_ride",
    {
      description:
        "Analyse one ride: data quality, power curve, Critical Power and W′ (fitted from the ride, or the values given), lowest W′ balance, and efforts above CP with the kJ done before each.",
      inputSchema: {
        path: z.string(),
        cp: z.number().positive().optional(),
        wPrime: z.number().positive().optional(),
      },
    },
    async ({ path, cp, wPrime }) => {
      const parsed = await load(path);
      return json(analyzeRide(parsed.activity, parsed.quality, { cp, wPrime }));
    },
  );

  server.registerTool(
    "critical_power",
    {
      description:
        "Fit Critical Power and W′ from several rides, using the best effort per duration across all of them. More reliable than one ride.",
      inputSchema: { paths: z.array(z.string()).min(1) },
    },
    async ({ paths }) => {
      const curves = [];
      for (const path of paths) {
        const power = (await load(path)).activity.streams.power;
        if (power !== undefined) curves.push(powerCurve(power));
      }
      const curve = mergeCurves(curves);
      return json({
        ridesWithPower: curves.length,
        curve,
        fit: fitCriticalPower(curve),
      });
    },
  );

  return server;
}

function json(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}
