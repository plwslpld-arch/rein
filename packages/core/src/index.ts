// @lapland/rein core — the harness runtime, dependency-free.
export type { HarnessManifest, SubagentDef, ToolDef, SkillDef, Snapshot } from './types.ts';
export { ManifestStore, hashManifest, stableStringify } from './manifest.ts';
export type { SnapshotOptions } from './manifest.ts';
export { diffManifests, summarizeDiff } from './diff.ts';
export type { Change } from './diff.ts';
export { evaluate, promoteIfPasses } from './evaluate.ts';
export type { EvalCase, CaseResult, EvalReport, Runner, Scorer } from './evaluate.ts';
export { runLoop } from './loop.ts';
export type { LoopContext, LoopOptions, LoopResult, LoopRecord, Attempt, Review } from './loop.ts';
export { Gateway } from './gateway.ts';
export type { Provider, Strategy, GatewayOptions } from './gateway.ts';
