# 001: Monorepo with pnpm, strict TypeScript, Vitest, Biome, GitHub Actions

- Status: accepted (2026-11-27)

## Context

trainload starts as a Critical Power / W′ engine fed by .FIT files. Later it will grow to heart rate load, phone sensors (tennis, surfskate, walking) and a reverse-engineered smartwatch. Each source and each metric family must evolve without touching the others.

## Decision

- **Monorepo, pnpm workspaces.** One package per layer (`core`, `fit`, `power`, `cli`, later `hr`, `load`, `mcp`, `ble-watch`). A package is created only when its phase starts.
- **TypeScript in strict mode,** plus `noUncheckedIndexedAccess` (an array read can be `undefined`, which matters for gappy sensor streams) and `exactOptionalPropertyTypes` (a missing stream is not the same as one set to `undefined`).
- **Vitest** for tests: fast, native ESM and TypeScript, one config for every package.
- **Biome** for lint and format: one tool and one config instead of ESLint plus Prettier.
- **GitHub Actions** runs `pnpm verify` (lint, typecheck, tests) on every push and pull request.

## Alternatives considered

- One package with folders: simpler at first, but every consumer would install everything (the BLE code included). Splitting later costs more than starting split.
- npm or yarn workspaces: they work. pnpm is faster, has a strict `node_modules` (no phantom dependencies) and is what most TS monorepos use.
- ESLint + Prettier: more plugins, but two tools and more config for a small library.
- Turborepo or Nx: build caching does not pay off with 1–4 small packages. Revisit later.

## Consequences

- Each package declares its own dependencies, so the boundaries between layers are explicit.
- CI is the single definition of "it works": a red CI blocks merging and releases.
