import type { HarnessManifest } from './types.ts';
import type { ManifestStore } from './manifest.ts';

export interface EvalCase<I = unknown> {
  name: string;
  input: I;
  expected?: unknown;
}

export interface CaseResult {
  name: string;
  pass: boolean;
  detail?: string;
}

export interface EvalReport {
  passed: number;
  total: number;
  passRate: number;
  results: CaseResult[];
}

/** Runs one case against a manifest and returns the produced output. */
export type Runner<I = unknown> = (
  manifest: HarnessManifest,
  input: I,
) => Promise<unknown> | unknown;

/** Judges an output. Return a boolean, or an object with a failure detail. */
export type Scorer<I = unknown> = (
  caseDef: EvalCase<I>,
  output: unknown,
) => boolean | { pass: boolean; detail?: string };

/**
 * Evaluate a manifest against a suite of cases with a pluggable runner and
 * scorer. Nothing here is model-specific: the runner is whatever executes a
 * case (a real agent, a stub, a golden replay), the scorer is deterministic.
 * This is the gate a new harness version must clear before it can be promoted.
 */
export async function evaluate<I>(
  manifest: HarnessManifest,
  cases: EvalCase<I>[],
  runner: Runner<I>,
  scorer: Scorer<I>,
): Promise<EvalReport> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    let pass = false;
    let detail: string | undefined;
    try {
      const output = await runner(manifest, c.input);
      const verdict = scorer(c, output);
      if (typeof verdict === 'boolean') pass = verdict;
      else {
        pass = verdict.pass;
        detail = verdict.detail;
      }
    } catch (err) {
      pass = false;
      detail = err instanceof Error ? err.message : String(err);
    }
    results.push({ name: c.name, pass, detail });
  }
  const passed = results.filter((r) => r.pass).length;
  const total = results.length;
  return { passed, total, passRate: total === 0 ? 1 : passed / total, results };
}

/**
 * Evaluate a stored snapshot and promote it only if it clears `threshold`
 * (a pass-rate in [0,1]). Returns whether it was promoted plus the report.
 * This wires the eval gate directly into version management: no manifest goes
 * live unless it measurably passes.
 */
export async function promoteIfPasses<I>(
  store: ManifestStore,
  version: number,
  cases: EvalCase<I>[],
  runner: Runner<I>,
  scorer: Scorer<I>,
  threshold: number,
): Promise<{ promoted: boolean; report: EvalReport }> {
  const snap = store.get(version);
  if (!snap) throw new Error(`cannot evaluate unknown version ${version}`);
  const report = await evaluate(snap.manifest, cases, runner, scorer);
  const promoted = report.passRate >= threshold;
  if (promoted) store.promote(version);
  return { promoted, report };
}
