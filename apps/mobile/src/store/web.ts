import type { DaySummary } from "@trainload/core";
import { type Days, keepEarlier, type SyncLog } from "./days.ts";

/** The part of the browser's localStorage the store uses. */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const DAYS = "trainload.days";
const LAST_SYNC = "trainload.lastSync";

/**
 * Store for the web build. expo-sqlite on the web needs headers GitHub
 * Pages can't send, so the days go to localStorage as one JSON object.
 * It is per browser: clearing Bluefy's data clears the history.
 */
export class WebDayStore implements Days {
  readonly kv: KeyValue;

  constructor(kv: KeyValue) {
    this.kv = kv;
  }

  async init(): Promise<void> {}

  async save(day: DaySummary, log: SyncLog): Promise<DaySummary> {
    const all = this.#all();
    const merged = keepEarlier(day, all[day.date] ?? null);
    all[day.date] = merged;
    this.kv.setItem(DAYS, JSON.stringify(all));
    this.kv.setItem(LAST_SYNC, JSON.stringify(log));
    return merged;
  }

  async get(date: string): Promise<DaySummary | null> {
    return this.#all()[date] ?? null;
  }

  async recent(limit = 30): Promise<DaySummary[]> {
    return Object.values(this.#all())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, limit);
  }

  async lastSync(): Promise<SyncLog | null> {
    const raw = this.kv.getItem(LAST_SYNC);
    return raw ? (JSON.parse(raw) as SyncLog) : null;
  }

  #all(): Record<string, DaySummary> {
    const raw = this.kv.getItem(DAYS);
    return raw ? (JSON.parse(raw) as Record<string, DaySummary>) : {};
  }
}
