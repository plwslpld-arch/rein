# Architecture

Rein is a small monorepo of **zero-dependency** packages. Everything model- or
network-facing is *injected* (the model runner, the provider call, the channel
transport, the clock), so every package stays deterministic and unit-testable.

```
packages/
  core/       @lapland/rein-core      manifests · diff · eval gate · loop · gateway
  memory/     @lapland/rein-memory    SQLite (node:sqlite) + vector search
  sandbox/    @lapland/rein-sandbox   local subprocess runner + hardened Docker runner
  server/     @lapland/rein-server    multi-user HTTP API · token auth · RBAC · persistence
  web/        @lapland/rein-web       static web panel (served by the server)
  channels/   @lapland/rein-channels  webhook · Telegram · Feishu (plain HTTP, BYO-key)
  agent/      @lapland/rein-agent     Claude runner over the Anthropic Messages API (BYO-key)
  cli/        @lapland/rein           the `rein` command over all of it
```

The **core** is the heart; the other packages either persist it (`server`,
`memory`), execute for it (`sandbox`), talk to it (`channels`, `web`), or feed
a real model into its loop (`agent`).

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
