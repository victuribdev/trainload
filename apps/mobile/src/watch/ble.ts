import Storage from "expo-sqlite/kv-store";
import BleManager, { BleState } from "react-native-ble-manager";
import {
  isK22,
  NJJ_NOTIFY,
  NJJ_SERVICE,
  NJJ_WRITE,
  notFoundMessage,
} from "./match.ts";
import { step, type WatchLink } from "./sync.ts";

export interface ConnectedWatch {
  readonly link: WatchLink;
  disconnect(): Promise<void>;
}

/**
 * The id iOS gave the watch on this phone (not its address), kept on the
 * phone only, to reach it next time without waiting for an advert.
 */
const KNOWN = "trainload.watchId";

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
  try {
    Storage.setItemSync(KNOWN, id);
  } catch {
    // Not kept: the next sync scans again.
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

  // Seen before: iOS can connect by its id even when it doesn't advertise,
  // as long as it is in range (confirmar).
  const known = readKnown();
  if (known && (await reach(known, 8000))) return known;

  return scan(scanSeconds);
}

function readKnown(): string | null {
  try {
    return Storage.getItemSync(KNOWN);
  } catch {
    return null;
  }
}

/** Connects to `id` or gives up after `ms`, cancelling the attempt. */
async function reach(id: string, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      BleManager.connect(id),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
    return true;
  } catch {
    // iOS keeps a connect pending forever: cancel it.
    await BleManager.disconnect(id).catch(() => {});
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function scan(scanSeconds: number): Promise<string> {
  const seen = new Set<string>();
  return new Promise((resolve, reject) => {
    const found = BleManager.onDiscoverPeripheral((p) => {
      seen.add(p.id);
      if (!isK22(p)) return;
      done();
      BleManager.stopScan().catch(() => {});
      resolve(p.id);
    });
    const stopped = BleManager.onStopScan(() => {
      done();
      reject(new Error(notFoundMessage(seen.size)));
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
