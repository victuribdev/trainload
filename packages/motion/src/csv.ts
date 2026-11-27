import type { Samples } from "./signal.ts";

// Phone logger apps don't agree on a format. The parser goes by the header:
// a time column (seconds_elapsed, time, timestamp...) and x, y, z columns in
// any order ("x", "Acceleration x (m/s^2)", "gyroX"...). The time unit is
// guessed from the typical gap between rows: phones log every 1–100 ms, so
// that range in s, ms, µs or ns doesn't overlap. Anything else is an error.

export type CsvResult =
  | {
      readonly ok: true;
      readonly samples: Samples;
      readonly timeUnit: "s" | "ms" | "us" | "ns";
    }
  | { readonly ok: false; readonly error: string };

export function parseMotionCsv(text: string): CsvResult {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const headerLine = lines[0];
  if (headerLine === undefined) return { ok: false, error: "Empty file." };
  const delimiter = [",", ";", "\t"].reduce((best, d) =>
    headerLine.split(d).length > headerLine.split(best).length ? d : best,
  );
  const header = headerLine
    .split(delimiter)
    .map((h) => h.trim().replace(/^"|"$/g, ""));

  const lower = header.map((h) => h.toLowerCase());
  const elapsed = lower.findIndex((h) => h.includes("seconds_elapsed"));
  const time =
    elapsed >= 0
      ? elapsed
      : lower.findIndex((h) => /^(time|timestamp|t)\b/.test(h));
  const axis = (name: "x" | "y" | "z") =>
    header.findIndex((h) => {
      const words = h.toLowerCase().replace(/\(.*?\)/g, " ");
      return (
        new RegExp(`(^|[^a-z])${name}([^a-z]|$)`).test(words) ||
        new RegExp(`[a-z]${name.toUpperCase()}$`).test(h)
      );
    });
  const cols = { t: time, x: axis("x"), y: axis("y"), z: axis("z") };
  const missing = Object.entries(cols)
    .filter(([, i]) => i < 0)
    .map(([k]) => (k === "t" ? "time" : k));
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Missing ${missing.join(", ")} column. Header was: ${header.join(", ")}`,
    };
  }

  const rows: number[][] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(delimiter).map((c) => c.replace(/"/g, ""));
    const row = [cols.t, cols.x, cols.y, cols.z].map((i) => Number(cells[i]));
    if (row.every(Number.isFinite)) rows.push(row);
  }
  rows.sort((a, b) => (a[0] as number) - (b[0] as number));
  const unique = rows.filter((r, i) => i === 0 || r[0] !== rows[i - 1]?.[0]);
  if (unique.length < 2) return { ok: false, error: "Fewer than 2 rows." };

  const gaps = unique
    .slice(1)
    .map((r, i) => (r[0] as number) - (unique[i]?.[0] as number))
    .sort((a, b) => a - b);
  const gap = gaps[Math.floor(gaps.length / 2)] as number;
  const unit =
    elapsed >= 0 || gap < 0.5
      ? "s"
      : gap < 500
        ? "ms"
        : gap < 5e5
          ? "us"
          : "ns";
  const toSeconds = { s: 1, ms: 1e-3, us: 1e-6, ns: 1e-9 }[unit];
  const t0 = unique[0]?.[0] as number;

  return {
    ok: true,
    timeUnit: unit,
    samples: {
      t: unique.map((r) => ((r[0] as number) - t0) * toSeconds),
      x: unique.map((r) => r[1] as number),
      y: unique.map((r) => r[2] as number),
      z: unique.map((r) => r[3] as number),
    },
  };
}
