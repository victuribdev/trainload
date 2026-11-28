# Changelog

## Unreleased

- `@trainload/apple-health`: reads the Apple Health export in streaming. Steps, distance, active energy, heart rate, sleep and workouts per day, one source per metric.
- CLI: `health` with `--from`, `--to` and `--json`.

## 0.1.0

- First release: `.FIT` reader, power curve, CP/W′, W′ balance, efforts.
- Heart rate: zones, TRIMP, decoupling.
- Load: daily volume and intensity with 14/56-day averages.
- MCP server with `list_fit_files`, `analyze_ride`, `critical_power`.
- Motion (experimental): steps, tennis swings, surfskate turns and pushes from sensor CSVs.
- CLI: `analyze`, `load`, `motion`, `demo`.
