import type { Role } from './store.ts';

export type Action =
  | 'manifest:read'
  | 'manifest:write'
  | 'manifest:promote'
  | 'workspace:create'
  | 'loop:run'
  | 'user:manage';

// Role → allowed actions. Higher roles are supersets of lower ones.
const MATRIX: Record<Role, Action[]> = {
  viewer: ['manifest:read'],
  member: ['manifest:read', 'manifest:write', 'manifest:promote', 'workspace:create', 'loop:run'],
  admin: [
    'manifest:read',
    'manifest:write',
    'manifest:promote',
    'workspace:create',
    'loop:run',
    'user:manage',
  ],
};

/** Whether a role is permitted to perform an action. */
export function can(role: Role, action: Action): boolean {
  return MATRIX[role]?.includes(action) ?? false;
}
