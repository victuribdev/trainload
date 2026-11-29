# trainload mobile (experimental)

Expo app that talks to the K22 watch ("Watch 9", NJJ protocol) over BLE, instead of the vendor app.
It runs as a web page today (open in Bluefy on the iPhone). The native iOS build is set up but not built.

It only reads. A sync sends these requests to `ff02` and joins the `ff03` notifications into frames:

`0x4a` steps per hour · `0x5f` heart rate · `0x60` SpO2 · `0x4f` sleep · `0x50` last workout · `0x69` today · `0x48` battery

Then `watchDay` from `@trainload/ble-watch` turns them into a `DaySummary`, saved one per day.
A command that gets no answer, or an answer that can't be decoded, is skipped. The day keeps the value from an earlier sync.

The home screen has three rings: sleep as a share of 8 h, steps as a share of 8,000, and the average heart rate with its low–high arc. Under them come a short summary of the day, a heart rate tile, a watch tile (battery, last sync), the watch workouts and charts of heart rate per half hour and steps per hour. The date pill steps through the stored days. Sleep and Activity open a page each with a big ring and one row per number; "hours vs. needed" has three bands (under 70%, 70–84%, 85% and up), and the arrows compare with the average of the earlier stored days. The goals are defaults. There is no recovery or strain score: they need continuous heart rate and HRV, and this watch sends one heart rate value per half hour.

## Layout

- `src/watch/sync.ts`: the sync. It works on a small `WatchLink` interface (write bytes, listen to notifications), so it is tested without a phone.
- `src/watch/ble.web.ts`: `WatchLink` on Web Bluetooth (web build).
- `src/watch/ble.ts`: `WatchLink` on `react-native-ble-manager` (native build).
- `src/watch/match.ts`: on native, finds the watch by its advertising (service data `01ff` with "K22", or manufacturer `0xBCBC`), never by address.
- `src/ui/`: `today.ts` turns a stored day into what the screens show (tested), `charts.tsx` draws the rings and bars and `icons.tsx` the icons, both with `react-native-svg`. Numbers use Barlow Condensed (SIL Open Font License).
- `src/store/`: `web.ts` keeps the days in localStorage, `days.ts` in SQLite (`expo-sqlite` on the phone, `node:sqlite` in tests). Metro picks `open.web.ts` or `open.ts`.

## On the iPhone, free: web + Bluefy

iOS Safari has no Web Bluetooth. Bluefy (free on the App Store) does.

1. Repo settings → Pages → Source: GitHub Actions (once).
2. A push to `main` touching the app runs `.github/workflows/pages.yml`, which publishes `https://victuribdev.github.io/trainload/`.
3. On the iPhone, close MActivePro (the watch takes one connection at a time), open that address in Bluefy and tap Sync.
4. The picker lists nearby devices. Pick "Watch 9".

Limits: works only while Bluefy is open, no sync in the background, and the history lives in Bluefy's storage. Each sync asks for the device again.

## Native build, later

BLE in a native app needs a dev build; Expo Go is not enough. Two ways from Windows:

- **Paid (US$99/year):** EAS Build. `eas device:create`, Developer Mode on the iPhone, then `eas build --profile preview --platform ios`. The first build writes the EAS `projectId` into `app.json` and registers the bundle id `io.github.victuribdev.trainload`.
- **Free:** an unsigned IPA from a macOS runner on GitHub Actions, signed with a free Apple ID by AltStore or Sideloadly. Expires every 7 days, 3 apps at most. Not set up; the unsigned build with `expo prebuild` is (confirmar).

## Check on the phone

These only show up on the device:

- Whether Bluefy supports notifications and write-without-response on these characteristics (confirmar).
- Whether the watch lets go of MActivePro's connection, or the app has to be closed first.
- Reconnecting after the watch walks out of range.
- The watch's clock. Without MActivePro nothing sets it, and "today" on the watch depends on it. Setting it is a write, not done here.
- Native only: whether iOS passes the service data or the manufacturer data while scanning, background sync (`bluetooth-central`, not added), and `react-native-ble-manager` 13 on React Native 0.88 (its example app is on Expo 54).

## Development

```sh
pnpm install
pnpm --filter @trainload/mobile typecheck
pnpm vitest run apps/mobile
pnpm --filter @trainload/mobile export:web   # web build in dist-web, served under /trainload
pnpm --filter @trainload/mobile export       # iOS JS bundle, a quick check that Metro resolves the workspace
```
