import { readFile } from "node:fs/promises";
import type { Activity } from "@trainload/core";
import { readFit } from "@trainload/fit";
import {
  decoupling,
  type HeartRateProfile,
  timeInZones,
  trimp,
} from "@trainload/hr";
import { analyzeRide, type RideReport } from "@trainload/power";
import { formatReport } from "../format.ts";
import type { Io } from "../io.ts";
import { heartRateProfile, numberOption, type Values } from "../options.ts";

export interface HeartRateSummary {
  readonly average: number;
  readonly max: number;
  /** Only when the activity also has power. */
  readonly decouplingPercent: number | null;
  /** Only with --rest-hr, --max-hr and --sex. */
  readonly trimp?: number;
  readonly secondsInZones?: number[];
}

export type AnalyzeReport = RideReport & { heartRate?: HeartRateSummary };

export async function analyzeCommand(
  file: string | undefined,
  values: Values,
  io: Io,
): Promise<number> {
  if (file === undefined) {
    io.err("analyze needs a .FIT file. See trainload --help.");
    return 1;
  }
  if ((values.cp === undefined) !== (values.wprime === undefined)) {
    io.err(
      "Pass both --cp and --wprime, or neither (to fit them from the ride).",
    );
    return 1;
  }
  const profile = heartRateProfile(values);
  const parsed = readFit(new Uint8Array(await readFile(file)));
  if (!parsed.ok) {
    io.err(`Could not read ${file}: ${parsed.error}`);
    return 1;
  }

  const given =
    values.cp === undefined
      ? {}
      : {
          cp: numberOption(values.cp, 0),
          wPrime: numberOption(values.wprime, 0),
        };
  const ride = analyzeRide(parsed.activity, parsed.quality, given);
  const heartRate = summarizeHeartRate(parsed.activity, profile);
  const report: AnalyzeReport = heartRate ? { ...ride, heartRate } : ride;

  if (values.json) io.out(JSON.stringify(report, null, 2));
  else for (const line of formatReport(report)) io.out(line);
  return 0;
}

function summarizeHeartRate(
  activity: Activity,
  profile: HeartRateProfile | undefined,
): HeartRateSummary | undefined {
  const hr = activity.streams.heartRate;
  if (hr === undefined) return undefined;
  const known = hr.filter((v): v is number => v !== null);
  if (known.length === 0) return undefined;

  const power = activity.streams.power;
  return {
    average: known.reduce((a, b) => a + b, 0) / known.length,
    max: Math.max(...known),
    decouplingPercent: power === undefined ? null : decoupling(power, hr),
    ...(profile === undefined
      ? {}
      : {
          trimp: trimp(hr, profile),
          secondsInZones: timeInZones(hr, profile.maxHr),
        }),
  };
}
