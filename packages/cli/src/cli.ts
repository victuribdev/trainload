import { parseArgs } from "node:util";
import { analyzeCommand } from "./commands/analyze.ts";
import { dayCommand } from "./commands/day.ts";
import { demoCommand } from "./commands/demo.ts";
import { healthCommand } from "./commands/health.ts";
import { loadCommand } from "./commands/load.ts";
import { motionCommand } from "./commands/motion.ts";
import type { Io } from "./io.ts";

export type { Io } from "./io.ts";

const HELP = `trainload: training metrics from .FIT files and Apple Health

Usage:
  trainload analyze <file.fit> [--cp <W> --wprime <J>] [heart rate] [--json]
  trainload load <folder> [--cp <W>] [heart rate] [--days <n>] [--json]
  trainload motion <walk|tennis|skate> <accel.csv> [--gyro <gyro.csv>] [--units <g|m/s2>] [--json]
  trainload health <export.xml> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--json]
  trainload day [--date YYYY-MM-DD] [--health <export.xml>] [--watch <capture.txt>] [--utc-offset=<min>] [--json]
  trainload demo [--out <file.fit>] [--cp <W>] [--wprime <J>] [--seed <n>]

  heart rate: --rest-hr <bpm> --max-hr <bpm> --sex <male|female>

analyze  One activity: data quality, heart rate, power curve, CP and W′
         (fitted from the ride unless given), W′ balance and efforts.
load     Every .FIT in a folder: volume and intensity per day, with
         14- and 56-day averages. From power if --cp is given, else
         from heart rate (tennis, walking, anything with a HR strap).
motion   Phone or watch sensor CSV: steps, tennis swings (sensor on the
         wrist), surfskate turns and pushes (needs --gyro). Experimental.
health   Apple Health export (exportar.xml / export.xml): steps, km,
         sleep and workouts per day. Phone and watch are never added up:
         each day uses the source with the largest total.
day      One day from the phone export and/or a K22 watch capture (hex
         frames, one notification per line). Same rule: one source per
         metric, the largest. Watch support is experimental.
demo     Write a synthetic ride from a known CP and W′, to try analyze.`;

export async function run(argv: readonly string[], io: Io): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        cp: { type: "string" },
        wprime: { type: "string" },
        "rest-hr": { type: "string" },
        "max-hr": { type: "string" },
        sex: { type: "string" },
        days: { type: "string" },
        gyro: { type: "string" },
        units: { type: "string" },
        date: { type: "string" },
        health: { type: "string" },
        watch: { type: "string" },
        "utc-offset": { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        out: { type: "string" },
        seed: { type: "string" },
        json: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    const [command, target, extra] = positionals;

    if (values.help || command === undefined) {
      io.out(HELP);
      return values.help ? 0 : 1;
    }
    if (command === "analyze") return await analyzeCommand(target, values, io);
    if (command === "load") return await loadCommand(target, values, io);
    if (command === "motion")
      return await motionCommand(target, extra, values, io);
    if (command === "day") return await dayCommand(values, io);
    if (command === "health") return await healthCommand(target, values, io);
    if (command === "demo") return await demoCommand(values, io);

    io.err(`Unknown command "${command}". See trainload --help.`);
    return 1;
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
