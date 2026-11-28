// Health exports write dates as "2026-11-28 05:33:03 -0300": local clock time
// plus the offset. The day is taken from the local date as written, so the
// result doesn't depend on the time zone of the machine reading the file.

export interface LocalTime {
  /** "2026-11-28" in the time zone the record was written in. */
  readonly day: string;
  /** "2026-11-28T05:33:03-03:00" */
  readonly iso: string;
  readonly ms: number;
}

const DATE =
  /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*(?:([+-])(\d{2}):?(\d{2})|Z)?$/;

export function parseHealthDate(s: string): LocalTime | undefined {
  const m = DATE.exec(s.trim());
  if (!m) return undefined;
  const [, day = "", clock = "", sign, hh, mm] = m;
  const offset = sign === undefined ? "Z" : `${sign}${hh}:${mm}`;
  const iso = `${day}T${clock}${offset}`;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return undefined;
  return { day, iso, ms };
}

export function isDay(s: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00Z`))
  );
}
