<!-- Clean-room, original project. See PROVENANCE.md. -->

<div align="center">

<img src="assets/logo.svg" width="110" alt="Rein" />

# Rein

**Keep the model on a short rein.** Rein is a dependency-free runtime for the
two things a serious agent needs and a chat wrapper doesn't: **versioned harness
manifests** you can diff / evaluate / promote / roll back, and **autonomous task
loops** that re-inject their own failures until a reviewer is satisfied.

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A523.6-brightgreen.svg)](https://nodejs.org)
[![Core runtime deps](https://img.shields.io/badge/core%20runtime%20deps-0-brightgreen.svg)](./packages/core)
[![Tests](https://img.shields.io/badge/tests-22%20passing-brightgreen.svg)](./packages/core/tests)

English · [简体中文](./README.zh-CN.md)

</div>

> **This is the open-source core.** Rein distills the mechanisms of a larger,
> production Loop-Engineering / harness system into a small, **zero-dependency**
> core you can read and run. The fuller product — multi-user isolation,
> multi-channel IM routing, sandboxed code execution, a desktop app — is out of
> scope here by design. It's an original, clean-room implementation (see
> [PROVENANCE.md](./PROVENANCE.md)), and nothing in this README describes
> behaviour that isn't in the code: `npm test` proves all of it.

---

## Why

A prompt is not a system. The moment an agent runs for more than one turn, you
need to answer three engineering questions:

1. **What exactly is this agent right now, and can I change it safely?**
   → a *harness manifest* you can version, diff, evaluate, and roll back.
2. **How does it recover when a step is wrong?**
   → a *loop* that folds each failure back into the next attempt.
3. **What happens when an upstream provider is down?**
   → a *gateway* that fails over and heals.

Rein is those three things, and nothing else. No framework, no runtime deps,
model-agnostic — you inject what runs a step and what judges it.

## The three mechanisms

### 1 · Versioned harness manifests

A manifest is the whole config of an agent runtime — system prompt, sub-agents,
tools, skills. `ManifestStore` keeps an **append-only** history of
content-addressed snapshots with an `active` pointer.

```ts
import { ManifestStore, diffManifests, summarizeDiff } from '@lapland/rein-core';

const store = new ManifestStore();
store.snapshot(v1, { note: 'initial' });          // → v1
store.snapshot(v2, { note: 'add reviewer' });     // → v2

console.log(summarizeDiff(diffManifests(v1, v2))); // "+2 ~1 -0"
store.promote(2);                                  // v2 is now active
store.rollback(1);                                 // pointer moves back; history intact
```

Snapshots are content-addressed (equal content ⇒ equal hash) and frozen, so a
version can never silently change under you. Rollback is a pointer move — you
can always roll forward again.

### 2 · Autonomous loop with failure re-injection

`runLoop` is attempt → review → *fold the failure into the next attempt* →
repeat. The reviewer's feedback accumulates in `ctx.feedback`, so the loop
learns from its own mistakes instead of retrying blindly.

```ts
import { runLoop } from '@lapland/rein-core';

const res = await runLoop({
  task: 'write divide() that never crashes',
  step:   (ctx) => ({ output: draft(ctx.task, ctx.feedback) }),
  review: (a)   => hasGuard(a.output) ? { ok: true }
                                      : { ok: false, feedback: 'guard divide-by-zero' },
  maxIterations: 8,
});
// res.ok, res.iterations, res.history — deterministic given deterministic step/review
```

Gate a new manifest on a suite before it ships:

```ts
import { promoteIfPasses } from '@lapland/rein-core';
const { promoted, report } = await promoteIfPasses(store, 2, cases, runner, scorer, 0.9);
// v2 becomes active only if it passes ≥ 90% of cases
```

### 3 · Provider gateway

Pick an upstream by strategy, fail over on error, recover after a cooldown —
all deterministic (no randomness), so behaviour is reproducible.

```ts
import { Gateway } from '@lapland/rein-core';

const gw = new Gateway(
  [{ name: 'primary', weight: 3 }, { name: 'secondary', weight: 1 }],
  { strategy: 'weighted' },
);
const answer = await gw.call((provider) => callModel(provider, prompt));
// on throw: primary is marked unhealthy and the call fails over to secondary
```

## Quick start

Requires **Node ≥ 23.6** (runs the TypeScript directly — no build step).

```bash
npm install
npm test          # 22 tests, zero-dependency core
npm run demo      # watch the failure-re-injection loop converge
```

Drive it from the CLI:

```bash
node packages/cli/src/index.ts manifest snapshot examples/agent.v1.json --note init
node packages/cli/src/index.ts manifest snapshot examples/agent.v2.json --note "add reviewer"
node packages/cli/src/index.ts manifest diff 1 2      #  v1 -> v2  +2 ~1 -0
node packages/cli/src/index.ts manifest promote 2
node packages/cli/src/index.ts gateway demo
```

## Architecture

```
packages/core   @lapland/rein-core   zero runtime deps
  manifest.ts     versioned, content-addressed manifests
  diff.ts         deterministic structural diff
  evaluate.ts     pluggable eval gate (pass-rate → promote)
  loop.ts         autonomous loop with failure re-injection
  gateway.ts      round-robin / weighted / failover + health
packages/cli    @lapland/rein        the `rein` command
```

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the full walkthrough.

## Design principles

- **Dependency-free core.** `packages/core` has zero runtime dependencies.
- **Deterministic.** No randomness, no hidden clock — every mechanism is unit-
  tested with the model swapped out for a stub.
- **Model-agnostic.** You inject what runs a step and what scores it; Rein owns
  the structure, not the model.
- **Runs TypeScript directly.** Node ≥ 23.6 strips types natively — no build to
  read, run, or contribute.

## Scope & non-goals

This edition is the mechanisms, not a product. Multi-user isolation, IM
channels, sandboxed execution, and the desktop UI are **out of scope here** by
design — see [PROVENANCE.md](./PROVENANCE.md).

## License

[Apache-2.0](./LICENSE)
