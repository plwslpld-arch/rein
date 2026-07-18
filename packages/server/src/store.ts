import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { ManifestStore } from '@lapland/rein-core';

export type Role = 'admin' | 'member' | 'viewer';

export interface User {
  id: number;
  name: string;
  token: string;
  role: Role;
}

export interface Workspace {
  id: number;
  owner: number;
  name: string;
}

/**
 * SQLite persistence for the multi-user server: users (with an API token and a
 * role), workspaces, and one serialized {@link ManifestStore} per workspace.
 * Zero external deps — `node:sqlite` only.
 */
export class Store {
  private db: DatabaseSync;

  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        token TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL DEFAULT 'member'
      );
      CREATE TABLE IF NOT EXISTS workspaces (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner INTEGER NOT NULL,
        name TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS manifests (
        workspace_id INTEGER PRIMARY KEY,
        data TEXT NOT NULL
      );
    `);
  }

  createUser(name: string, role: Role = 'member', token = randomUUID()): User {
    const res = this.db
      .prepare('INSERT INTO users (name, token, role) VALUES (?, ?, ?)')
      .run(name, token, role);
    return { id: Number(res.lastInsertRowid), name, token, role };
  }

  userByToken(token: string): User | null {
    const r = this.db.prepare('SELECT id, name, token, role FROM users WHERE token = ?').get(token) as
      | User
      | undefined;
    return r ?? null;
  }

  createWorkspace(owner: number, name: string): Workspace {
    const res = this.db.prepare('INSERT INTO workspaces (owner, name) VALUES (?, ?)').run(owner, name);
    return { id: Number(res.lastInsertRowid), owner, name };
  }

  workspace(id: number): Workspace | null {
    const r = this.db.prepare('SELECT id, owner, name FROM workspaces WHERE id = ?').get(id) as
      | Workspace
      | undefined;
    return r ?? null;
  }

  listWorkspaces(owner: number): Workspace[] {
    return this.db
      .prepare('SELECT id, owner, name FROM workspaces WHERE owner = ? ORDER BY id')
      .all(owner) as unknown as Workspace[];
  }

  saveManifests(workspaceId: number, store: ManifestStore): void {
    const data = JSON.stringify(store.toJSON());
    this.db
      .prepare(
        `INSERT INTO manifests (workspace_id, data) VALUES (?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET data = excluded.data`,
      )
      .run(workspaceId, data);
  }

  loadManifests(workspaceId: number): ManifestStore {
    const r = this.db.prepare('SELECT data FROM manifests WHERE workspace_id = ?').get(workspaceId) as
      | { data: string }
      | undefined;
    return r ? ManifestStore.fromJSON(JSON.parse(r.data)) : new ManifestStore();
  }

  close(): void {
    this.db.close();
  }
}
