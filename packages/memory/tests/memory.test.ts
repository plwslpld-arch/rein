import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore, hashEmbedder, cosine } from '../src/index.ts';

test('remember returns an id and grows the store', () => {
  const m = new MemoryStore();
  const r = m.remember('the cat sat on the mat', { tag: 'a' });
  assert.equal(typeof r.id, 'number');
  assert.equal(m.size(), 1);
  assert.deepEqual(m.get(r.id)?.meta, { tag: 'a' });
  m.close();
});

test('search ranks the closest text first', () => {
  const m = new MemoryStore();
  m.remember('deploy the kubernetes cluster with helm');
  m.remember('the cat sat on the mat');
  m.remember('scale the k8s deployment and helm chart');
  const hits = m.search('kubernetes helm deployment', 2);
  assert.equal(hits.length, 2);
  // both k8s-ish rows should outrank the cat row, which is excluded from top-2
  assert.ok(hits.every((h) => !h.text.includes('cat')));
  // scores are sorted descending
  assert.ok(hits[0].score >= hits[1].score);
  m.close();
});

test('the default embedder is deterministic', () => {
  const e = hashEmbedder();
  assert.deepEqual(e('hello world'), e('hello world'));
  assert.ok(cosine(e('hello'), e('hello')) > 0.999);
});

test('meta round-trips as JSON', () => {
  const m = new MemoryStore();
  const r = m.remember('note', { nested: { a: 1 }, list: [1, 2] });
  assert.deepEqual(m.get(r.id)?.meta, { nested: { a: 1 }, list: [1, 2] });
  m.close();
});
