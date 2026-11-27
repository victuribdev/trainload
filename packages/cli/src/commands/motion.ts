import { readFile } from "node:fs/promises";
import {
  type AccelUnits,
  analyzeMotion,
  type MotionReport,
  parseMotionCsv,
  type Samples,
  type Sport,
} from "@trainload/motion";
import { clock } from "../format.ts";
import type { Io } from "../io.ts";
import type { Values } from "../options.ts";

const SPORTS: readonly Sport[] = ["walk", "tennis", "skate"];

export async function motionCommand(
  sport: string | undefined,
  file: string | undefined,
  values: Values,
  io: Io,
): Promise<number> {
  if (!SPORTS.includes(sport as Sport) || file === undefined) {
    io.err(
      "Usage: trainload motion <walk|tennis|skate> <accel.csv> [--gyro <gyro.csv>]",
    );
    return 1;
  }
  const units = values.units;
  if (units !== undefined && units !== "g" && units !== "m/s2") {
    throw new Error(`--units must be "g" or "m/s2", got "${units}".`);
  }

  const accel = await readCsv(file);
  const gyro =
    values.gyro === undefined ? undefined : await readCsv(values.gyro);
  const result = analyzeMotion(sport as Sport, {
    accel,
    ...(gyro === undefined ? {} : { gyro }),
    ...(units === undefined ? {} : { units: units as AccelUnits }),
  });
  if (!result.ok) {
    io.err(result.error);
    return 1;
  }
  const { ok: _, ...report } = result;
  if (values.json) io.out(JSON.stringify(report, null, 2));
  else for (const line of formatMotion(report)) io.out(line);
  return 0;
}

async function readCsv(path: string): Promise<Samples> {
  const parsed = parseMotionCsv(await readFile(path, "utf8"));
  if (!parsed.ok) throw new Error(`${path}: ${parsed.error}`);
  return parsed.samples;
}

function formatMotion(r: MotionReport): string[] {
  const lines = [`${r.sport} · ${clock(r.seconds)} recorded`, ""];
  if (r.sport === "walk") {
    const cadence =
      r.steps.cadence === null
        ? ""
        : `, ${Math.round(r.steps.cadence)} steps/min`;
    lines.push(`Steps: ${r.steps.count}${cadence}`);
  } else if (r.sport === "tennis") {
    lines.push(
      `Swings: ${r.swings.count} (from ${r.swings.signal}, sensor on the wrist)`,
    );
    const unit = r.swings.signal === "gyro" ? "rad/s" : "m/s²";
    for (const s of r.swings.swings) {
      lines.push(
        `  ${clock(s.time).padStart(8)}  peak ${s.peak.toFixed(1)} ${unit}`,
      );
    }
  } else {
    const left = r.turns.turns.filter((t) => t.direction === "left").length;
    const right = r.turns.turns.filter((t) => t.direction === "right").length;
    const sides =
      r.turns.yawFrom === "gravity" ? ` (${left} left, ${right} right)` : "";
    const rhythm =
      r.turns.perMinute === null
        ? ""
        : `, ${Math.round(r.turns.perMinute)}/min while carving`;
    lines.push(
      `Turns: ${r.turns.count}${sides}${rhythm}`,
      `Pushes: ${r.pushes.count}`,
    );
  }
  lines.push("", "Experimental: tested on synthetic signals only.");
  return lines;
}
