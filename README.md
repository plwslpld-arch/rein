<!-- Clean-room, original project. See PROVENANCE.md. -->

<div align="center">

<img src="assets/logo.svg" width="104" alt="Rein" />

# Rein

**Keep the model on a short rein.** Rein is a self-hostable, multi-user
**Loop-Engineering / harness platform** — versioned harness manifests you can
diff / evaluate / promote / roll back, autonomous task loops that re-inject
their own failures, a hardened code sandbox, vector memory, IM channels, and a
web panel. Dependency-free core; runs TypeScript directly on Node.

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A523.6-brightgreen.svg)](https://nodejs.org)
[![Core runtime deps](https://img.shields.io/badge/core%20runtime%20deps-0-brightgreen.svg)](./packages/core)
[![Tests](https://img.shields.io/badge/tests-45%20passing-brightgreen.svg)](./packages)

English · [简体中文](./README.zh-CN.md)

</div>

> **Open-source edition.** Rein is the open-source edition of a larger,
> production Loop-Engineering / harness system — a simplified, self-hostable
> build of the same ideas. Everything in this repo is real and tested
> (`npm test`); the live IM channels and the model runner are **bring-your-own-key**.
> It is an original, clean-room implementation — see [PROVENANCE.md](./PROVENANCE.md).

---

## Why

A prompt is not a system. The moment an agent runs for more than one turn, you
need to answer three engineering questions — and Rein is those answers, nothing
more:

1. **What exactly is this agent right now, and can I change it safely?**
   → a *harness manifest* you can version, diff, evaluate, and roll back.
2. **How does it recover when a step is wrong?**
   → a *loop* that folds each failure back into the next attempt.
3. **What happens when an upstream provider is down?**
   → a *gateway* that fails over and heals.

## What's inside

| Package | What it does | Deps |
|---|---|---|
| [`@lapland/rein-core`](./packages/core) | manifests · diff · eval gate · loop · gateway | **0** |
| [`@lapland/rein-memory`](./packages/memory) | SQLite + vector search memory | **0** (`node:sqlite`) |
| [`@lapland/rein-sandbox`](./packages/sandbox) | local + hardened Docker code runners | **0** |
| [`@lapland/rein-server`](./packages/server) | multi-user HTTP API, RBAC, persistence, serves the panel | **0** |
| [`@lapland/rein-web`](./packages/web) | the web panel (static) | — |
| [`@lapland/rein-channels`](./packages/channels) | webhook + Telegram + Feishu routing (HTTP, no SDK) | **0** · BYO-key |
| [`@lapland/rein-agent`](./packages/agent) | drive the loop with Claude (Anthropic API) | **0** · BYO-key |
| [`@lapland/rein`](./packages/cli) | the `rein` CLI over all of it | — |

## The core mechanisms

### 1 · Version your agent's whole config (harness manifests)

A manifest is an agent's **entire** configuration — system prompt, sub-agents,
tools, skills. Every change is frozen as an immutable snapshot (nothing is
edited in place); an `active` pointer marks the live one. Rollback just moves
the pointer — old snapshots never disappear.

```ts
import { ManifestStore, diffManifests, summarizeDiff } from '@lapland/rein-core';
const store = new ManifestStore();
store.snapshot(v1, { note: 'initial' });          // → v1
store.snapshot(v2, { note: 'add reviewer' });     // → v2
summarizeDiff(diffManifests(v1, v2));             // "+2 ~1 -0"
store.promote(2);                                 // v2 is active
store.rollback(1);                                // pointer back; history intact
```

### 2 · Autonomous loop with failure re-injection

Attempt → review → *fold the failure into the next attempt* → repeat. Drop a
real model in with `agentStep`; the reviewer's feedback accumulates in
`ctx.feedback`.

```ts
import { runLoop } from '@lapland/rein-core';
import { agentStep, ClaudeRunner } from '@lapland/rein-agent';

const res = await runLoop({
  task: 'write divide() that never crashes',
  step: agentStep(new ClaudeRunner()),            // BYO ANTHROPIC_API_KEY
  review: (a) => hasGuard(a.output) ? { ok: true } : { ok: false, feedback: 'guard divide-by-zero' },
});
```

### 3 · Provider gateway

Round-robin / weighted / failover across upstreams, with health + cooldown —
deterministic, so it's reproducible.

```ts
import { Gateway } from '@lapland/rein-core';
const gw = new Gateway([{ name: 'primary', weight: 3 }, { name: 'secondary' }], { strategy: 'weighted' });
const answer = await gw.call((provider) => callModel(provider, prompt));  // fails over on throw
```

## Quick start

Requires **Node ≥ 23.6** (runs the TypeScript directly — no build step).

```bash
npm install
npm test                    # 45 tests across the workspace
npm run demo                # watch the failure-re-injection loop converge

# the multi-user server + web panel
npm run serve               # prints a URL + an API token
# → open the panel, paste the token, snapshot a manifest, run the loop

# memory & sandbox from the CLI
node packages/cli/src/index.ts memory add "deploy the k8s cluster with helm"
node packages/cli/src/index.ts memory search "kubernetes helm"
echo 'console.log(6*7)' > /tmp/x.js && node packages/cli/src/index.ts sandbox run /tmp/x.js
```

## Architecture

```
packages/
  core/       manifests · diff · eval gate · loop · gateway   (zero deps)
  memory/     sqlite + vector search                          (zero deps)
  sandbox/    local runner + hardened Docker runner           (zero deps)
  server/     multi-user HTTP API · RBAC · persistence        (zero deps)
  web/        static web panel (served by the server)
  channels/   webhook · Telegram · Feishu (HTTP, BYO-key)     (zero deps)
  agent/      Claude runner via the Anthropic API (BYO-key)   (zero deps)
  cli/        the `rein` command
```

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for the full walkthrough.

## Live integrations (bring-your-own-key)

The offline core needs no keys — `npm test` and `npm run serve` run fully
offline. To go live:

- **Model** — `ClaudeRunner` calls the Anthropic Messages API; set `ANTHROPIC_API_KEY`.
- **Telegram** — `TelegramChannel` uses the Bot API; set a bot token.
- **Feishu / Lark** — `FeishuChannel` uses the open API; set app id/secret.

Every adapter is plain HTTP with an injectable `fetch`, so the request shape is
unit-tested without a network.

## Design principles

- **Dependency-free.** Every package has **zero** runtime dependencies.
- **Deterministic & tested.** Every mechanism is unit-tested with the model,
  network, and clock swapped for stubs — 45 tests, no flakes.
- **Model-agnostic.** You inject what runs a step and what scores it.
- **Runs TypeScript directly.** Node ≥ 23.6 strips types natively — no build.

## Scope

This is the open-source edition — the mechanisms and a self-hostable server,
not the full production product (billing, desktop packaging, and every IM
channel live behind credentials/infra are out of scope here). See
[PROVENANCE.md](./PROVENANCE.md).

## License

[Apache-2.0](./LICENSE)
