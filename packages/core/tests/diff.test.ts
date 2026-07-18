import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffManifests, summarizeDiff } from '../src/index.ts';
import type { HarnessManifest } from '../src/index.ts';

const a: HarnessManifest = {
  id: 'agent',
  systemPrompt: 'v1',
  subagents: [],
  tools: [{ name: 'search', description: 'web' }],
  skills: [{ name: 'plan', description: 'planning' }],
};

test('detects changed / added / removed', () => {
  const b: HarnessManifest = {
    id: 'agent',
    systemPrompt: 'v2', // changed
    subagents: [{ name: 'reviewer', systemPrompt: 'review' }], // added
    tools: [{ name: 'search', description: 'web' }],
    skills: [], // removed skill[0]
  };
  const changes = diffManifests(a, b);
  const byKind = (k: string) => changes.filter((c) => c.kind === k).map((c) => c.path);

  assert.deepEqual(byKind('changed'), ['systemPrompt']);
  assert.ok(byKind('added').includes('subagents[0]'));
  assert.ok(byKind('removed').includes('skills[0]'));
});

test('identical manifests produce an empty diff', () => {
  assert.deepEqual(diffManifests(a, structuredClone(a)), []);
});

test('summarizeDiff counts by kind', () => {
  const b = { ...a, systemPrompt: 'v2', skills: [] };
  assert.equal(summarizeDiff(diffManifests(a, b)), '+0 ~1 -1');
});
