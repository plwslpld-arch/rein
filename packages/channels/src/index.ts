import { createServer } from 'node:http';
import type { Server } from 'node:http';

export interface InboundMessage {
  channel: string;
  from: string;
  text: string;
}

/** Return a string to reply, or nothing to stay silent. */
export type Handler = (msg: InboundMessage) => Promise<string | void> | string | void;

export interface Channel {
  readonly name: string;
  start(handler: Handler): Promise<void>;
  stop(): Promise<void>;
}

/** Fan a single handler out across several channels. */
export class Router {
  private channels: Channel[] = [];

  add(channel: Channel): this {
    this.channels.push(channel);
    return this;
  }

  list(): readonly Channel[] {
    return this.channels;
  }

  async startAll(handler: Handler): Promise<void> {
    await Promise.all(this.channels.map((c) => c.start(handler)));
  }

  async stopAll(): Promise<void> {
    await Promise.all(this.channels.map((c) => c.stop()));
  }
}

// --------------------------------------------------------------------------
// HttpChannel — a webhook channel. Fully self-contained, no credentials.
// POST /webhook {"from": "...", "text": "..."} -> { "reply": "..." }
// --------------------------------------------------------------------------

export class HttpChannel implements Channel {
  readonly name = 'http';
  private server: Server | null = null;
  private port: number;

  constructor(opts: { port?: number } = {}) {
    this.port = opts.port ?? 0;
  }

  address(): number {
    const a = this.server?.address();
    return a && typeof a === 'object' ? a.port : this.port;
  }

  async start(handler: Handler): Promise<void> {
    this.server = createServer((req, res) => {
      if (req.method !== 'POST' || !req.url?.startsWith('/webhook')) {
        res.writeHead(404).end();
        return;
      }
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        void (async () => {
          try {
            const { from, text } = JSON.parse(body || '{}') as { from?: string; text?: string };
            const reply = await handler({ channel: this.name, from: from ?? 'anon', text: text ?? '' });
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ reply: reply ?? null }));
          } catch (err) {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
          }
        })();
      });
    });
    await new Promise<void>((r) => this.server!.listen(this.port, r));
  }

  async stop(): Promise<void> {
    if (this.server) await new Promise<void>((r) => this.server!.close(() => r()));
    this.server = null;
  }
}

// --------------------------------------------------------------------------
// Telegram — Bot API over plain HTTP (no SDK). BYO bot token to run live.
// --------------------------------------------------------------------------

type FetchLike = typeof fetch;

export function parseTelegramUpdate(update: unknown): InboundMessage | null {
  const u = update as { message?: { from?: { id?: number }; text?: string } };
  if (!u.message?.text) return null;
  return { channel: 'telegram', from: String(u.message.from?.id ?? 'unknown'), text: u.message.text };
}

export class TelegramClient {
  private token: string;
  private fetchImpl: FetchLike;
  constructor(token: string, fetchImpl: FetchLike = fetch) {
    this.token = token;
    this.fetchImpl = fetchImpl;
  }

  private url(method: string): string {
    return `https://api.telegram.org/bot${this.token}/${method}`;
  }

  async send(chatId: string, text: string): Promise<void> {
    await this.fetchImpl(this.url('sendMessage'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
  }

  async getUpdates(offset = 0): Promise<unknown[]> {
    const res = await this.fetchImpl(this.url('getUpdates') + `?offset=${offset}&timeout=25`);
    const body = (await res.json()) as { result?: unknown[] };
    return body.result ?? [];
  }
}

export class TelegramChannel implements Channel {
  readonly name = 'telegram';
  private running = false;
  private client: TelegramClient;
  constructor(client: TelegramClient) {
    this.client = client;
  }

  async start(handler: Handler): Promise<void> {
    this.running = true;
    let offset = 0;
    void (async () => {
      while (this.running) {
        const updates = await this.client.getUpdates(offset);
        for (const u of updates) {
          const id = (u as { update_id?: number }).update_id ?? 0;
          offset = Math.max(offset, id + 1);
          const msg = parseTelegramUpdate(u);
          if (!msg) continue;
          const reply = await handler(msg);
          if (reply) await this.client.send(msg.from, reply);
        }
      }
    })();
  }

  async stop(): Promise<void> {
    this.running = false;
  }
}

// --------------------------------------------------------------------------
// Feishu / Lark — open API over HTTP (no SDK). BYO app id/secret to run live.
// --------------------------------------------------------------------------

export function parseFeishuEvent(event: unknown): InboundMessage | null {
  const e = event as {
    event?: { sender?: { sender_id?: { open_id?: string } }; message?: { content?: string } };
  };
  const content = e.event?.message?.content;
  if (!content) return null;
  let text = content;
  try {
    text = (JSON.parse(content) as { text?: string }).text ?? content;
  } catch {
    /* content was not JSON; use as-is */
  }
  return { channel: 'feishu', from: e.event?.sender?.sender_id?.open_id ?? 'unknown', text };
}

export class FeishuClient {
  private token: string | null = null;
  private appId: string;
  private appSecret: string;
  private fetchImpl: FetchLike;
  constructor(appId: string, appSecret: string, fetchImpl: FetchLike = fetch) {
    this.appId = appId;
    this.appSecret = appSecret;
    this.fetchImpl = fetchImpl;
  }

  async tenantToken(): Promise<string> {
    const res = await this.fetchImpl(
      'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ app_id: this.appId, app_secret: this.appSecret }),
      },
    );
    const body = (await res.json()) as { tenant_access_token?: string };
    this.token = body.tenant_access_token ?? null;
    if (!this.token) throw new Error('feishu: no tenant_access_token');
    return this.token;
  }

  async send(openId: string, text: string): Promise<void> {
    const token = this.token ?? (await this.tenantToken());
    await this.fetchImpl('https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=open_id', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ receive_id: openId, msg_type: 'text', content: JSON.stringify({ text }) }),
    });
  }
}
