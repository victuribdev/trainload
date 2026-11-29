import BleManager, { BleState } from "react-native-ble-manager";
import { isK22, NJJ_NOTIFY, NJJ_SERVICE, NJJ_WRITE } from "./match.ts";
import { step, type WatchLink } from "./sync.ts";

export interface ConnectedWatch {
  readonly link: WatchLink;
  disconnect(): Promise<void>;
}

/**
 * Finds the watch, connects and subscribes to ff03. The watch takes one
 * connection at a time: if MActivePro holds it, this will not find it
 * (confirmar on the phone).
 */
export async function connectWatch(scanSeconds = 10): Promise<ConnectedWatch> {
  await step("start", BleManager.start());
  await bluetoothOn();
  const id = await step("scan", findWatch(scanSeconds));
  try {
    await step("connect", BleManager.connect(id));
    await step("service", BleManager.retrieveServices(id));
    await step(
      "notify",
      BleManager.startNotification(id, NJJ_SERVICE, NJJ_NOTIFY),
    );
  } catch (e) {
    // The watch takes one connection: don't leave this one open.
    await BleManager.disconnect(id).catch(() => {});
    throw e;
  }

  const link: WatchLink = {
    write: (bytes) =>
      BleManager.writeWithoutResponse(id, NJJ_SERVICE, NJJ_WRITE, [...bytes]),
    onNotify: (listener) => {
      const sub = BleManager.onDidUpdateValueForCharacteristic((e) => {
        if (e.peripheral !== id) return;
        if (!e.characteristic.toLowerCase().includes(NJJ_NOTIFY)) return;
        listener(Uint8Array.from(e.value));
      });
      return () => sub.remove();
    },
  };

  return {
    link,
    disconnect: async () => {
      await BleManager.stopNotification(id, NJJ_SERVICE, NJJ_NOTIFY).catch(
        () => {},
      );
      await BleManager.disconnect(id);
    },
  };
}

/**
 * Right after start() iOS reports "unknown" and may still be asking for
 * permission, so wait for "on" before scanning.
 */
async function bluetoothOn(timeoutMs = 10_000): Promise<void> {
  const fail = (state: BleState) =>
    new Error(
      state === BleState.Unauthorized
        ? "Bluetooth permission denied. Allow it in Settings."
        : `Bluetooth is ${state}.`,
    );
  const now = await BleManager.checkState();
  if (now === BleState.On) return;
  if (now === BleState.Off || now === BleState.Unauthorized) throw fail(now);

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      sub.remove();
      reject(fail(now));
    }, timeoutMs);
    const sub = BleManager.onDidUpdateState(({ state }) => {
      if (state === BleState.On) {
        clearTimeout(timer);
        sub.remove();
        resolve();
      } else if (
        state === BleState.Off ||
        state === BleState.Unauthorized ||
        state === BleState.Unsupported
      ) {
        clearTimeout(timer);
        sub.remove();
        reject(fail(state));
      }
    });
  });
}

async function findWatch(scanSeconds: number): Promise<string> {
  // Already connected to the phone (by iOS or another app): it won't advertise.
  const connected = await BleManager.getConnectedPeripherals([NJJ_SERVICE]);
  const first = connected[0];
  if (first) return first.id;

  return new Promise((resolve, reject) => {
    const found = BleManager.onDiscoverPeripheral((p) => {
      if (!isK22(p)) return;
      done();
      BleManager.stopScan().catch(() => {});
      resolve(p.id);
    });
    const stopped = BleManager.onStopScan(() => {
      done();
      reject(new Error("Watch not found. Is it close and free of other apps?"));
    });
    const done = () => {
      found.remove();
      stopped.remove();
    };
    BleManager.scan({ seconds: scanSeconds }).catch((e: unknown) => {
      done();
      reject(e);
    });
  });
}
