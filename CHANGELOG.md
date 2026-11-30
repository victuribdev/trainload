# Changelog

## Unreleased

- `@trainload/apple-health`: reads the Apple Health export in streaming. Steps, distance, active energy, heart rate, sleep and workouts per day, one source per metric.
- CLI: `health` with `--from`, `--to` and `--json`.
- `@trainload/ble-watch` (experimental): frames and decoders for the K22 smartwatch (NJJ protocol), read-only. Turns a reading into the same day summary.
- `@trainload/core`: the day summary types moved here from `apple-health`, plus `mergeDays`.
- `@trainload/ble-watch`: `parseCapture` reads hex frames from a text capture.
- CLI: `day` joins the phone export and a watch capture for one day.
- `apps/mobile` (experimental): Expo app that syncs today from the K22 watch over BLE, read-only, and keeps each day. Runs as a web page (Web Bluetooth, published on GitHub Pages) for Bluefy on the iPhone. Home screen with sleep, steps and heart rate rings, day summary, tiles, the watch workout and charts; Sleep and Activity pages with a row per number; a date pill over the stored days.
- `@trainload/ble-watch`: `FrameAssembler` no longer drops a frame when a notification inside it starts with the byte BC.
- `@trainload/ble-watch`: sleep totals are summed from the night's segments, as the vendor SDK does; the header totals did not fit the night on a real watch.
- `@trainload/ble-watch`: distance in metres for the day and for each workout; sport code 5 is a walk.
- `apps/mobile`: workout page with heart rate per minute, average, highest and lowest, distance, steps and energy. Blood oxygen tile, distance today, and the last heart rate instead of "now".
- `apps/mobile`: each day keeps the watch's raw answers and is built again from them on start, so a better decoder fixes old days. The watch seems to hand a workout over once (confirmar): an empty answer no longer hides it, and two workouts on a day are both kept. Import reads the text from Send data back in.
- `apps/mobile`: GitHub Actions builds the iPhone app as an unsigned .ipa (run by hand), to sideload with SideStore or Sideloadly and a free Apple ID. The `/trainload` prefix now applies to the web build only.
- `apps/mobile` (iPhone): remembers the watch's iOS id on the phone and connects by it first, since a watch held by iOS stops advertising. When the scan finds nothing, the message says how many devices it saw and to forget Watch 9 in Settings.

## 0.1.0

- First release: `.FIT` reader, power curve, CP/W′, W′ balance, efforts.
- Heart rate: zones, TRIMP, decoupling.
- Load: daily volume and intensity with 14/56-day averages.
- MCP server with `list_fit_files`, `analyze_ride`, `critical_power`.
- Motion (experimental): steps, tennis swings, surfskate turns and pushes from sensor CSVs.
- CLI: `analyze`, `load`, `motion`, `demo`.
