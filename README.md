# trainload

Training metrics from your activity files, in TypeScript.

Reads `.FIT` files and computes:

- power: duration curve, Critical Power and W′, W′ balance, efforts with the work done before each
- heart rate: zones, TRIMP, aerobic decoupling (works for sports without power, like tennis or walking)
- training load over days: volume and intensity, with 14- and 56-day averages

There's also an MCP server, so an AI assistant can analyse your files.

Experimental: steps, tennis swings and surfskate turns from phone sensor CSVs.

Also reads the Apple Health export: steps, distance, sleep and workouts per day. And, experimental, decodes the data of a cheap K22 smartwatch over BLE.

## Try it

```sh
npx trainload demo --out ride.fit     # synthetic ride: CP 300 W, W′ 20 kJ
npx trainload analyze ride.fit
npx trainload analyze my-ride.fit --cp 285 --wprime 18000 --json
npx trainload analyze tennis.fit --rest-hr 50 --max-hr 190 --sex male
npx trainload load ./activities --cp 285 --rest-hr 50 --max-hr 190 --sex male
npx trainload motion skate Accelerometer.csv --gyro Gyroscope.csv
npx trainload health export.xml --from 2026-11-01 --to 2026-11-30
npx trainload day --health export.xml --watch watch-capture.txt
```

## MCP

```sh
claude mcp add trainload -- npx @trainload/mcp --root ~/activities
```

Tools: `list_fit_files`, `analyze_ride`, `critical_power` (fits CP/W′ across several rides).

## Library

```ts
import { readFit } from "@trainload/fit";
import { fitCriticalPower, powerCurve, wPrimeBalance } from "@trainload/power";

const parsed = readFit(bytes);
if (parsed.ok) {
  const power = parsed.activity.streams.power ?? [];
  const fit = fitCriticalPower(powerCurve(power));
  if (fit.ok)
    console.log(fit.cp, fit.wPrime, wPrimeBalance(power, fit.cp, fit.wPrime));
}
```

## Packages

- `@trainload/core`: activity model (1 Hz streams), day summary, validation, cleaning
- `@trainload/fit`: `.FIT` reader
- `@trainload/power`: power curve, CP/W′, W′ balance, efforts
- `@trainload/hr`: heart rate zones, TRIMP, decoupling
- `@trainload/load`: daily volume and intensity, exponential averages
- `@trainload/motion`: steps, swings, turns from motion sensors (experimental)
- `@trainload/apple-health`: daily summary from an Apple Health export
- `@trainload/ble-watch`: K22 smartwatch frames: steps per hour, heart rate, SpO2, sleep, workouts (experimental)
- `apps/mobile`: phone app that reads the K22 watch over BLE; web build for Bluefy on GitHub Pages (experimental, not on npm)
- `@trainload/mcp`: MCP server
- `trainload`: CLI

How the model works and its limits: [docs/model.md](docs/model.md).

## Development

```sh
pnpm install
pnpm verify
```

## License

MIT. `.FIT` decoding uses the [Garmin FIT SDK](https://developer.garmin.com/fit/) (own license).

Metrics are model estimates, not medical advice.
