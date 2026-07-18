#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  ManifestStore,
  diffManifests,
  summarizeDiff,
  runLoop,
  Gateway,
  type HarnessManifest,
} from '@lapland/rein-core';
import { MemoryStore } from '@lapland/rein-memory';
import { LocalSandbox } from '@lapland/rein-sandbox';
import { Store, createServer } from '@lapland/rein-server';

const STORE_PATH = '.rein/store.json';

function loadStore(): ManifestStore {
  if (!existsSync(STORE_PATH)) return new ManifestStore();
  return ManifestStore.fromJSON(JSON.parse(readFileSync(STORE_PATH, 'utf8')));
}

function saveStore(store: ManifestStore): void {
  mkdirSync('.rein', { recursive: true });
  writeFileSync(STORE_PATH, JSON.stringify(store.toJSON(), null, 2));
}

function print(line = ''): void {
  process.stdout.write(line + '\n');
}

function manifestCmd(sub: string, rest: string[]): void {
  const store = loadStore();
  switch (sub) {
    case 'snapshot': {
      const { values, positionals } = parseArgs({
        args: rest,
        options: { note: { type: 'string' } },
        allowPositionals: true,
      });
      const file = positionals[0];
      if (!file) throw new Error('usage: rein manifest snapshot <manifest.json> [--note "..."]');
      const manifest = JSON.parse(readFileSync(file, 'utf8')) as HarnessManifest;
      const snap = store.snapshot(manifest, { note: values.note });
      saveStore(store);
      print(`snapshot v${snap.version}  ${snap.hash}  ${snap.note ?? ''}`);
      break;
    }
    case 'list': {
      for (const s of store.history()) {
        const active = store.active()?.version === s.version ? ' *' : '  ';
        print(`${active} v${s.version}  ${s.hash}  ${s.createdAt}  ${s.note ?? ''}`);
      }
      break;
    }
    case 'diff': {
      const a = store.get(Number(rest[0]));
      const b = store.get(Number(rest[1]));
      if (!a || !b) throw new Error('usage: rein manifest diff <v1> <v2>');
      const changes = diffManifests(a.manifest, b.manifest);
      print(`v${a.version} -> v${b.version}  ${summarizeDiff(changes)}`);
      for (const c of changes) print(`  ${c.kind.padEnd(7)} ${c.path}`);
      break;
    }
    case 'promote': {
      const snap = store.promote(Number(rest[0]));
      saveStore(store);
      print(`promoted v${snap.version} (${snap.hash})`);
      break;
    }
    case 'rollback': {
      const snap = store.rollback(Number(rest[0]));
      saveStore(store);
      print(`rolled back to v${snap.version} (${snap.hash})`);
      break;
    }
    default:
      throw new Error(`unknown manifest subcommand: ${sub}`);
  }
}

// A canned demo showing the failure-re-injection loop with no model involved:
// the "model" refuses to add error handling until the reviewer nags it twice.
function loopDemo(): void {
  print('running loop demo (deterministic stub agent)...\n');
  runLoop<string>({
    task: 'write a divide() that never crashes',
    step: (ctx) => {
      const hasGuard = ctx.feedback.some((f) => f.includes('zero'));
      const code = hasGuard
        ? 'function divide(a,b){ if(b===0) throw new Error("no /0"); return a/b }'
        : 'function divide(a,b){ return a/b }';
      return { output: code };
    },
    review: (attempt) => {
      const code = String((attempt.output as string) ?? '');
      const ok = code.includes('b===0');
      return ok ? { ok: true } : { ok: false, feedback: 'must guard divide-by-zero' };
    },
    onIteration: (r) =>
      print(`  iter ${r.iteration}: ${r.review.ok ? 'PASS' : 'fail -> ' + r.review.feedback}`),
  }).then((res) => {
    print(`\nresult: ${res.ok ? 'converged' : 'gave up'} after ${res.iterations} iteration(s)`);
    print(`final: ${String((res.final?.output as string) ?? '')}`);
  });
}

function gatewayDemo(): void {
  print('running gateway demo (weighted + failover, deterministic)...\n');
  const gw = new Gateway(
    [
      { name: 'primary', weight: 3 },
      { name: 'secondary', weight: 1 },
    ],
    { strategy: 'weighted' },
  );
  const picks: string[] = [];
  for (let i = 0; i < 8; i++) picks.push(gw.pick() ?? 'none');
  print(`  weighted picks: ${picks.join(', ')}`);
  gw.markUnhealthy('primary');
  print(`  primary marked down -> next pick: ${gw.pick()}`);
  print(`  health: ${JSON.stringify(gw.snapshot())}`);
}

function memoryCmd(sub: string, rest: string[]): void {
  mkdirSync('.rein', { recursive: true });
  const mem = new MemoryStore({ path: '.rein/memory.db' });
  if (sub === 'add') {
    const text = rest.join(' ').trim();
    if (!text) throw new Error('usage: rein memory add <text>');
    print(`remembered #${mem.remember(text).id}`);
  } else if (sub === 'search') {
    const hits = mem.search(rest.join(' '), 5);
    if (!hits.length) print('(nothing stored yet)');
    for (const h of hits) print(`${h.score.toFixed(3)}  ${h.text}`);
  } else {
    throw new Error('usage: rein memory add|search <text>');
  }
  mem.close();
}

async function sandboxCmd(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    options: { lang: { type: 'string' } },
    allowPositionals: true,
  });
  if (positionals[0] !== 'run' || !positionals[1]) {
    throw new Error('usage: rein sandbox run <file> [--lang node|python|shell]');
  }
  const code = readFileSync(positionals[1], 'utf8');
  const lang = (values.lang as 'node' | 'python' | 'shell' | undefined) ?? 'node';
  const res = await new LocalSandbox().run(code, { language: lang });
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
  print(`[exit ${res.exitCode}${res.timedOut ? ', timed out' : ''}]`);
}

function serveCmd(args: string[]): void {
  const { values } = parseArgs({ args, options: { port: { type: 'string' } }, allowPositionals: true });
  mkdirSync('.rein', { recursive: true });
  const store = new Store('.rein/server.db');
  const admin = store.createUser('admin', 'admin');
  store.createWorkspace(admin.id, 'main');
  const { server } = createServer({ store });
  const port = Number(values.port ?? 8787);
  server.listen(port, () => {
    print(`rein panel:  http://127.0.0.1:${port}`);
    print(`api token:   ${admin.token}`);
    print(`workspace:   1`);
  });
}

function help(): void {
  print(`rein — open-source harness runtime

Usage:
  rein manifest snapshot <file.json> [--note "..."]   freeze a manifest version
  rein manifest list                                  show version history (* = active)
  rein manifest diff <v1> <v2>                         structural diff between versions
  rein manifest promote <v>                            make a version active
  rein manifest rollback <v>                           move active pointer back
  rein loop demo                                       show the failure-re-injection loop
  rein gateway demo                                    show weighted routing + failover
  rein memory add <text>                               store a memory (sqlite + vectors)
  rein memory search <query>                           semantic-ish search over memories
  rein sandbox run <file> [--lang ...]                 run code in the local sandbox
  rein serve [--port 8787]                             start the multi-user server + web panel
`);
}

function main(argv: string[]): void {
  const [cmd, sub, ...rest] = argv;
  switch (cmd) {
    case 'manifest':
      manifestCmd(sub ?? '', rest);
      break;
    case 'loop':
      loopDemo();
      break;
    case 'gateway':
      gatewayDemo();
      break;
    case 'memory':
      memoryCmd(sub ?? '', rest);
      break;
    case 'sandbox':
      void sandboxCmd(argv.slice(1));
      break;
    case 'serve':
      serveCmd(argv.slice(1));
      break;
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      help();
      break;
    default:
      print(`unknown command: ${cmd}\n`);
      help();
      process.exitCode = 1;
  }
}

main(process.argv.slice(2));
