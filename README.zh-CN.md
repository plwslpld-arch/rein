<!-- Clean-room, original project. See PROVENANCE.md. -->

<div align="center">

<img src="assets/logo.svg" width="104" alt="Rein" />

# Rein

**给 AI agent 装一条「短缰绳」。** Rein 是一个能自己部署、多人一起用的平台,帮你把
一个 AI agent 真正「管起来」:它的整套配置能存版本、比改动、测过了才上线、随时回退;
任务做错了会自动把错误反馈喂回去重做;还带一个跑代码的安全沙箱、一份记忆、聊天渠道
接入(Telegram / 飞书)、和一个网页后台。核心不依赖任何第三方库,在 Node 上直接跑
TypeScript,不用打包。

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

### 1 · 把 agent 配置当代码来管(harness manifest)

一份 manifest 就是一个 agent 的**整套配置**(系统提示词、子 agent、工具、技能)。每
改一版就存成一个**改不了的快照**,只增不改;当前用哪一版,用一个 `active` 指针指着。
回滚就是把指针挪回去——旧快照永远还在,随时能再滚回来。

```ts
import { ManifestStore, diffManifests, summarizeDiff } from '@lapland/rein-core';
const store = new ManifestStore();
store.snapshot(v1, { note: 'initial' });          // → v1
store.snapshot(v2, { note: 'add reviewer' });     // → v2
summarizeDiff(diffManifests(v1, v2));             // "+2 ~1 -0"
store.promote(2);                                 // v2 成为 active
store.rollback(1);                                // 指针回退;历史不销毁
```

### 2 · 会自我纠错的任务循环(失败重注入)

做一次 → 让评审看一眼 → *把这次的错误反馈塞进下一次* → 再做,直到过关。用
`agentStep` 就能塞进真实模型;每次失败的反馈都攒在 `ctx.feedback` 里,所以它是从
自己的错误里学,而不是傻傻地重试。

```ts
import { runLoop } from '@lapland/rein-core';
import { agentStep, ClaudeRunner } from '@lapland/rein-agent';

const res = await runLoop({
  task: 'write divide() that never crashes',
  step: agentStep(new ClaudeRunner()),            // BYO ANTHROPIC_API_KEY
  review: (a) => hasGuard(a.output) ? { ok: true } : { ok: false, feedback: 'guard divide-by-zero' },
});
```

### 3 · 多个供应商之间自动切换(网关)

在几个模型供应商之间挑一个来用(轮流 / 按权重 / 主备);某个挂了自动切到下一个,过
一会儿再探活、恢复。全程不带随机,结果可复现。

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
