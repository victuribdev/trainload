# 003: Power model choices (curve, CP/W′ fit, W′ balance, efforts)

- Status: accepted (2026-11-27)

## Power duration curve

- Best average for each duration, using prefix sums. Each duration is O(n), so a 4 h ride (14,400 s) × 14 durations takes about 200k steps.
- **A window with any missing second is skipped.** An average over seconds we did not measure would be invented data. Short dropouts (≤ 10 s, which also covers "smart recording") were already interpolated by `core`, so in practice only real pauses break windows. Trade-off: a ride with many stops may have no valid 20-min window.

## CP and W′: two-parameter linear work–time model

- `work = CP · t + W′`, fitted by least squares over curve points from 3 to 20 min.
- Why linear work–time: it is the simplest standard form, the fit is exact and explainable, and r² says how much to trust it.
- Why 3–20 min: below ~2–3 min, anaerobic power (Pmax) dominates and the 2-parameter model overestimates CP. Above ~20 min, fatigue the model ignores lowers power, and CP comes out too low.
- **Plausibility check:** W′ must fall in 2–60 kJ (configurable). A steady ride fits a near-perfect line with W′ ≈ 0. That is mathematically valid but means "no maximal efforts here", so it's rejected with that reason.
- **Measured accuracy (synthetic, 15 W noise, 100 seeds × 3 athletes):** CP within 1%, W′ within 6%. W′ is the intercept, so small changes in the best averages move it much more than the slope.
- **Known limitation:** the curve of a single ride only works if the ride had _maximal_ efforts in that range. Normal riding gives submaximal points and a CP that is too low. The CLI says so and accepts known values (`--cp`, `--wprime`).
- **Not done (on purpose, for now):** the 3-parameter model with Pmax (Morton), the hyperbolic and 1/t forms, and season-wide fits from many rides. Possible next steps.

## W′ balance: differential model (Skiba, Fulford, Clarke, Vanhatalo & Jones, Eur J Appl Physiol 115:703–713, 2015)

- Above CP: the balance drains by (P − CP) J per second. Below CP: it recovers by (CP − P)·(W′ − W′bal)/W′ per second.
- Why differential and not Skiba 2012 (integral, exponential with τ): it is simpler, O(n), and has no fitted time constant.
- A missing second counts as 0 W (full recovery). A pause is rest.
- A negative balance is kept, not clamped. It means the athlete did more than the model allows: CP or W′ is too low, or recovery was faster than modelled.
- Recovery takes time: at 50% of CP the time constant is W′/(CP − P), about 2–2.5 min for typical riders, so a full refill takes ~15–20 min. The synthetic rides use 20 min of easy riding between efforts. With only 10 min the next effort starts with W′ not quite full, and the balance dips a few hundred J below zero even though CP and W′ are exact.

## Efforts and durability

- An effort is a run of seconds at or above a threshold (CP by default), found on a 30 s centered moving average. Dips up to 30 s don't split it; missing data does. Only efforts of 60 s or more are kept.
- Why smoothing: raw power jumps ±50–100 W from one second to the next, and an effort only 5% above CP would split into many pieces. Smoothing blurs the edges, so they are walked back out on the raw data (at most half a window).
- Each effort carries `workBeforeKJ`, the kJ done before it started, to answer "what can this rider produce after X kJ?".

## Testing strategy

- Synthetic rides hold each effort at exactly P = CP + W′/t (the model's time to exhaustion), so the fit must return the original values: exactly without noise; with noise, worst case over 100 seeds within CP 1% and W′ 6%.
- Also tested: steady ride (rejected), smart recording, noisy power meter (efforts stay whole), dropouts and spikes through the whole pipeline.
- Limit: these tests check arithmetic and data handling, not whether the model fits real physiology.
