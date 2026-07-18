import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runLoop } from '@lapland/rein-core';
import { MockModelRunner, ClaudeRunner, agentStep, defaultRender } from '../src/index.ts';

test('agentStep drives runLoop to convergence with a mock model', async () => {
  // The stub only succeeds once it has seen the reviewer's feedback re-injected.
  const runner = new MockModelRunner((prompt) => (prompt.includes('rejected') ? 'DONE' : 'first try'));
  const res = await runLoop<string>({
    task: 'produce DONE',
    step: agentStep(runner),
    review: (a) => (a.output === 'DONE' ? { ok: true } : { ok: false, feedback: 'must output exactly DONE' }),
  });
  assert.equal(res.ok, true);
  assert.equal(res.iterations, 2);
  assert.equal(res.final?.output, 'DONE');
});

test('defaultRender folds prior feedback into the prompt', () => {
  const p = defaultRender({ task: 'do x', iteration: 2, feedback: ['too long', 'missing guard'] });
  assert.match(p, /do x/);
  assert.match(p, /too long/);
  assert.match(p, /missing guard/);
});

test('ClaudeRunner posts to the Messages API and reads the text (mock fetch)', async () => {
  let url = '';
  let headers: unknown;
  let body = '';
  const mock: typeof fetch = async (input, init) => {
    url = String(input);
    headers = init?.headers;
    body = String(init?.body ?? '');
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'hello from claude' }] }), {
      status: 200,
    });
  };
  const out = await new ClaudeRunner({ apiKey: 'sk-test', fetchImpl: mock }).complete('hi');
  assert.equal(out, 'hello from claude');
  assert.match(url, /api\.anthropic\.com\/v1\/messages/);
  assert.equal((headers as Record<string, string>)['x-api-key'], 'sk-test');
  assert.equal((JSON.parse(body) as { messages: { content: string }[] }).messages[0].content, 'hi');
});

test('ClaudeRunner without a key throws', async () => {
  await assert.rejects(new ClaudeRunner({ apiKey: '' }).complete('x'), /ANTHROPIC_API_KEY/);
});
