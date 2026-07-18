import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HttpChannel,
  Router,
  parseTelegramUpdate,
  parseFeishuEvent,
  TelegramClient,
  FeishuClient,
} from '../src/index.ts';

test('HttpChannel round-trips a webhook message', async () => {
  const ch = new HttpChannel();
  await ch.start((m) => `echo:${m.text}`);
  const res = await fetch(`http://127.0.0.1:${ch.address()}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ from: 'u1', text: 'hi' }),
  });
  const body = (await res.json()) as { reply: string };
  assert.equal(body.reply, 'echo:hi');
  await ch.stop();
});

test('Router fans a handler out to its channels', async () => {
  const ch = new HttpChannel();
  const r = new Router().add(ch);
  assert.equal(r.list().length, 1);
  await r.startAll(() => 'ok');
  const res = await fetch(`http://127.0.0.1:${ch.address()}/webhook`, {
    method: 'POST',
    body: JSON.stringify({ from: 'a', text: 'x' }),
  });
  assert.equal(((await res.json()) as { reply: string }).reply, 'ok');
  await r.stopAll();
});

test('parseTelegramUpdate extracts text or returns null', () => {
  assert.deepEqual(parseTelegramUpdate({ message: { from: { id: 7 }, text: 'hello' } }), {
    channel: 'telegram',
    from: '7',
    text: 'hello',
  });
  assert.equal(parseTelegramUpdate({ message: {} }), null);
});

test('parseFeishuEvent unwraps the message content', () => {
  const ev = {
    event: { sender: { sender_id: { open_id: 'ou_x' } }, message: { content: JSON.stringify({ text: 'hi feishu' }) } },
  };
  assert.deepEqual(parseFeishuEvent(ev), { channel: 'feishu', from: 'ou_x', text: 'hi feishu' });
  assert.equal(parseFeishuEvent({}), null);
});

test('TelegramClient.send posts to the Bot API (mock fetch)', async () => {
  let url = '';
  let body = '';
  const mock: typeof fetch = async (input, init) => {
    url = String(input);
    body = String(init?.body ?? '');
    return new Response('{}', { status: 200 });
  };
  await new TelegramClient('TOKEN', mock).send('123', 'yo');
  assert.match(url, /botTOKEN\/sendMessage/);
  assert.deepEqual(JSON.parse(body), { chat_id: '123', text: 'yo' });
});

test('FeishuClient fetches a token then sends (mock fetch)', async () => {
  const calls: string[] = [];
  const mock: typeof fetch = async (input) => {
    const u = String(input);
    calls.push(u);
    if (u.includes('tenant_access_token')) {
      return new Response(JSON.stringify({ tenant_access_token: 't123' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };
  await new FeishuClient('app', 'secret', mock).send('ou_1', 'hi');
  assert.ok(calls.some((u) => u.includes('tenant_access_token')));
  assert.ok(calls.some((u) => u.includes('im/v1/messages')));
});
