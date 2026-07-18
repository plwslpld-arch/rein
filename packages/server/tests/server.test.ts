import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Store, can, createServer } from '../src/index.ts';
import type { HarnessManifest } from '@lapland/rein-core';

const M = (systemPrompt: string): HarnessManifest => ({
  id: 'a',
  systemPrompt,
  subagents: [],
  tools: [],
  skills: [],
});

test('store: users, tokens, workspaces and manifest persistence', () => {
  const s = new Store();
  const u = s.createUser('alice', 'admin');
  assert.equal(s.userByToken(u.token)?.name, 'alice');
  assert.equal(s.userByToken('nope'), null);
  const ws = s.createWorkspace(u.id, 'main');
  const ms = s.loadManifests(ws.id);
  ms.snapshot(M('v1'));
  s.saveManifests(ws.id, ms);
  assert.equal(s.loadManifests(ws.id).history().length, 1);
  s.close();
});

test('rbac matrix', () => {
  assert.equal(can('admin', 'user:manage'), true);
  assert.equal(can('member', 'manifest:write'), true);
  assert.equal(can('viewer', 'manifest:write'), false);
  assert.equal(can('viewer', 'manifest:read'), true);
});

async function boot(role: 'admin' | 'viewer') {
  const store = new Store();
  const user = store.createUser('u', role);
  store.createWorkspace(user.id, 'main'); // workspace id 1
  const { server } = createServer({ store });
  await new Promise<void>((r) => server.listen(0, r));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  const auth = { authorization: 'Bearer ' + user.token, 'content-type': 'application/json' };
  const stop = async () => {
    await new Promise<void>((r) => server.close(() => r()));
    store.close();
  };
  return { base, auth, stop };
}

test('http: health is open, /api needs a token, snapshot round-trips', async () => {
  const { base, auth, stop } = await boot('admin');
  assert.equal((await fetch(base + '/api/health')).status, 200);
  assert.equal((await fetch(base + '/api/manifests?workspace=1')).status, 401);

  const post = await fetch(base + '/api/manifests?workspace=1', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify(M('v1')),
  });
  assert.equal(post.status, 200);

  const list = (await (await fetch(base + '/api/manifests?workspace=1', { headers: auth })).json()) as {
    history: unknown[];
  };
  assert.equal(list.history.length, 1);

  const loop = (await (await fetch(base + '/api/loop/demo', { method: 'POST', headers: auth })).json()) as {
    ok: boolean;
  };
  assert.equal(loop.ok, true);
  await stop();
});

test('http: a viewer is forbidden from writing', async () => {
  const { base, auth, stop } = await boot('viewer');
  const res = await fetch(base + '/api/manifests?workspace=1', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify(M('v1')),
  });
  assert.equal(res.status, 403);
  await stop();
});
