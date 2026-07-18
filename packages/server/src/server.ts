import { createServer as httpCreate } from 'node:http';
import type { IncomingMessage, ServerResponse, Server } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { diffManifests, summarizeDiff, runLoop } from '@lapland/rein-core';
import type { HarnessManifest } from '@lapland/rein-core';
import { Store } from './store.ts';
import { can } from './rbac.ts';
import type { Action } from './rbac.ts';

export interface ServerOptions {
  store?: Store;
  /** Directory of static web assets. Defaults to the bundled panel. */
  webRoot?: string;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
};

function json(res: ServerResponse, code: number, body: unknown): void {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((done) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try {
        done(data ? JSON.parse(data) : {});
      } catch {
        done({});
      }
    });
  });
}

function serveStatic(res: ServerResponse, root: string, urlPath: string): void {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = resolve(root, rel);
  // path-traversal guard: the resolved file must stay under root
  if (!file.startsWith(resolve(root)) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
}

function defaultWebRoot(): string {
  return resolve(fileURLToPath(new URL('.', import.meta.url)), '../../web/public');
}

/**
 * A multi-user HTTP server over the Rein core: token auth, RBAC, one
 * persisted manifest store per workspace, and it serves the web panel. Returns
 * the http.Server (unstarted) plus the backing store — the caller listens.
 */
export function createServer(opts: ServerOptions = {}): { server: Server; store: Store } {
  const store = opts.store ?? new Store();
  const webRoot = opts.webRoot ?? defaultWebRoot();

  const server = httpCreate((req: IncomingMessage, res: ServerResponse) => {
    void handle(req, res).catch((err) =>
      json(res, 500, { error: err instanceof Error ? err.message : String(err) }),
    );
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;

    if (path === '/api/health') return json(res, 200, { ok: true, name: 'rein' });
    if (!path.startsWith('/api/')) return serveStatic(res, webRoot, path);

    // everything under /api (except health) requires a valid token
    const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    const user = store.userByToken(token);
    if (!user) return json(res, 401, { error: 'unauthorized' });

    const need = (a: Action): boolean => {
      if (can(user.role, a)) return true;
      json(res, 403, { error: 'forbidden', action: a });
      return false;
    };
    const wsId = Number(url.searchParams.get('workspace') ?? '0');

    if (path === '/api/manifests' && req.method === 'GET') {
      if (!need('manifest:read')) return;
      const ms = store.loadManifests(wsId);
      return json(res, 200, { active: ms.active(), history: ms.history() });
    }
    if (path === '/api/manifests' && req.method === 'POST') {
      if (!need('manifest:write')) return;
      const manifest = (await readBody(req)) as HarnessManifest;
      const ms = store.loadManifests(wsId);
      const snapshot = ms.snapshot(manifest);
      store.saveManifests(wsId, ms);
      return json(res, 200, { snapshot });
    }
    if (path === '/api/manifests/promote' && req.method === 'POST') {
      if (!need('manifest:promote')) return;
      const ms = store.loadManifests(wsId);
      const active = ms.promote(Number(url.searchParams.get('version')));
      store.saveManifests(wsId, ms);
      return json(res, 200, { active });
    }
    if (path === '/api/manifests/diff' && req.method === 'GET') {
      if (!need('manifest:read')) return;
      const ms = store.loadManifests(wsId);
      const a = ms.get(Number(url.searchParams.get('a')));
      const b = ms.get(Number(url.searchParams.get('b')));
      if (!a || !b) return json(res, 400, { error: 'unknown version' });
      const changes = diffManifests(a.manifest, b.manifest);
      return json(res, 200, { summary: summarizeDiff(changes), changes });
    }
    if (path === '/api/loop/demo' && req.method === 'POST') {
      if (!need('loop:run')) return;
      const result = await runLoop<string>({
        task: 'guard divide-by-zero',
        step: (ctx) => ({
          output: ctx.feedback.some((f) => f.includes('zero'))
            ? 'function divide(a,b){ if(b===0) throw new Error("no /0"); return a/b }'
            : 'function divide(a,b){ return a/b }',
        }),
        review: (att) =>
          String(att.output).includes('b===0')
            ? { ok: true }
            : { ok: false, feedback: 'must guard divide-by-zero' },
      });
      return json(res, 200, result);
    }
    return json(res, 404, { error: 'not found' });
  }

  return { server, store };
}
