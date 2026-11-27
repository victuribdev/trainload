# 002: Effect Schema at the boundary, Garmin FIT SDK, synthetic athletes for tests

- Status: accepted (2026-11-27)

## Decisions

1. **Validation with Effect Schema, only at the boundary.** Data from outside (a parsed .FIT, a BLE packet, user input) is decoded once into the activity model. Code inside the library trusts its types and stays plain TypeScript.
   - Why Effect Schema: one definition gives the TS type, the runtime decoder and typed errors. Zod would also work and is more familiar; Effect Schema was chosen to learn it in a small, contained place.
   - Why only at the boundary: validating everywhere costs performance on per-second streams and spreads the dependency. One decode step keeps the core math dependency-free.
2. **Read .FIT with Garmin's official JavaScript SDK (`@garmin/fitsdk`)** instead of writing a binary parser. The value of this project is the model and the metrics, not the file format. A hand-written parser could come later as a study exercise.
3. **Test data: synthetic athletes first.** A generator builds rides from a known Critical Power and W′, and the tests check that the engine recovers them. Real .FIT files are added as fixtures when available, always anonymised.

## Consequences

- Every metric test has a known right answer, which no real file can give.
- The `fit` package depends on the Garmin SDK. `core` and `power` do not.
