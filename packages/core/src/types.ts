// Core domain types for the Rein harness runtime.
// Kept dependency-free and plain (no enums / namespaces) so the package
// runs under Node's native TypeScript type-stripping with zero tooling.

/** A named sub-agent the harness can delegate to. */
export interface SubagentDef {
  name: string;
  systemPrompt: string;
  tools?: string[];
}

/** A tool the model may call. `schema` is an opaque JSON-schema-ish blob. */
export interface ToolDef {
  name: string;
  description: string;
  schema?: unknown;
}

/** A packaged skill (instructions the harness can load on demand). */
export interface SkillDef {
  name: string;
  description: string;
}

/**
 * A harness manifest is the *whole* configuration of an agent runtime:
 * its system prompt, sub-agents, tools and skills. It is the unit that
 * Rein versions, diffs, evaluates, promotes and rolls back.
 */
export interface HarnessManifest {
  id: string;
  systemPrompt: string;
  subagents: SubagentDef[];
  tools: ToolDef[];
  skills: SkillDef[];
  meta?: Record<string, unknown>;
}

/** An immutable, content-addressed version of a manifest. */
export interface Snapshot {
  version: number;
  hash: string;
  createdAt: string;
  manifest: HarnessManifest;
  note?: string;
}
