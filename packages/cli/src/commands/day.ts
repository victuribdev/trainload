import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { isDay, summarizeHealthExport } from "@trainload/apple-health";
import {
  parseCapture,
  readingFromFrames,
  watchDay,
} from "@trainload/ble-watch";
import { type DayMetric, type DaySummary, mergeDays } from "@trainload/core";
import { clock } from "../format.ts";
import type { Io } from "../io.ts";
import type { Values } from "../options.ts";

export async function dayCommand(values: Values, io: Io): Promise<number> {
  if (values.health === undefined && values.watch === undefined) {
    io.err(
      "Usage: trainload day [--date YYYY-MM-DD] [--health <export.xml>] [--watch <capture.txt>] [--utc-offset=<min>] [--json]",
    );
    return 1;
  }
  const date = values.date ?? localDate(new Date());
  if (!isDay(date)) {
    throw new Error(`--date must be a date like 2026-11-28, got "${date}".`);
  }
  const offset = utcOffset(values["utc-offset"], date);

  const days: DaySummary[] = [];
  if (values.health !== undefined) {
    const s = await summarizeHealthExport(createReadStream(values.health), {
      from: date,
      to: date,
    });
    days.push(...s.days);
  }
  if (values.watch !== undefined) {
    const frames = parseCapture(await readFile(values.watch, "utf8"));
    if (frames.length === 0) {
      throw new Error(`${values.watch}: no watch frames found.`);
    }
    days.push(
      watchDay(readingFromFrames(frames, date), { utcOffsetMinutes: offset }),
    );
  }
  const day = days.length > 0 ? mergeDays(days) : null;
  if (values.json) io.out(JSON.stringify(day, null, 2));
  else for (const line of formatDay(date, day)) io.out(line);
  return 0;
}

export function formatDay(date: string, d: DaySummary | null): string[] {
  if (!d) return [date, "", "No data for this day."];
  const lines = [date, ""];
  const row = (label: string, value: string) =>
    lines.push(`${label.padEnd(11)}${value}`);

  row(
    "Steps",
    metric(d.steps, (v) => v.toLocaleString("en-US")),
  );
  row(
    "Distance",
    metric(d.distanceMeters, (v) => `${(v / 1000).toFixed(2)} km`),
  );
  row(
    "Energy",
    metric(d.activeEnergyKcal, (v) => `${Math.round(v)} kcal`),
  );
  const hr = d.heartRate;
  row(
    "Heart rate",
    hr
      ? `avg ${Math.round(hr.average)} bpm (${hr.min}–${hr.max}), ${hr.samples} readings · ${hr.source}`
      : "-",
  );
  const s = d.sleep;
  if (!s) row("Sleep", "-");
  else {
    const stages = Object.entries(s.stages)
      .filter(([k]) => k !== "inBed")
      .map(([k, m]) => `${k} ${hours(m ?? 0)}`)
      .join(", ");
    const main =
      s.asleepMinutes > 0
        ? `${hours(s.asleepMinutes)} asleep`
        : `${hours(s.inBedMinutes)} in bed`;
    row(
      "Sleep",
      `${main}, ${s.start.slice(11, 16)}–${s.end.slice(11, 16)}${stages ? ` (${stages})` : ""} · ${s.source}`,
    );
  }
  if (d.workouts.length === 0) row("Workouts", "-");
  for (const [i, w] of d.workouts.entries()) {
    row(
      i === 0 ? "Workouts" : "",
      `${w.start.slice(11, 16)} ${w.type} ${clock(w.durationSeconds)} · ${w.source}`,
    );
  }
  return lines;
}

function metric(m: DayMetric | null, fmt: (v: number) => string): string {
  if (!m) return "-";
  const others = Object.entries(m.bySource)
    .filter(([s]) => s !== m.source)
    .map(([s, v]) => `${s} ${fmt(v)}`);
  const also = others.length > 0 ? ` (also ${others.join(", ")})` : "";
  return `${fmt(m.value)} · ${m.source}${also}`;
}

function hours(minutes: number): string {
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Minutes from UTC; default is this computer's offset on that date. */
function utcOffset(value: string | undefined, date: string): number {
  if (value === undefined) {
    return -new Date(`${date}T12:00:00`).getTimezoneOffset();
  }
  const n = Number(value);
  if (!Number.isInteger(n)) {
    throw new Error(`--utc-offset must be whole minutes, got "${value}".`);
  }
  return n;
}
