import { createReadStream } from "node:fs";
import {
  type HealthSummary,
  isDay,
  summarizeHealthExport,
} from "@trainload/apple-health";
import type { DaySummary } from "@trainload/core";
import { clock } from "../format.ts";
import type { Io } from "../io.ts";
import type { Values } from "../options.ts";

export async function healthCommand(
  file: string | undefined,
  values: Values,
  io: Io,
): Promise<number> {
  if (file === undefined) {
    io.err(
      "Usage: trainload health <export.xml> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--json]",
    );
    return 1;
  }
  for (const flag of ["from", "to"] as const) {
    const v = values[flag];
    if (v !== undefined && !isDay(v)) {
      throw new Error(`--${flag} must be a date like 2026-11-28, got "${v}".`);
    }
  }
  const summary = await summarizeHealthExport(createReadStream(file), {
    ...(values.from === undefined ? {} : { from: values.from }),
    ...(values.to === undefined ? {} : { to: values.to }),
  });
  if (values.json) io.out(JSON.stringify(summary, null, 2));
  else for (const line of formatHealth(summary)) io.out(line);
  return 0;
}

export function formatHealth(s: HealthSummary): string[] {
  if (s.days.length === 0) return ["No data in this range."];
  const lines = ["date         steps     km   sleep    workouts"];
  for (const d of s.days) {
    const steps = d.steps ? d.steps.value.toLocaleString("en-US") : "-";
    const km = d.distanceMeters
      ? (d.distanceMeters.value / 1000).toFixed(2)
      : "-";
    lines.push(
      `${d.date}  ${steps.padStart(6)}  ${km.padStart(5)}   ${sleep(d).padEnd(7)}  ${workouts(d)}`.trimEnd(),
    );
  }
  lines.push("", "Each value comes from one source, never a sum of sources:");
  for (const [metric, days] of sourceUse(s)) {
    const used = [...days].map(([src, n]) => `${src} (${n} d)`).join(", ");
    lines.push(`  ${metric.padEnd(6)} ${used}`);
  }
  if (s.duplicates > 0) {
    lines.push(`Skipped ${s.duplicates} duplicate records.`);
  }
  return lines;
}

function sleep(d: DaySummary): string {
  if (!d.sleep) return "-";
  const { asleepMinutes, inBedMinutes } = d.sleep;
  return asleepMinutes > 0
    ? hours(asleepMinutes)
    : `${hours(inBedMinutes)} bed`;
}

function hours(minutes: number): string {
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

function workouts(d: DaySummary): string {
  return d.workouts
    .map((w) => `${w.type} ${clock(w.durationSeconds)}`)
    .join(", ");
}

function sourceUse(s: HealthSummary): Map<string, Map<string, number>> {
  const use = new Map<string, Map<string, number>>();
  const add = (metric: string, source: string | undefined) => {
    if (source === undefined) return;
    const m = use.get(metric) ?? new Map<string, number>();
    m.set(source, (m.get(source) ?? 0) + 1);
    use.set(metric, m);
  };
  for (const d of s.days) {
    add("steps", d.steps?.source);
    add("km", d.distanceMeters?.source);
    add("sleep", d.sleep?.source);
  }
  return use;
}
