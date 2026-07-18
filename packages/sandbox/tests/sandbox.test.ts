import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalSandbox, DockerSandbox, dockerAvailable } from '../src/index.ts';

test('LocalSandbox runs node code and captures stdout', async () => {
  const box = new LocalSandbox();
  const res = await box.run('console.log(6 * 7)');
  assert.equal(res.exitCode, 0);
  assert.equal(res.stdout.trim(), '42');
  assert.equal(res.timedOut, false);
});

test('LocalSandbox reports a non-zero exit and stderr on failure', async () => {
  const box = new LocalSandbox();
  const res = await box.run('throw new Error("boom")');
  assert.notEqual(res.exitCode, 0);
  assert.match(res.stderr, /boom/);
});

test('LocalSandbox enforces a timeout on runaway code', async () => {
  const box = new LocalSandbox();
  const res = await box.run('while (true) {}', { timeoutMs: 300 });
  assert.equal(res.timedOut, true);
});

test('LocalSandbox runs shell code', async () => {
  const box = new LocalSandbox();
  const res = await box.run('echo hi', { language: 'shell' });
  assert.equal(res.stdout.trim(), 'hi');
});

test('DockerSandbox runs hardened when Docker is available (skipped otherwise)', async (t) => {
  if (!(await dockerAvailable())) {
    t.skip('docker not available');
    return;
  }
  const box = new DockerSandbox();
  const res = await box.run('console.log("in-container")');
  assert.equal(res.exitCode, 0);
  assert.match(res.stdout, /in-container/);
});
