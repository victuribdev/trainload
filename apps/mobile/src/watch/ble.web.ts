// Web Bluetooth version of ble.ts, for the web build opened in a browser
// that has it (Bluefy on the iPhone, Chrome on a computer). Metro picks
// this file for web.

import type { ConnectedWatch } from "./ble.ts";
import { NJJ_SERVICE } from "./match.ts";
import { step, type WatchLink } from "./sync.ts";

// ff02/ff03 sit on the Bluetooth base UUID, so the 16-bit form works.
const WRITE = 0xff02;
const NOTIFY = 0xff03;

// The few Web Bluetooth types we use. TypeScript's DOM lib has none.
interface Characteristic extends EventTarget {
  readonly value?: DataView;
  startNotifications(): Promise<Characteristic>;
  stopNotifications(): Promise<Characteristic>;
  writeValue(v: BufferSource): Promise<void>;
  writeValueWithoutResponse?(v: BufferSource): Promise<void>;
}
interface Device {
  readonly gatt?: {
    connect(): Promise<{
      getPrimaryService(uuid: string): Promise<{
        getCharacteristic(uuid: number): Promise<Characteristic>;
      }>;
    }>;
    disconnect(): void;
  };
}
interface Filter {
  namePrefix?: string;
  services?: number[];
  manufacturerData?: { companyIdentifier: number }[];
}
type RequestOptions =
  | { acceptAllDevices: true; optionalServices: string[] }
  | { filters: Filter[]; optionalServices: string[] };
interface Bluetooth {
  requestDevice(options: RequestOptions): Promise<Device>;
}

/**
 * What the K22 advertises: manufacturer data from company 0xBCBC, service
 * data 01ff and the name "Watch 9". Any one is enough. iOS hides the
 * address, so without a filter the picker shows only codes.
 */
const WATCH_FILTERS: Filter[] = [
  { manufacturerData: [{ companyIdentifier: 0xbcbc }] },
  { services: [0x01ff] },
  { namePrefix: "Watch" },
];

/** Set when the filtered picker found nothing: the next tap lists everything. */
let listAll = false;

/** Asks for the watch, or for any device after a filtered miss. */
export function pickerOptions(all: boolean): RequestOptions {
  return all
    ? { acceptAllDevices: true, optionalServices: [NJJ_SERVICE] }
    : { filters: WATCH_FILTERS, optionalServices: [NJJ_SERVICE] };
}

/**
 * Must run straight from a tap: browsers only open the device picker on a
 * user gesture. The picker shows only devices that look like the watch.
 * If none does (or the browser rejects the filters), the next tap shows
 * every device nearby.
 */
export async function connectWatch(): Promise<ConnectedWatch> {
  const bluetooth = (navigator as { bluetooth?: Bluetooth }).bluetooth;
  if (!bluetooth) {
    throw new Error(
      "This browser has no Web Bluetooth. On iPhone, open it in Bluefy.",
    );
  }
  let device: Device;
  try {
    device = await step(
      "picker",
      bluetooth.requestDevice(pickerOptions(listAll)),
    );
  } catch (e) {
    if (listAll) throw e;
    listAll = true;
    throw new Error(
      "The watch did not show up. Tap sync again to list every device nearby.",
    );
  }
  listAll = false;
  const gatt = device.gatt;
  if (!gatt) throw new Error("connect: the device has no GATT server.");
  let notify: Characteristic;
  let write: Characteristic;
  try {
    const server = await step("connect", gatt.connect());
    const service = await step(
      "service",
      server.getPrimaryService(NJJ_SERVICE),
    );
    write = await step("ff02", service.getCharacteristic(WRITE));
    notify = await step("ff03", service.getCharacteristic(NOTIFY));
    await step("notify", notify.startNotifications());
  } catch (e) {
    // The watch takes one connection: don't leave this one open.
    gatt.disconnect();
    throw e;
  }

  const link: WatchLink = {
    write: (bytes) => {
      const copy = Uint8Array.from(bytes);
      return write.writeValueWithoutResponse
        ? write.writeValueWithoutResponse(copy)
        : write.writeValue(copy);
    },
    onNotify: (listener) => {
      const handler = () => {
        const v = notify.value;
        if (v)
          listener(
            new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice(),
          );
      };
      notify.addEventListener("characteristicvaluechanged", handler);
      return () =>
        notify.removeEventListener("characteristicvaluechanged", handler);
    },
  };

  return {
    link,
    disconnect: async () => {
      await notify.stopNotifications().catch(() => {});
      gatt.disconnect();
    },
  };
}
