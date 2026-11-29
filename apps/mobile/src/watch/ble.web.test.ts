import { afterEach, describe, expect, it, vi } from "vitest";

// A fake Web Bluetooth: one watch that connects and has ff02/ff03.
function fakeBluetooth(opts: { remembered?: boolean } = {}) {
  const characteristic = () =>
    Object.assign(new EventTarget(), {
      startNotifications: async () => undefined,
      stopNotifications: async () => undefined,
      writeValue: async () => undefined,
    });
  const device = {
    id: "w",
    gatt: {
      connect: vi.fn(async () => ({
        getPrimaryService: async () => ({
          getCharacteristic: async () => characteristic(),
        }),
      })),
      disconnect: vi.fn(),
    },
  };
  return {
    device,
    requestDevice: vi.fn(async () => device),
    getDevices: vi.fn(async () => (opts.remembered ? [device] : [])),
  };
}

async function load(bluetooth: object) {
  vi.resetModules();
  vi.stubGlobal("navigator", { bluetooth });
  return import("./ble.web.ts");
}

afterEach(() => vi.unstubAllGlobals());

describe("connectWatch on the web", () => {
  it("opens the picker once, then reconnects without it", async () => {
    const bt = fakeBluetooth();
    const { connectWatch } = await load(bt);
    await (await connectWatch()).disconnect();
    await (await connectWatch()).disconnect();
    expect(bt.requestDevice).toHaveBeenCalledTimes(1);
    expect(bt.device.gatt.connect).toHaveBeenCalledTimes(2);
  });

  it("uses a device the browser remembers", async () => {
    const bt = fakeBluetooth({ remembered: true });
    const { connectWatch } = await load(bt);
    await connectWatch();
    expect(bt.requestDevice).not.toHaveBeenCalled();
  });

  it("falls back to the picker when the known watch does not answer", async () => {
    const bt = fakeBluetooth({ remembered: true });
    bt.device.gatt.connect.mockRejectedValueOnce(new Error("out of range"));
    const { connectWatch } = await load(bt);
    await connectWatch();
    expect(bt.requestDevice).toHaveBeenCalledTimes(1);
  });
});
