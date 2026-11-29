import { openDatabaseAsync } from "expo-sqlite";
import { DayStore, type Days } from "./days.ts";

export async function openDays(): Promise<Days> {
  const store = new DayStore(await openDatabaseAsync("trainload.db"));
  await store.init();
  return store;
}
