<!-- Clean-room, original project. See PROVENANCE.md. -->

<div align="center">

<img src="assets/logo.svg" width="104" alt="Rein" />

# Rein

**把模型勒在一条短缰绳上。** Rein 是一个可自托管、多用户的 **Loop-Engineering /
harness 平台**:可版本化的 harness manifest（diff / 评测 / 上线 / 回滚）、会把
自己失败重注入的自治任务循环、硬化代码沙箱、向量记忆、IM 渠道、以及一个 web 面板。
核心零依赖,在 Node 上直接跑 TypeScript。

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A523.6-brightgreen.svg)](https://nodejs.org)
[![Core runtime deps](https://img.shields.io/badge/core%20runtime%20deps-0-brightgreen.svg)](./packages/core)
[![Tests](https://img.shields.io/badge/tests-45%20passing-brightgreen.svg)](./packages)

[English](./README.md) · 简体中文

</div>

> **开源版。** Rein 是一个更完整的生产级 Loop-Engineering / harness 系统的**开源
> 版**——同一套思路的精简、可自托管实现。仓库里的每一样都真实、都有测试(`npm test`);
> 实时 IM 渠道和模型调用是 **BYO-key**(自带密钥)。它是 clean-room 原创实现,见
> [PROVENANCE.md](./PROVENANCE.md)。

---

## 为什么

一句 prompt 不是一个系统。Agent 一旦跑超过一轮,你就得回答三个工程问题——Rein
就是这三个答案,别的不做:

1. **这个 Agent 此刻到底是什么?我能安全地改它吗?** → 可版本化/diff/评测/回滚的 *manifest*。
2. **某一步错了,它怎么自我纠正?** → 把每次失败折叠进下一次尝试的 *loop*。
3. **上游 provider 挂了怎么办?** → 会 failover、会自愈的 *gateway*。

## 包含什么

| 包 | 干什么 | 依赖 |
|---|---|---|
| [`@lapland/rein-core`](./packages/core) | manifest · diff · 评测门 · loop · gateway | **0** |
| [`@lapland/rein-memory`](./packages/memory) | SQLite + 向量检索记忆 | **0**（`node:sqlite`) |
| [`@lapland/rein-sandbox`](./packages/sandbox) | 本地 + 硬化 Docker 代码 runner | **0** |
| [`@lapland/rein-server`](./packages/server) | 多用户 HTTP API、RBAC、持久化、托管面板 | **0** |
| [`@lapland/rein-web`](./packages/web) | web 面板（静态) | — |
| [`@lapland/rein-channels`](./packages/channels) | webhook + Telegram + 飞书 路由（HTTP,无 SDK) | **0** · BYO-key |
| [`@lapland/rein-agent`](./packages/agent) | 用 Claude（Anthropic API)驱动 loop | **0** · BYO-key |
| [`@lapland/rein`](./packages/cli) | 串起一切的 `rein` CLI | — |

## 三大核心机制

### 1 · 版本化 harness manifest

内容寻址快照的**只追加**历史 + 一个 `active` 指针。回滚只是移指针——历史不销毁。

```ts
import { ManifestStore, diffManifests, summarizeDiff } from '@lapland/rein-core';
const store = new ManifestStore();
store.snapshot(v1, { note: 'initial' });          // → v1
store.snapshot(v2, { note: 'add reviewer' });     // → v2
summarizeDiff(diffManifests(v1, v2));             // "+2 ~1 -0"
store.promote(2);                                 // v2 成为 active
store.rollback(1);                                // 指针回退;历史不销毁
```

### 2 · 带失败重注入的自治循环

尝试 → 评审 → *把失败折叠进下一次尝试* → 重复。用 `agentStep` 塞入真实模型;
评审反馈累积在 `ctx.feedback` 里。

```ts
import { runLoop } from '@lapland/rein-core';
import { agentStep, ClaudeRunner } from '@lapland/rein-agent';

const res = await runLoop({
  task: 'write divide() that never crashes',
  step: agentStep(new ClaudeRunner()),            // BYO ANTHROPIC_API_KEY
  review: (a) => hasGuard(a.output) ? { ok: true } : { ok: false, feedback: 'guard divide-by-zero' },
});
```

### 3 · Provider 网关

轮询 / 加权 / failover + 健康冷却——全程确定性,可复现。

```ts
import { Gateway } from '@lapland/rein-core';
const gw = new Gateway([{ name: 'primary', weight: 3 }, { name: 'secondary' }], { strategy: 'weighted' });
const answer = await gw.call((provider) => callModel(provider, prompt));  // 抛错就 failover
```

## 快速开始

需要 **Node ≥ 23.6**(直接跑 TypeScript,无需构建)。

```bash
npm install
npm test                    # 全仓 45 个测试
npm run demo                # 看失败重注入循环收敛

# 多用户服务 + web 面板
npm run serve               # 打印 URL + 一个 API token
# → 打开面板、粘 token、快照一个 manifest、跑 loop

# CLI 里的 memory & sandbox
node packages/cli/src/index.ts memory add "deploy the k8s cluster with helm"
node packages/cli/src/index.ts memory search "kubernetes helm"
echo 'console.log(6*7)' > /tmp/x.js && node packages/cli/src/index.ts sandbox run /tmp/x.js
```

## 架构

```
packages/
  core/       manifest · diff · 评测门 · loop · gateway   （零依赖)
  memory/     sqlite + 向量检索                            （零依赖)
  sandbox/    本地 runner + 硬化 Docker runner             （零依赖)
  server/     多用户 HTTP API · RBAC · 持久化              （零依赖)
  web/        静态 web 面板（server 托管)
  channels/   webhook · Telegram · 飞书（HTTP,BYO-key)   （零依赖)
  agent/      Claude runner（Anthropic API,BYO-key)      （零依赖)
  cli/        `rein` 命令
```

完整讲解见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。

## 实时集成（自带密钥）

离线核心不需要 key——`npm test` 和 `npm run serve` 全离线可跑。要上线:

- **模型** — `ClaudeRunner` 调 Anthropic Messages API;设 `ANTHROPIC_API_KEY`。
- **Telegram** — `TelegramChannel` 走 Bot API;设 bot token。
- **飞书 / Lark** — `FeishuChannel` 走开放 API;设 app id/secret。

每个适配器都是可注入 `fetch` 的纯 HTTP,请求形状都有单测,不用连网。

## 设计原则

- **零依赖。** 每个包运行时依赖都是 **0**。
- **确定 + 有测试。** 每个机制都把模型/网络/时钟换成 stub 做过单测——45 个测试,不 flaky。
- **与模型无关。** "跑一步"和"判分"由你注入。
- **直接跑 TypeScript。** Node ≥ 23.6 原生剥类型,免构建。

## 范围

这是开源版——机制 + 可自托管的服务,不是完整生产产品(计费、桌面打包、以及那些
要凭证/基础设施才能连的每一个 IM 渠道,都刻意不在这里)。见
[PROVENANCE.md](./PROVENANCE.md)。

## 许可

[Apache-2.0](./LICENSE)
