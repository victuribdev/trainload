import { watchDay } from "@trainload/ble-watch";
import { dayFromRaw } from "../watch/sync.ts";
import { keepEarlier, type RawSync, type StoredDay } from "./days.ts";

/**
 * The stored days are built from the watch's raw answers, kept on each day.
 * A sync, an import or a better decoder goes through `rebuild`, so nothing
 * the watch handed over is lost to a decoder that could not read it yet.
 */

/** Answers about one event (a workout, a night): the watch may send them once. */
const once = (key: string) => key === "workout" || key.startsWith("sleep");
const empty = (hex: string) => /^[0\s]*$/.test(hex);

/**
 * Adds a sync to a day's raw list. One-shot answers are kept when they say
 * something new; empty ones ("00") are dropped. Answers that grow during the
 * day (steps, heart rate) are kept from the newest sync only.
 */
export function addSync(
  list: readonly RawSync[] | undefined,
  entry: RawSync,
): RawSync[] {
  const before = list ?? [];
  if (before.some((s) => s.at === entry.at)) return [...before];
  const all = [...before, entry].sort((a, b) => a.at.localeCompare(b.at));
  const newest = new Map<string, number>();
  all.forEach((s, i) => {
    for (const k of Object.keys(s.answers)) if (!once(k)) newest.set(k, i);
  });
  const seen = new Set<string>();
  return all
    .map((s, i) => {
      const answers: Record<string, string> = {};
      for (const [k, h] of Object.entries(s.answers)) {
        if (once(k)) {
          if (empty(h) || seen.has(`${k} ${h}`)) continue;
          seen.add(`${k} ${h}`);
        } else if (newest.get(k) !== i) continue;
        answers[k] = h;
      }
      return { ...s, answers };
    })
    .filter((s) => Object.keys(s.answers).length > 0);
}

/**
 * Builds every day again from the raw answers, oldest sync first, over
 * what is stored (days saved before raw was kept have only that).
 */
export function rebuild(days: readonly StoredDay[]): StoredDay[] {
  const out = new Map(days.map((d) => [d.date, d]));
  const syncs = days
    .flatMap((d) => d.raw ?? [])
    .sort((a, b) => a.at.localeCompare(b.at));
  for (const s of syncs) {
    const r = dayFromRaw(s.answers, s);
    for (const d of [...r.nights, r.day]) {
      out.set(d.date, keepEarlier(d, out.get(d.date) ?? null));
    }
  }
  return [...out.values()];
}

/** Adds one sync's answers to the history and builds the days again. */
export function withSync(
  days: readonly StoredDay[],
  entry: RawSync,
): StoredDay[] {
  return withSyncs(days, [entry]);
}

function withSyncs(
  days: readonly StoredDay[],
  entries: readonly RawSync[],
): StoredDay[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const e of entries) {
    const day: StoredDay =
      byDate.get(e.date) ??
      watchDay({ date: e.date }, { utcOffsetMinutes: e.utcOffsetMinutes });
    byDate.set(e.date, { ...day, raw: addSync(day.raw, e) });
  }
  return rebuild([...byDate.values()]);
}

/** The days in `next` that differ from `prev`, to write only those. */
export function changed(
  prev: readonly StoredDay[],
  next: readonly StoredDay[],
): StoredDay[] {
  const old = new Map(prev.map((d) => [d.date, JSON.stringify(d)]));
  return next.filter((d) => old.get(d.date) !== JSON.stringify(d));
}

/**
 * Reads the text from "Send data" and adds the watch answers in it: the
 * last sync's and each day's. Summaries in the text are ignored; the days
 * are built from the answers, so the text can come from an older version.
 */
export function importText(
  days: readonly StoredDay[],
  text: string,
  utcOffsetMinutes: number,
): { days: StoredDay[]; syncs: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That is not the text from Send data.");
  }
  if (!isRecord(data) || data.app !== "trainload") {
    throw new Error("That is not the text from Send data.");
  }
  const entries: RawSync[] = [];
  const last = data.lastSync;
  if (isRecord(last)) {
    const e = rawSync({ ...last, answers: last.raw }, utcOffsetMinutes);
    if (e) entries.push(e);
  }
  for (const d of Array.isArray(data.days) ? data.days : []) {
    if (!isRecord(d) || !Array.isArray(d.raw)) continue;
    for (const s of d.raw) {
      const e = isRecord(s) ? rawSync(s, utcOffsetMinutes) : null;
      if (e) entries.push(e);
    }
  }
  if (entries.length === 0) {
    throw new Error("No watch answers in that text.");
  }
  return { days: withSyncs(days, entries), syncs: entries.length };
}

function rawSync(
  v: Record<string, unknown>,
  utcOffsetMinutes: number,
): RawSync | null {
  const { at, date, answers } = v;
  if (typeof at !== "string" || Number.isNaN(Date.parse(at))) return null;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return null;
  }
  if (!isRecord(answers)) return null;
  const hex: Record<string, string> = {};
  for (const [k, h] of Object.entries(answers)) {
    if (typeof h === "string" && /^[0-9a-f\s]*$/i.test(h)) hex[k] = h;
  }
  return {
    at,
    date,
    utcOffsetMinutes:
      typeof v.utcOffsetMinutes === "number"
        ? v.utcOffsetMinutes
        : utcOffsetMinutes,
    answers: hex,
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
