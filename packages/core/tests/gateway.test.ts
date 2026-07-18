import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Gateway } from '../src/index.ts';

test('round-robin cycles evenly over healthy providers', () => {
  const gw = new Gateway([{ name: 'a' }, { name: 'b' }, { name: 'c' }], { strategy: 'round-robin' });
  const picks = Array.from({ length: 6 }, () => gw.pick());
  assert.deepEqual(picks, ['a', 'b', 'c', 'a', 'b', 'c']);
});

test('weighted distributes picks proportionally (smooth WRR)', () => {
  const gw = new Gateway([{ name: 'a', weight: 3 }, { name: 'b', weight: 1 }], { strategy: 'weighted' });
  const counts: Record<string, number> = { a: 0, b: 0 };
  for (let i = 0; i < 8; i++) counts[gw.pick()!]++;
  assert.equal(counts.a, 6); // 3:1 over 8 picks
  assert.equal(counts.b, 2);
});

test('failover sticks to the first healthy provider, then moves on', () => {
  const gw = new Gateway([{ name: 'a' }, { name: 'b' }], { strategy: 'failover' });
  assert.equal(gw.pick(), 'a');
  gw.markUnhealthy('a');
  assert.equal(gw.pick(), 'b');
});

test('call() fails over past a throwing provider', async () => {
  const gw = new Gateway([{ name: 'a' }, { name: 'b' }], { strategy: 'failover' });
  const used = await gw.call(async (p) => {
    if (p === 'a') throw new Error('a down');
    return p;
  });
  assert.equal(used, 'b');
  assert.equal(gw.snapshot().find((s) => s.name === 'a')?.healthy, false);
});

test('an unhealthy provider recovers after the cooldown', () => {
  let clock = 1000;
  const gw = new Gateway([{ name: 'a' }, { name: 'b' }], {
    strategy: 'round-robin',
    cooldownMs: 500,
    now: () => clock,
  });
  gw.markUnhealthy('a');
  assert.equal(gw.snapshot().find((s) => s.name === 'a')?.healthy, false);
  clock += 600; // past cooldown
  assert.equal(gw.snapshot().find((s) => s.name === 'a')?.healthy, true);
});

test('call() throws when every provider is down', async () => {
  const gw = new Gateway([{ name: 'a' }], { strategy: 'failover' });
  await assert.rejects(gw.call(async () => {
    throw new Error('boom');
  }), /boom/);
});
