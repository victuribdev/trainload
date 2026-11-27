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
- Not implemented yet: the 3-parameter model (Pmax) and fits across many rides.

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
