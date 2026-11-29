# Model notes

## Data

- Everything is resampled to 1 Hz. `null` means not measured, which is different from 0 W.
- Readings outside a plausible range are dropped as spikes. Gaps up to 10 s are interpolated, which also covers smart recording. Longer gaps stay `null`.

## Power curve

- Best average power for each duration, computed with prefix sums.
- A window that contains missing data is skipped.

## Critical Power and W′

- Two-parameter model: `work = CP · t + W′` (Monod & Scherrer). Fitted by least squares on curve points between 3 and 20 min.
- If W′ falls outside 2–60 kJ, the fit is rejected: the ride had no maximal efforts.
- A single ride only works if it contains near-maximal efforts in that range. Otherwise pass known values.
- Several rides can be combined by taking the best average per duration across them (the MCP `critical_power` tool does this).
- Not implemented yet: the 3-parameter model (Pmax).

## W′ balance

- Uses the differential model (Skiba et al., Eur J Appl Physiol, 2015). Above CP, W′ drains by `P − CP` per second. Below CP, it recovers by `(CP − P)(W′ − bal)/W′` per second.
- The balance is not clamped at 0. A negative value means the rider did more than the model allows.

## Efforts

- Efforts are found on a 30 s centered average and must last at least 60 s. Dips up to 30 s are allowed. Edges are refined on the raw data.
- Each effort records `workBeforeKJ`, the kJ done before it started.

## Tests

- Synthetic athletes ride each effort at `P = CP + W′/t`, so the true values are known.
- With 15 W of noise, the worst case over 100 seeds is 1% for CP and 6% for W′.
- These tests check the math and the data handling, not physiology.

## Heart rate

- Zones are % of max HR: <60, 60–70, 70–80, 80–90, >90.
- TRIMP (Banister) is the sum of minutes × HRr × a·e^(b·HRr). The constants are 0.64/1.92 for men and 0.86/1.67 for women. HRr is the heart rate reserve fraction.
- Decoupling compares power/HR in the first and second half. It only means something on steady efforts.

## Load

- Each activity gets a volume and an intensity. With power and a CP: kJ, and kJ above CP. Otherwise from heart rate: TRIMP, and TRIMP above 85% of max HR.
- The two bases have different units and are never mixed.
- Daily totals are smoothed with an exponential average using τ = 14 days (short) and 56 days (long).
- Volume and intensity stay separate, because the same total can come from very different training.

## Motion (experimental)

Phone or watch sensor CSVs (accelerometer, optionally gyroscope). Only tested on synthetic recordings so far, with a random phone orientation, irregular sampling (25–200 Hz) and noise.

- Input is resampled to a fixed rate. Gaps over 0.5 s split the recording instead of being interpolated.
- Units come from gravity: |a| near 1 means g, near 9.8 means m/s². If gravity was removed, units must be given.
- **Steps**: acceleration magnitude, so orientation doesn't matter. Gravity removed with a 1 s average, smoothed over 0.2 s, peaks spaced by the step period found with autocorrelation. Only bouts of 4+ steps at a steady beat count.
- **Tennis swings**: sensor on the wrist. Gyroscope magnitude over 7 rad/s, or acceleration over 20 m/s² without a gyroscope. No forehand/backhand yet.
- **Surfskate turns**: yaw rate, which is the gyroscope projected on gravity (4 s average of the accelerometer), so left and right are known. Turns are stretches over 0.6 rad/s that add up to at least 20°.
- **Pushes**: peaks in acceleration with gravity removed per axis, ignoring anything during a turn (carving is sideways acceleration too).
- Worst case over 100 seeds: steps within 1.3%; turns, directions and swings exact; pushes off by up to 2 at 25 Hz with heavy noise. With very heavy noise (0.8 m/s²) at 25 Hz, standing still can show false steps.

## Apple Health

Reads `export.xml` (`exportar.xml` in Portuguese) from the Health app, in streaming, so large exports don't need to fit in memory. Only steps, walking/running distance, active energy, heart rate, sleep and workouts are read.

- The day is the local date written in the file, not the time zone of the computer reading it. Quantities count on the day they start. Sleep counts on the day you wake up.
- Phone and watch often count the same steps. Sources are never added up: per day and per metric, the source with the largest total wins. Every source's total stays in `bySource` in the JSON.
- Exact repeats (same type, source, start, end and value) are dropped. Some apps write the same record again on every sync.
- Sleep: overlapping records from one source are merged. Some apps only write "in bed", with no stages; then asleep is 0 and only time in bed is shown.
- Workouts keep the Health type (`Running`, `TraditionalStrengthTraining`…) and map to a sport when there is one. The export has no per-second data for them.
- Heart rate is only tested on synthetic data so far.

## K22 watch over BLE (experimental)

Decoders for a cheap smartwatch sold as K22 / "Watch 9" (NJJ protocol, characteristics `ff02` write and `ff03` notify). Rewritten from the protocol layout, no vendor code. Only reads: nothing here changes the watch, and there is no BLE transport yet.

- Frame: `BC cmd control len data… checksum`, checksum = sum of the data & 0xFF. The watch answers with control `03`. Long answers can come in several notifications; `FrameAssembler` joins them.
- Checked on a real watch: battery, model, firmware, steps per hour (`0x4a`), and the heart rate position in the day snapshot (`0x69`).
- Not checked yet: heart rate and SpO2 per half hour (`0x5f`, `0x60`; both came back empty so far), sleep (`0x4f`), last workout (`0x50`), today's totals (`0x51`), 7-day history (`0x4b`).
- The watch keeps local time as if it were UTC, so times are read as wall clock and the phone's offset is added when building the day.
- Distance is kept raw: its unit is unknown. In the day summary it stays empty.
- Sleep "light" is stored as `core` (Apple's name for it).
- Tests use made-up frames only.

## One day from several sources

`trainload day` puts the phone export and a watch capture side by side. `mergeDays` uses the same rule as the export: per metric, the source with the largest value, never a sum, with every source kept in `bySource`. Real sleep beats "in bed"; for heart rate, the source with more readings wins. Workouts from all sources are listed.

- The watch capture is plain text with one notification per line as hex bytes, like a BLE log. Requests and bad checksums are skipped.
- Steps and heart rate from the watch carry no date, so the capture must be from the day asked for.
- The watch's hourly kcal may be total rather than active energy (unconfirmed), so it can come out above the phone's.
