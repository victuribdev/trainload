import { writeFile } from "node:fs/promises";
import { writeFitRide } from "@trainload/fit";
import { syntheticRide } from "@trainload/power";
import type { Io } from "../io.ts";
import { numberOption, type Values } from "../options.ts";

export async function demoCommand(values: Values, io: Io): Promise<number> {
  const cp = numberOption(values.cp, 300);
  const wPrime = numberOption(values.wprime, 20_000);
  const out = values.out ?? "synthetic-ride.fit";
  const ride = syntheticRide(
    { cp, wPrime },
    { noiseWatts: 10, seed: numberOption(values.seed, 1) },
  );
  await writeFile(out, writeFitRide(ride, { startTime: Date.now() }));
  io.out(`Wrote ${out}: ${ride.length} s, CP ${cp} W, W′ ${wPrime} J.`);
  io.out(`Now run: trainload analyze ${out}`);
  return 0;
}
