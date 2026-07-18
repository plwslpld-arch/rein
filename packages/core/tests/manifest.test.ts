import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ManifestStore, hashManifest } from '../src/index.ts';
import type { HarnessManifest } from '../src/index.ts';

const base: HarnessManifest = {
  id: 'agent',
  systemPrompt: 'you are helpful',
  subagents: [],
  tools: [{ name: 'search', description: 'web search' }],
  skills: [],
};

const fixedNow = () => new Date('2026-07-18T00:00:00.000Z');

test('hash is content-addressed and key-order independent', () => {
  const reordered: HarnessManifest = {
    skills: [],
    tools: [{ description: 'web search', name: 'search' }],
    subagents: [],
    systemPrompt: 'you are helpful',
    id: 'agent',
  };
  assert.equal(hashManifest(base), hashManifest(reordered));
});

test('snapshot assigns incrementing versions and preserves history', () => {
  const store = new ManifestStore();
  const v1 = store.snapshot(base, { now: fixedNow, note: 'init' });
  const v2 = store.snapshot({ ...base, systemPrompt: 'be terse' }, { now: fixedNow });
  assert.equal(v1.version, 1);
  assert.equal(v2.version, 2);
  assert.notEqual(v1.hash, v2.hash);
  assert.equal(store.history().length, 2);
});

test('promote / rollback move a pointer without destroying history', () => {
  const store = new ManifestStore();
  store.snapshot(base, { now: fixedNow });
  store.snapshot({ ...base, systemPrompt: 'v2' }, { now: fixedNow });
  store.promote(2);
  assert.equal(store.active()?.version, 2);
  store.rollback(1);
  assert.equal(store.active()?.version, 1);
  // history intact — we can still go forward again
  assert.equal(store.history().length, 2);
  store.promote(2);
  assert.equal(store.active()?.version, 2);
});

test('snapshots are frozen copies — mutating the source does not leak', () => {
  const store = new ManifestStore();
  const src = structuredClone(base);
  store.snapshot(src, { now: fixedNow });
  src.systemPrompt = 'mutated after snapshot';
  assert.equal(store.get(1)?.manifest.systemPrompt, 'you are helpful');
});

test('promote of an unknown version throws', () => {
  const store = new ManifestStore();
  assert.throws(() => store.promote(99), /unknown version/);
});

test('round-trips through JSON', () => {
  const store = new ManifestStore();
  store.snapshot(base, { now: fixedNow });
  store.promote(1);
  const revived = ManifestStore.fromJSON(JSON.parse(JSON.stringify(store.toJSON())));
  assert.equal(revived.active()?.version, 1);
  assert.equal(revived.get(1)?.hash, store.get(1)?.hash);
});
