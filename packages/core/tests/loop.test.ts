import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runLoop } from '../src/index.ts';

test('failure feedback is re-injected into the next iteration', async () => {
  // The stub only "fixes" its output once it has seen the reviewer's feedback.
  const res = await runLoop<string>({
    task: 'produce OK',
    step: (ctx) => ({ output: ctx.feedback.includes('add-ok') ? 'OK' : 'nope' }),
    review: (a) => (a.output === 'OK' ? { ok: true } : { ok: false, feedback: 'add-ok' }),
  });
  assert.equal(res.ok, true);
  assert.equal(res.iterations, 2); // failed once, converged on the retry
  assert.equal(res.final?.output, 'OK');
});

test('gives up after maxIterations without crashing', async () => {
  const res = await runLoop<null>({
    task: null,
    step: () => ({ output: 'always-bad' }),
    review: () => ({ ok: false, feedback: 'still bad' }),
    maxIterations: 3,
  });
  assert.equal(res.ok, false);
  assert.equal(res.iterations, 3);
  assert.equal(res.history.length, 3);
});

test('feedback accumulates across iterations', async () => {
  const seen: number[] = [];
  await runLoop<null>({
    task: null,
    step: (ctx) => {
      seen.push(ctx.feedback.length);
      return { output: 'x' };
    },
    review: () => ({ ok: false, feedback: 'more' }),
    maxIterations: 3,
  });
  assert.deepEqual(seen, [0, 1, 2]); // 0 feedback, then 1, then 2
});

test('maxIterations < 1 is rejected', async () => {
  await assert.rejects(
    runLoop<null>({ task: null, step: () => ({ output: 1 }), review: () => ({ ok: true }), maxIterations: 0 }),
    /maxIterations/,
  );
});
