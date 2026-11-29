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
interface Bluetooth {
  requestDevice(options: {
    acceptAllDevices: boolean;
    optionalServices: string[];
  }): Promise<Device>;
}

/**
 * Must run straight from a tap: browsers only open the device picker on a
 * user gesture. The picker lists everything nearby; pick "Watch 9". It
 * does not filter on the NJJ service because the watch may not advertise
 * it (confirmar).
 */
export async function connectWatch(): Promise<ConnectedWatch> {
  const bluetooth = (navigator as { bluetooth?: Bluetooth }).bluetooth;
  if (!bluetooth) {
    throw new Error(
      "This browser has no Web Bluetooth. On iPhone, open it in Bluefy.",
    );
  }
  const device = await step(
    "picker",
    bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [NJJ_SERVICE],
    }),
  );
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
