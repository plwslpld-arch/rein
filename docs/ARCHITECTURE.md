# Architecture

Rein's open-source edition is deliberately small: one dependency-free core
package and a thin CLI. Everything model- or network-facing is *injected*, so
the core stays deterministic and testable.

```
packages/
  core/          @lapland/rein-core   — zero runtime deps
    manifest.ts    versioned, content-addressed harness manifests
    diff.ts        deterministic structural diff between versions
    evaluate.ts    pluggable eval gate (pass-rate → promote)
    loop.ts        autonomous loop with failure re-injection
    gateway.ts     provider pool: round-robin / weighted / failover + health
  cli/           @lapland/rein        — `rein` command over the core
```

## The three mechanisms

### 1. Versioned harness manifests (`manifest.ts` + `diff.ts`)

A *harness manifest* is the whole config of an agent runtime — system prompt,
sub-agents, tools, skills. `ManifestStore` keeps an **append-only** history of
content-addressed snapshots with an `active` pointer:

- `snapshot()` freezes the current manifest as the next immutable version
  (hash = sha256 of a key-sorted serialization, so equal content ⇒ equal hash).
- `promote()` / `rollback()` only move the active pointer. History is never
  destroyed, so you can always roll forward again.
- `diffManifests()` gives the concrete, deterministic list of what changed
  between two versions — what you show a human (or gate a promote on) before a
  new harness goes live.

### 2. The eval gate (`evaluate.ts`)

`evaluate(manifest, cases, runner, scorer)` runs a suite against a manifest and
returns a pass-rate. `promoteIfPasses(store, v, …, threshold)` wires that
directly into version management: a snapshot only becomes `active` if it
measurably clears the bar. The runner (what executes a case) and scorer are
injected — a real agent, a stub, or a golden replay — so the gate itself has no
model dependency.

### 3. The autonomous loop (`loop.ts`)

`runLoop({ task, step, review, maxIterations })` is: attempt → review → if it
failed, fold the reviewer's feedback into the next attempt's context → repeat.
The load-bearing detail is **failure re-injection**: `ctx.feedback` accumulates
every failed review, so the loop corrects itself instead of blindly retrying.
`step` and `review` are injected, so the loop is fully deterministic in tests.

### Provider gateway (`gateway.ts`)

`Gateway` owns *which* upstream to call and *health* bookkeeping — not the call
itself. Strategies are `round-robin`, `weighted` (smooth weighted round robin —
deterministic), and `failover`. `call(fn)` runs `fn` against a picked provider,
and on throw marks it unhealthy and fails over to the next; unhealthy providers
recover after a cooldown.

## What's not here

The larger production edition adds multi-user isolation, multi-channel IM
routing, sandboxed code execution, and a desktop app. Those are intentionally
out of this open-source core — see [PROVENANCE.md](../PROVENANCE.md).
