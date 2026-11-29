import type { Days } from "./days.ts";
import { WebDayStore } from "./web.ts";

export async function openDays(): Promise<Days> {
  return new WebDayStore(localStorage);
}
