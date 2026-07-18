import { createHash } from 'node:crypto';
import type { HarnessManifest, Snapshot } from './types.ts';

/**
 * Deterministic JSON: object keys are sorted recursively so that two
 * structurally-equal manifests always serialize to the same string, and
 * therefore hash to the same value. This is what makes a snapshot
 * "content-addressed".
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}';
}

/** Short content hash of a manifest (first 16 hex chars of sha256). */
export function hashManifest(manifest: HarnessManifest): string {
  return createHash('sha256').update(stableStringify(manifest)).digest('hex').slice(0, 16);
}

export interface SnapshotOptions {
  note?: string;
  /** Injectable clock, so snapshots are deterministic in tests. */
  now?: () => Date;
}

interface StoreState {
  snapshots: Snapshot[];
  activeVersion: number | null;
}

/**
 * Append-only history of manifest versions with an "active" pointer.
 *
 * - `snapshot()` freezes the current manifest as a new immutable version.
 * - `promote()` moves the active pointer forward to a version.
 * - `rollback()` moves it back to an earlier version (without deleting history).
 *
 * History is never mutated — rollback is just a pointer move, so you can
 * always roll *forward* again. This is the deterministic backbone the loop
 * runtime and the eval gate build on.
 */
export class ManifestStore {
  private snapshots: Snapshot[] = [];
  private activeVersion: number | null = null;

  /** Freeze `manifest` as the next version. Does not auto-promote. */
  snapshot(manifest: HarnessManifest, opts: SnapshotOptions = {}): Snapshot {
    const now = opts.now ?? (() => new Date());
    const version = this.snapshots.length + 1;
    const snap: Snapshot = {
      version,
      hash: hashManifest(manifest),
      createdAt: now().toISOString(),
      manifest: structuredClone(manifest),
      note: opts.note,
    };
    this.snapshots.push(snap);
    return snap;
  }

  /** Make `version` the active manifest. Throws if it does not exist. */
  promote(version: number): Snapshot {
    const snap = this.get(version);
    if (!snap) throw new Error(`cannot promote unknown version ${version}`);
    this.activeVersion = version;
    return snap;
  }

  /** Move the active pointer back to `toVersion`. History is preserved. */
  rollback(toVersion: number): Snapshot {
    const snap = this.get(toVersion);
    if (!snap) throw new Error(`cannot roll back to unknown version ${toVersion}`);
    this.activeVersion = toVersion;
    return snap;
  }

  active(): Snapshot | null {
    return this.activeVersion == null ? null : (this.get(this.activeVersion) ?? null);
  }

  get(version: number): Snapshot | undefined {
    return this.snapshots.find((s) => s.version === version);
  }

  latest(): Snapshot | null {
    return this.snapshots.length ? this.snapshots[this.snapshots.length - 1] : null;
  }

  history(): readonly Snapshot[] {
    return this.snapshots;
  }

  toJSON(): StoreState {
    return { snapshots: this.snapshots, activeVersion: this.activeVersion };
  }

  static fromJSON(state: StoreState): ManifestStore {
    const store = new ManifestStore();
    store.snapshots = state.snapshots ?? [];
    store.activeVersion = state.activeVersion ?? null;
    return store;
  }
}
