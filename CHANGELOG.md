# Changelog

## 0.1.0 (unreleased)

First release.

- `@trainload/core`: activity model with 1 Hz streams, Effect Schema validation at the boundary, cleaning (spikes, interpolation of gaps up to 10 s, data quality report).
- `@trainload/fit`: read `.FIT` activities with the Garmin FIT SDK; minimal `.FIT` writer for fixtures and demos.
- `@trainload/power`: power duration curve, two-parameter CP/W′ fit with a plausibility check, W′ balance (Skiba 2015 differential model), effort detection on smoothed power with work done before each effort, synthetic athletes.
- `trainload` CLI: `analyze` and `demo`, text or JSON output, input validation.
