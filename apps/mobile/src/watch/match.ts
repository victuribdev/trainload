/** NJJ data service: write ff02, notify ff03. */
export const NJJ_SERVICE = "000001ff-3c17-d293-8e48-14fe2e4da212";
export const NJJ_WRITE = "ff02";
export const NJJ_NOTIFY = "ff03";

/** What the scan gives us, in the shape react-native-ble-manager uses. */
export interface Advert {
  readonly name?: string | undefined;
  readonly advertising: {
    readonly localName?: string | undefined;
    readonly serviceData?: Record<string, { readonly bytes: number[] }>;
    readonly manufacturerRawData?: { readonly bytes: number[] };
  };
}

const K22 = [0x4b, 0x32, 0x32]; // "K22"

/**
 * True for a K22 watch. It advertises service data 01ff with "K22" in it
 * and manufacturer data starting with company 0xBCBC. Which of these iOS
 * passes through is (confirmar), so any one is enough. Matching on these
 * instead of an address keeps device ids out of the code.
 */
export function isK22(p: Advert): boolean {
  const { serviceData, manufacturerRawData } = p.advertising;
  for (const [uuid, data] of Object.entries(serviceData ?? {})) {
    if (/^(0000)?01ff/i.test(uuid) && contains(data.bytes, K22)) return true;
  }
  const m = manufacturerRawData?.bytes;
  return m?.[0] === 0xbc && m[1] === 0xbc;
}

function contains(hay: readonly number[], needle: readonly number[]): boolean {
  for (let i = 0; i + needle.length <= hay.length; i++) {
    if (needle.every((b, j) => hay[i + j] === b)) return true;
  }
  return false;
}

/**
 * What to say when a scan ends without the watch. A watch held by iOS or
 * MActivePro stops advertising, so the count tells "not advertising" (other
 * devices seen) from "Bluetooth sees nothing".
 */
export function notFoundMessage(seen: number): string {
  const what =
    seen === 0
      ? "Bluetooth found no devices at all."
      : `Saw ${seen} Bluetooth device${seen === 1 ? "" : "s"}, none was the watch.`;
  return `Watch not found. ${what} If Settings › Bluetooth shows Watch 9 as connected, tap (i) › Forget This Device, close MActivePro and sync again.`;
}
