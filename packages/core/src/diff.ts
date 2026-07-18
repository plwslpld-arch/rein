import type { HarnessManifest } from './types.ts';

export interface Change {
  path: string;
  kind: 'added' | 'removed' | 'changed';
  before?: unknown;
  after?: unknown;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function walk(a: unknown, b: unknown, path: string, out: Change[]): void {
  if (a === b) return;

  if (isObject(a) && isObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of [...keys].sort()) {
      const child = path ? `${path}.${k}` : k;
      if (!(k in a)) out.push({ path: child, kind: 'added', after: b[k] });
      else if (!(k in b)) out.push({ path: child, kind: 'removed', before: a[k] });
      else walk(a[k], b[k], child, out);
    }
    return;
  }

  if (Array.isArray(a) && Array.isArray(b)) {
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const child = `${path}[${i}]`;
      if (i >= a.length) out.push({ path: child, kind: 'added', after: b[i] });
      else if (i >= b.length) out.push({ path: child, kind: 'removed', before: a[i] });
      else walk(a[i], b[i], child, out);
    }
    return;
  }

  out.push({ path, kind: 'changed', before: a, after: b });
}

/**
 * Deterministic structural diff between two manifests. Returns the concrete
 * list of what changed (added / removed / changed) with the before/after
 * values — this is what you show a human (or gate a promote on) before a new
 * harness version goes live.
 */
export function diffManifests(a: HarnessManifest, b: HarnessManifest): Change[] {
  const out: Change[] = [];
  walk(a, b, '', out);
  return out;
}

/** One-line human summary of a diff, e.g. "+2 ~1 -0". */
export function summarizeDiff(changes: Change[]): string {
  const n = { added: 0, removed: 0, changed: 0 };
  for (const c of changes) n[c.kind]++;
  return `+${n.added} ~${n.changed} -${n.removed}`;
}
