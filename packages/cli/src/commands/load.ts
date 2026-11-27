import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { readFit } from "@trainload/fit";
import {
  activityLoad,
  type DayLoad,
  dailyLoads,
  type LoadBasis,
  type LoadPoint,
  loadSeries,
} from "@trainload/load";
import { formatLoad } from "../format.ts";
import type { Io } from "../io.ts";
import { heartRateProfile, numberOption, type Values } from "../options.ts";

export type LoadReport = Partial<Record<LoadBasis, LoadPoint[]>> & {
  readonly skipped: string[];
};

export async function loadCommand(
  folder: string | undefined,
  values: Values,
  io: Io,
): Promise<number> {
  if (folder === undefined) {
    io.err("load needs a folder of .FIT files. See trainload --help.");
    return 1;
  }
  const heartRate = heartRateProfile(values);
  const cp = values.cp === undefined ? undefined : numberOption(values.cp, 0);
  if (cp === undefined && heartRate === undefined) {
    io.err(
      "load needs --cp (power) and/or --rest-hr, --max-hr, --sex (heart rate).",
    );
    return 1;
  }
  const days = numberOption(values.days, 14);

  const files = (await readdir(folder, { recursive: true }))
    .filter((f) => f.toLowerCase().endsWith(".fit"))
    .sort();
  const byBasis: Partial<Record<LoadBasis, DayLoad[]>> = {};
  const skipped: string[] = [];

  for (const file of files) {
    const parsed = readFit(new Uint8Array(await readFile(join(folder, file))));
    const load = parsed.ok
      ? activityLoad(parsed.activity, {
          ...(cp === undefined ? {} : { cp }),
          ...(heartRate === undefined ? {} : { heartRate }),
        })
      : null;
    if (!parsed.ok || load === null) {
      skipped.push(file);
      continue;
    }
    const entries = byBasis[load.basis] ?? [];
    entries.push({
      date: parsed.activity.startTime.toISOString().slice(0, 10),
      volume: load.volume,
      intensity: load.intensity,
    });
    byBasis[load.basis] = entries;
  }

  const report: Record<string, unknown> = { skipped };
  for (const [basis, entries] of Object.entries(byBasis)) {
    report[basis] = loadSeries(dailyLoads(entries)).slice(-days);
  }
  if (values.json) io.out(JSON.stringify(report, null, 2));
  else for (const line of formatLoad(report as LoadReport)) io.out(line);
  return 0;
}
