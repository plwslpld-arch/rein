<!-- Clean-room, original project. See PROVENANCE.md. -->

<div align="center">

<img src="assets/logo.svg" width="110" alt="Rein" />

# Rein

**把模型勒在一条短缰绳上。** Rein 是一个零依赖的 harness 运行时,只做严肃 Agent
真正需要、而聊天壳做不到的两件事:**可版本化的 harness manifest**(能 diff /
评测 / 上线 / 回滚),以及**会把自己的失败重新喂回下一轮、直到评审通过的自治任务
循环**。

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A523.6-brightgreen.svg)](https://nodejs.org)
[![Core runtime deps](https://img.shields.io/badge/core%20runtime%20deps-0-brightgreen.svg)](./packages/core)
[![Tests](https://img.shields.io/badge/tests-22%20passing-brightgreen.svg)](./packages/core/tests)

[English](./README.md) · 简体中文

</div>

> **这是开源核心版。** Rein 把一个更完整的生产级 Loop-Engineering / harness
> 系统的机制,提炼成一个可读、可跑的**零依赖**核心。完整产品(多用户隔离、多渠道
> IM 路由、沙箱代码执行、桌面端)刻意不在这里。它是 clean-room 原创实现
> (见 [PROVENANCE.md](./PROVENANCE.md));README 里写的每一条行为都在代码里:
> `npm test` 全部可证,不吹一句代码里没有的东西。

---

## 为什么

一句 prompt 不是一个系统。Agent 一旦跑超过一轮,你就得回答三个工程问题:

1. **这个 Agent 此刻到底是什么?我能安全地改它吗?**
   → 一个能版本化、diff、评测、回滚的 *harness manifest*。
2. **某一步错了,它怎么自我纠正?**
   → 一个把每次失败折叠进下一次尝试的 *loop*。
3. **上游 provider 挂了会怎样?**
   → 一个会 failover、会自愈的 *gateway*。

Rein 就是这三件事,别的不做。没有框架、零运行时依赖、与模型无关——"跑一步"和
"判分"都由你注入。

## 三大机制

### 1 · 版本化 harness manifest

manifest 是一个 Agent 运行时的完整配置——system prompt、子 agent、工具、技能。
`ManifestStore` 用**只追加**的历史保存内容寻址的快照,外加一个 `active` 指针。

```ts
import { ManifestStore, diffManifests, summarizeDiff } from '@lapland/rein-core';

const store = new ManifestStore();
store.snapshot(v1, { note: 'initial' });          // → v1
store.snapshot(v2, { note: 'add reviewer' });     // → v2

console.log(summarizeDiff(diffManifests(v1, v2))); // "+2 ~1 -0"
store.promote(2);                                  // v2 成为 active
store.rollback(1);                                 // 指针回退;历史不销毁
```

快照是内容寻址的(内容相同 ⇒ hash 相同)且被冻结,所以一个版本不会在你背后悄悄
变。回滚只是移指针——你随时能再滚回去。

### 2 · 带失败重注入的自治循环

`runLoop` 是:尝试 → 评审 → *把失败折叠进下一次尝试* → 重复。评审反馈累积在
`ctx.feedback` 里,所以循环是从自己的错误里学,而不是盲目重试。

```ts
import { runLoop } from '@lapland/rein-core';

const res = await runLoop({
  task: 'write divide() that never crashes',
  step:   (ctx) => ({ output: draft(ctx.task, ctx.feedback) }),
  review: (a)   => hasGuard(a.output) ? { ok: true }
                                      : { ok: false, feedback: 'guard divide-by-zero' },
  maxIterations: 8,
});
// res.ok / res.iterations / res.history —— 只要 step/review 确定,结果就确定
```

新 manifest 上线前先过一遍评测门:

```ts
import { promoteIfPasses } from '@lapland/rein-core';
const { promoted, report } = await promoteIfPasses(store, 2, cases, runner, scorer, 0.9);
// 只有通过率 ≥ 90% 时,v2 才会被 promote 成 active
```

### 3 · Provider 网关

按策略挑上游、出错就 failover、冷却后自愈——全程确定性(无随机),行为可复现。

```ts
import { Gateway } from '@lapland/rein-core';

const gw = new Gateway(
  [{ name: 'primary', weight: 3 }, { name: 'secondary', weight: 1 }],
  { strategy: 'weighted' },
);
const answer = await gw.call((provider) => callModel(provider, prompt));
// 抛错时:primary 被标记不健康,调用自动 failover 到 secondary
```

## 快速开始

需要 **Node ≥ 23.6**(直接跑 TypeScript,无需构建步骤)。

```bash
npm install
npm test          # 22 个测试,零依赖核心
npm run demo      # 看失败重注入循环收敛
```

用 CLI 驱动:

```bash
node packages/cli/src/index.ts manifest snapshot examples/agent.v1.json --note init
node packages/cli/src/index.ts manifest snapshot examples/agent.v2.json --note "add reviewer"
node packages/cli/src/index.ts manifest diff 1 2      #  v1 -> v2  +2 ~1 -0
node packages/cli/src/index.ts manifest promote 2
node packages/cli/src/index.ts gateway demo
```

## 架构

```
packages/core   @lapland/rein-core   零运行时依赖
  manifest.ts     版本化、内容寻址的 manifest
  diff.ts         确定性结构 diff
  evaluate.ts     可插拔评测门(通过率 → promote)
  loop.ts         带失败重注入的自治循环
  gateway.ts      轮询 / 加权 / failover + 健康
packages/cli    @lapland/rein        `rein` 命令
```

完整讲解见 [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)。

## 设计原则

- **核心零依赖。** `packages/core` 没有任何运行时依赖。
- **确定性。** 无随机、无隐藏时钟——每个机制都在把模型换成 stub 的情况下做了单测。
- **与模型无关。** "跑一步"和"判分"由你注入;Rein 只拥有结构,不拥有模型。
- **直接跑 TypeScript。** Node ≥ 23.6 原生剥类型——读、跑、改都不用构建。

## 范围与非目标

本版是机制,不是产品。多用户隔离、IM 渠道、沙箱执行、桌面 UI 都**刻意不在这里**
——见 [PROVENANCE.md](./PROVENANCE.md)。

## 许可

[Apache-2.0](./LICENSE)
