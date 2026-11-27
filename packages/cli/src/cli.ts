import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import type { Activity, DataQuality } from "@trainload/core";
import { readFit, writeFitRide } from "@trainload/fit";
import {
  type CurvePoint,
  detectEfforts,
  fitCriticalPower,
  powerCurve,
  syntheticRide,
  wPrimeBalance,
} from "@trainload/power";

export interface Io {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const HELP = `trainload: Critical Power, W′ and W′ balance from .FIT files

Usage:
  trainload analyze <file.fit> [--cp <W> --wprime <J>] [--json]
  trainload demo [--out <file.fit>] [--cp <W>] [--wprime <J>] [--seed <n>]

analyze  Read a ride, print its power curve, fit CP and W′ from it,
         then W′ balance and sustained efforts. --cp/--wprime use your
         known values instead of fitting them from this one ride.
demo     Write a synthetic ride from a known CP and W′ (default 300 W,
         20000 J), so you can try analyze without a power meter.`;

/** Runs a command and returns the process exit code. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      cp: { type: "string" },
      wprime: { type: "string" },
      out: { type: "string" },
      seed: { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, file] = positionals;

  try {
    return await dispatch(command, file, values, io);
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

interface Values {
  cp?: string | undefined;
  wprime?: string | undefined;
  out?: string | undefined;
  seed?: string | undefined;
  json?: boolean | undefined;
  help?: boolean | undefined;
}

async function dispatch(
  command: string | undefined,
  file: string | undefined,
  values: Values,
  io: Io,
): Promise<number> {
  if (values.help || command === undefined) {
    io.out(HELP);
    return command === undefined && !values.help ? 1 : 0;
  }

  if (command === "demo") {
    const cp = numberOption(values.cp, 300);
    const wPrime = numberOption(values.wprime, 20_000);
    const out = values.out ?? "synthetic-ride.fit";
    const ride = syntheticRide(
      { cp, wPrime },
      { noiseWatts: 10, seed: numberOption(values.seed, 1) },
    );
    await writeFile(out, writeFitRide(ride, { startTime: Date.now() }));
    io.out(`Wrote ${out}: ${ride.length} s, CP ${cp} W, W′ ${wPrime} J.`);
    io.out(`Now run: trainload analyze ${out}`);
    return 0;
  }

  if (command === "analyze") {
    if (file === undefined) {
      io.err("analyze needs a .FIT file. See trainload --help.");
      return 1;
    }
    const parsed = readFit(new Uint8Array(await readFile(file)));
    if (!parsed.ok) {
      io.err(`Could not read ${file}: ${parsed.error}`);
      return 1;
    }
    if ((values.cp === undefined) !== (values.wprime === undefined)) {
      io.err(
        "Pass both --cp and --wprime, or neither (to fit them from the ride).",
      );
      return 1;
    }
    const given =
      values.cp === undefined
        ? {}
        : {
            cp: numberOption(values.cp, 0),
            wPrime: numberOption(values.wprime, 0),
          };
    const report = analyze(parsed.activity, parsed.quality, given);
    if (values.json) io.out(JSON.stringify(report, null, 2));
    else for (const line of formatReport(report)) io.out(line);
    return 0;
  }

  io.err(`Unknown command "${command}". See trainload --help.`);
  return 1;
}

function numberOption(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`Expected a positive number, got "${value}".`);
  }
  return n;
}

export interface Report {
  readonly sport: string;
  readonly startTime: string;
  readonly durationSeconds: number;
  readonly quality: DataQuality;
  readonly curve: readonly CurvePoint[];
  readonly model:
    | {
        readonly source: "given" | "fitted";
        readonly cp: number;
        readonly wPrime: number;
        readonly r2?: number;
      }
    | { readonly source: "none"; readonly reason: string };
  readonly minWPrimeBalance?: {
    readonly joules: number;
    readonly second: number;
  };
  readonly efforts?: ReturnType<typeof detectEfforts>;
}

export function analyze(
  activity: Activity,
  quality: DataQuality,
  given: { cp?: number | undefined; wPrime?: number | undefined },
): Report {
  const power = activity.streams.power;
  const base = {
    sport: activity.sport,
    startTime: activity.startTime.toISOString(),
    durationSeconds: activity.durationSeconds,
    quality,
  };
  if (power === undefined) {
    return {
      ...base,
      curve: [],
      model: { source: "none", reason: "this activity has no power data" },
    };
  }

  const curve = powerCurve(power);
  let model: Report["model"];
  if (given.cp !== undefined && given.wPrime !== undefined) {
    model = { source: "given", cp: given.cp, wPrime: given.wPrime };
  } else {
    const fit = fitCriticalPower(curve);
    model = fit.ok
      ? { source: "fitted", cp: fit.cp, wPrime: fit.wPrime, r2: fit.r2 }
      : { source: "none", reason: fit.reason };
  }
  if (model.source === "none") return { ...base, curve, model };

  const balance = wPrimeBalance(power, model.cp, model.wPrime);
  let second = 0;
  balance.forEach((b, i) => {
    if (b < (balance[second] ?? Number.POSITIVE_INFINITY)) second = i;
  });
  return {
    ...base,
    curve,
    model,
    minWPrimeBalance: { joules: balance[second] ?? model.wPrime, second },
    efforts: detectEfforts(power, { thresholdWatts: model.cp }),
  };
}

export function formatReport(r: Report): string[] {
  const lines = [
    `${r.sport} · ${r.startTime} · ${clock(r.durationSeconds)}`,
    "",
    "Data quality",
  ];
  for (const [channel, q] of Object.entries(r.quality)) {
    lines.push(
      `  ${channel.padEnd(10)} ${q.spikesRemoved} spikes removed, ${q.secondsInterpolated} s interpolated, ${q.secondsMissing} s missing`,
    );
  }
  if (r.curve.length > 0) {
    lines.push("", "Power curve (best average)");
    for (const p of r.curve) {
      lines.push(`  ${clock(p.seconds).padStart(8)}  ${Math.round(p.watts)} W`);
    }
  }
  lines.push("");
  if (r.model.source === "none") {
    lines.push(`No CP/W′: ${r.model.reason}.`);
    return lines;
  }
  const r2 = r.model.r2 === undefined ? "" : ` (r² ${r.model.r2.toFixed(3)})`;
  lines.push(
    `Model (${r.model.source}): CP ${Math.round(r.model.cp)} W, W′ ${(r.model.wPrime / 1000).toFixed(1)} kJ${r2}`,
  );
  if (r.model.source === "fitted") {
    lines.push(
      "  From this ride only: valid if it contains maximal 3–20 min efforts.",
    );
  }
  if (r.minWPrimeBalance) {
    lines.push(
      `Lowest W′ balance: ${(r.minWPrimeBalance.joules / 1000).toFixed(1)} kJ at ${clock(r.minWPrimeBalance.second)}`,
    );
  }
  if (r.efforts && r.efforts.length > 0) {
    lines.push("", "Efforts above CP (work already done before each)");
    for (const e of r.efforts) {
      lines.push(
        `  ${clock(e.start).padStart(8)}  ${clock(e.seconds).padStart(6)} at ${Math.round(e.averageWatts)} W, after ${Math.round(e.workBeforeKJ)} kJ`,
      );
    }
  }
  return lines;
}

function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
