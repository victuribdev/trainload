import type { AnalyzeReport } from "./commands/analyze.ts";
import type { LoadReport } from "./commands/load.ts";

export function formatReport(r: AnalyzeReport): string[] {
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

  if (r.heartRate) {
    const hr = r.heartRate;
    lines.push(
      "",
      `Heart rate: avg ${Math.round(hr.average)}, max ${hr.max} bpm`,
    );
    if (hr.decouplingPercent !== null) {
      lines.push(`  Decoupling (Pw:HR): ${hr.decouplingPercent.toFixed(1)}%`);
    }
    if (hr.trimp !== undefined) lines.push(`  TRIMP: ${Math.round(hr.trimp)}`);
    if (hr.secondsInZones) {
      const zones = hr.secondsInZones.map((s, i) => `Z${i + 1} ${clock(s)}`);
      lines.push(`  ${zones.join("  ")}`);
    }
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

const UNITS = { power: "kJ", heartRate: "TRIMP" } as const;

export function formatLoad(r: LoadReport): string[] {
  const lines: string[] = [];
  for (const basis of ["power", "heartRate"] as const) {
    const points = r[basis];
    if (!points || points.length === 0) continue;
    lines.push(
      `Load from ${basis === "power" ? "power" : "heart rate"} (${UNITS[basis]})`,
      "  date         volume 14d   volume 56d   intensity 14d",
    );
    for (const p of points) {
      lines.push(
        `  ${p.date}   ${fmt(p.volumeShort)}   ${fmt(p.volumeLong)}   ${fmt(p.intensityShort)}`,
      );
    }
    lines.push("");
  }
  if (r.skipped.length > 0) {
    lines.push(
      `Skipped (unreadable or no usable data): ${r.skipped.join(", ")}`,
    );
  }
  return lines;
}

function fmt(n: number): string {
  return n.toFixed(1).padStart(10);
}

export function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
