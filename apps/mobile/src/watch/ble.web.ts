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
  readonly id?: string;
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
    acceptAllDevices: true;
    optionalServices: string[];
  }): Promise<Device>;
  /** Devices this page was allowed before. Not in every browser (confirmar in Bluefy). */
  getDevices?(): Promise<Device[]>;
}

/** The watch picked earlier while this page is open: reconnect without the picker. */
let known: Device | null = null;

/**
 * Reconnects to the watch picked before, without the picker: first the one
 * from this page visit, then the ones the browser remembers (getDevices).
 * Only if none answers does it open the picker, which needs a tap.
 *
 * The picker lists every device nearby. On iOS the watch may show as a
 * code, not "Watch 9": the address is hidden and the name is not always in
 * the advertising. A device without the NJJ service gets a clear "not the
 * watch" error so the next code can be tried. A filter on manufacturer
 * 0xBCBC left Bluefy hanging (29/11), so there is none.
 */
export async function connectWatch(): Promise<ConnectedWatch> {
  const bluetooth = (navigator as { bluetooth?: Bluetooth }).bluetooth;
  if (!bluetooth) {
    throw new Error(
      "This browser has no Web Bluetooth. On iPhone, open it in Bluefy.",
    );
  }
  const remembered = await bluetooth.getDevices?.().catch(() => []);
  const candidates = [
    ...(known ? [known] : []),
    ...(remembered ?? []).filter((d) => d.id !== known?.id),
  ];
  for (const device of candidates) {
    try {
      const watch = await withTimeout(open(device), 8000);
      known = device;
      return watch;
    } catch {
      // Out of range or not the watch: try the next one, then the picker.
      device.gatt?.disconnect();
    }
  }
  const device = await step(
    "picker",
    bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [NJJ_SERVICE],
    }),
  );
  const watch = await open(device);
  known = device;
  return watch;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    work.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

async function open(device: Device): Promise<ConnectedWatch> {
  const gatt = device.gatt;
  if (!gatt) throw new Error("connect: the device has no GATT server.");
  let notify: Characteristic;
  let write: Characteristic;
  try {
    const server = await step("connect", gatt.connect());
    const service = await server.getPrimaryService(NJJ_SERVICE).catch(() => {
      throw new Error(
        "That device is not the watch. Tap sync and pick another one.",
      );
    });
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
