import { DatabaseSync } from 'node:sqlite';

/** Turns text into a fixed-length vector. Inject a real one; the default is
 *  a deterministic, offline placeholder good enough for tests and demos. */
export type Embedder = (text: string) => number[];

export interface MemoryRecord {
  id: number;
  text: string;
  meta: Record<string, unknown>;
}

export interface SearchHit extends MemoryRecord {
  score: number;
}

/**
 * A deterministic, dependency-free embedder: hashes characters and bigrams
 * into `dim` buckets and L2-normalizes. It is NOT semantic — it exists so the
 * store works offline and tests are reproducible. Swap in a real embedding
 * model in production via the `embedder` option.
 * // ponytail: bag-of-hashed-ngrams, not semantic. Inject a real embedder when recall quality matters.
 */
export function hashEmbedder(dim = 64): Embedder {
  return (text: string): number[] => {
    const v = new Array<number>(dim).fill(0);
    const s = text.toLowerCase();
    for (let i = 0; i < s.length; i++) {
      v[s.charCodeAt(i) % dim] += 1;
      if (i + 1 < s.length) {
        const bi = (s.charCodeAt(i) * 31 + s.charCodeAt(i + 1)) % dim;
        v[bi] += 1;
      }
    }
    let norm = 0;
    for (const x of v) norm += x * x;
    norm = Math.sqrt(norm) || 1;
    return v.map((x) => x / norm);
  };
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

export interface MemoryStoreOptions {
  /** File path, or ':memory:' (default) for an in-process store. */
  path?: string;
  embedder?: Embedder;
}

interface Row {
  id: number;
  text: string;
  meta: string;
  vec: string;
}

/**
 * SQLite-backed memory with vector search. Vectors are stored as JSON and
 * scored with a linear cosine scan — simple, exact, and fine up to tens of
 * thousands of rows.
 * // ponytail: O(n) scan; swap the search() body for an ANN index (hnsw / sqlite-vec) past ~1e5 rows.
 */
export class MemoryStore {
  private db: DatabaseSync;
  private embed: Embedder;

  constructor(opts: MemoryStoreOptions = {}) {
    this.db = new DatabaseSync(opts.path ?? ':memory:');
    this.embed = opts.embedder ?? hashEmbedder();
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS memory (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        text TEXT NOT NULL,
        meta TEXT NOT NULL DEFAULT '{}',
        vec  TEXT NOT NULL
      )`,
    );
  }

  remember(text: string, meta: Record<string, unknown> = {}): MemoryRecord {
    const vec = this.embed(text);
    const res = this.db
      .prepare('INSERT INTO memory (text, meta, vec) VALUES (?, ?, ?)')
      .run(text, JSON.stringify(meta), JSON.stringify(vec));
    return { id: Number(res.lastInsertRowid), text, meta };
  }

  search(query: string, k = 5): SearchHit[] {
    const q = this.embed(query);
    const rows = this.db.prepare('SELECT id, text, meta, vec FROM memory').all() as unknown as Row[];
    return rows
      .map((r) => ({
        id: r.id,
        text: r.text,
        meta: JSON.parse(r.meta) as Record<string, unknown>,
        score: cosine(q, JSON.parse(r.vec) as number[]),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }

  get(id: number): MemoryRecord | null {
    const r = this.db.prepare('SELECT id, text, meta FROM memory WHERE id = ?').get(id) as
      | { id: number; text: string; meta: string }
      | undefined;
    return r ? { id: r.id, text: r.text, meta: JSON.parse(r.meta) } : null;
  }

  all(): MemoryRecord[] {
    const rows = this.db.prepare('SELECT id, text, meta FROM memory ORDER BY id').all() as unknown as {
      id: number;
      text: string;
      meta: string;
    }[];
    return rows.map((r) => ({ id: r.id, text: r.text, meta: JSON.parse(r.meta) }));
  }

  size(): number {
    const r = this.db.prepare('SELECT COUNT(*) AS n FROM memory').get() as { n: number };
    return r.n;
  }

  close(): void {
    this.db.close();
  }
}

export { cosine };
