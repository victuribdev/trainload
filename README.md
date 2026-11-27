# trainload

Open source training model in TypeScript. Read a `.FIT` file and get the power duration curve, **Critical Power (CP)** and **W′**, **W′ balance** second by second, and the work done before every hard effort (durability).

It starts with cycling power and is built to grow: heart rate load, phone sensors (tennis, surfskate, walking) and smartwatches plug into the same model.

## Try it

No power meter needed. `demo` writes a synthetic ride from a known CP and W′, and `analyze` has to find them again:

```sh
npx trainload demo --out ride.fit          # CP 300 W, W′ 20 kJ by default
npx trainload analyze ride.fit
```

```
Model (fitted): CP 300 W, W′ 20.2 kJ (r² 1.000)
  From this ride only: valid if it contains maximal 3–20 min efforts.
Lowest W′ balance: -0.2 kJ at 2:47:59

Efforts above CP (work already done before each)
     15:00    3:00 at 411 W, after 162 kJ
     38:00    5:00 at 367 W, after 416 kJ
     ...
```

Use your own file and, if you know them, your own CP and W′:

```sh
npx trainload analyze my-ride.fit --cp 285 --wprime 18000
npx trainload analyze my-ride.fit --json
```

## As a library

```ts
import { readFile } from "node:fs/promises";
import { readFit } from "@trainload/fit";
import { fitCriticalPower, powerCurve, wPrimeBalance } from "@trainload/power";

const parsed = readFit(new Uint8Array(await readFile("ride.fit")));
if (!parsed.ok) throw new Error(parsed.error);

const power = parsed.activity.streams.power ?? [];
const fit = fitCriticalPower(powerCurve(power));
if (fit.ok) {
  const balance = wPrimeBalance(power, fit.cp, fit.wPrime);
}
```

## The model in one minute

- **Critical Power** is the highest power you can sustain mostly aerobically. Think of it as the engine.
- **W′** is a fixed amount of work you can do above CP. Think of it as a battery. Above CP it drains; below CP it recharges, faster when it's nearly empty.
- For a maximal effort of `t` seconds, `work = CP · t + W′`. Fitting a line through your best 3–20 min efforts gives both numbers.
- **W′ balance** follows the battery second by second (differential model, Skiba et al., Eur J Appl Physiol, 2015).
- **Durability:** every effort records the kJ already done before it, because 350 W fresh is not 350 W after 2,000 kJ.

Choices, limits and what is not done yet: [`docs/decisions/003-power-model.md`](docs/decisions/003-power-model.md).

## Design

Three layers, so new data sources and new sports plug in without rewriting the rest:

```
SOURCES                    MODEL                         METRICS
.FIT files        ─┐                                   ┌─ power: curve, CP, W′, W′ balance
smartwatch (BLE)  ─┼──>  Activity + 1 Hz streams  ──>  ├─ heart rate: zones, TRIMP (planned)
phone sensors     ─┘     (power?, hr?, speed?, ...)    └─ load: volume and intensity (planned)
```

- Input is validated **once**, at the boundary (Effect Schema). Inside, plain typed TypeScript.
- Every stream is 1 Hz and optional. `null` means "not measured", never zero.
- Cleaning drops sensor spikes (e.g. 65,535 W), interpolates gaps up to 10 s (so "smart recording" files work), and leaves longer gaps as `null`. It reports what it did, per channel.
- Metrics read the model only, never the source.

## Packages

| Package            | What it does                                             |
| ------------------ | -------------------------------------------------------- |
| `@trainload/core`  | Activity model, validation, cleaning to 1 Hz             |
| `@trainload/fit`   | `.FIT` → activity model (Garmin FIT SDK), minimal writer |
| `@trainload/power` | Power curve, CP/W′, W′ balance, efforts, synthetic rides |
| `trainload`        | The CLI                                                  |

## How it's tested

Real files can't tell you if a CP is right, because nobody knows the true value. So the tests build **synthetic athletes**: rides where each effort is held at exactly the power the model allows for that duration.

- Clean ride: CP and W′ come back exactly.
- 15 W of per-second noise, worst case over 100 seeds and three athletes: CP within 1%, W′ within 6%. W′ is the intercept of the fit, so it is much more sensitive to noise than CP.
- Dropouts, 65,535 W spikes, "smart recording" (a sample every 3–10 s) and a `.FIT` write/read round trip: same bounds.
- Steady riding with no maximal efforts is **rejected** instead of returning a meaningless W′.

What this does _not_ prove: that the 2-parameter model describes a real athlete well. The synthetic tests check the arithmetic and the data handling, not the physiology. A real device file is the next fixture to add.

```sh
pnpm install
pnpm verify   # lint + typecheck + tests, same as CI
pnpm build
```

Decisions and their trade-offs: [`docs/decisions`](docs/decisions).

## Roadmap

- [x] v0.1: `.FIT` → CP/W′, W′ balance, efforts, CLI
- [ ] v0.2: MCP server, so an AI assistant can analyse your rides
- [ ] v0.3: heart rate zones, TRIMP, volume and intensity load
- [ ] v0.4: phone accelerometer for tennis, surfskate and walking
- [ ] v0.5: heart rate straight from a smartwatch over Bluetooth LE
- [ ] v1.0: mobile app (Expo)

## Disclaimer

Training metrics are estimates from models, not medical advice.

## License

MIT. `.FIT` decoding uses the [Garmin FIT SDK](https://developer.garmin.com/fit/), which has its own license.
