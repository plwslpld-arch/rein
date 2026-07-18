import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ManifestStore, evaluate, promoteIfPasses } from '../src/index.ts';
import type { HarnessManifest, EvalCase } from '../src/index.ts';

// A toy "agent": the manifest's systemPrompt lists allowed operations;
// the runner echoes whether the requested op is allowed. Deterministic.
const runner = (m: HarnessManifest, input: string) => m.systemPrompt.includes(input);
const scorer = (c: EvalCase<string>, out: unknown) => out === c.expected;

const cases: EvalCase<string>[] = [
  { name: 'allows add', input: 'add', expected: true },
  { name: 'allows sub', input: 'sub', expected: true },
  { name: 'blocks rm', input: 'rm', expected: false },
];

test('evaluate computes a pass rate', async () => {
  const good: HarnessManifest = {
    id: 'a',
    systemPrompt: 'ops: add sub',
    subagents: [],
    tools: [],
    skills: [],
  };
  const report = await evaluate(good, cases, runner, scorer);
  assert.equal(report.total, 3);
  assert.equal(report.passed, 3);
  assert.equal(report.passRate, 1);
});

test('promoteIfPasses gates promotion on the threshold', async () => {
  const store = new ManifestStore();
  // v1 is missing "sub" -> only 2/3 pass
  store.snapshot({ id: 'a', systemPrompt: 'ops: add', subagents: [], tools: [], skills: [] });
  // v2 has both -> 3/3
  store.snapshot({ id: 'a', systemPrompt: 'ops: add sub', subagents: [], tools: [], skills: [] });

  const bad = await promoteIfPasses(store, 1, cases, runner, scorer, 0.9);
  assert.equal(bad.promoted, false);
  assert.equal(store.active(), null); // nothing promoted

  const good = await promoteIfPasses(store, 2, cases, runner, scorer, 0.9);
  assert.equal(good.promoted, true);
  assert.equal(store.active()?.version, 2);
});

test('a throwing runner counts as a failing case, not a crash', async () => {
  const boom = () => {
    throw new Error('provider down');
  };
  const report = await evaluate(
    { id: 'a', systemPrompt: '', subagents: [], tools: [], skills: [] },
    [{ name: 'x', input: 'x' }],
    boom,
    () => true,
  );
  assert.equal(report.passed, 0);
  assert.match(report.results[0].detail ?? '', /provider down/);
});
