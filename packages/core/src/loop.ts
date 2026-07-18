/**
 * The autonomous task loop.
 *
 * A long-running agent task is not one prompt — it is: attempt → review →
 * (if it failed) fold the failure back into the next attempt → repeat, until
 * the reviewer is satisfied or a budget runs out. The one non-obvious part is
 * **failure re-injection**: a failed review's feedback is appended to the
 * context the next `step` sees, so the loop actually learns from its own
 * mistakes instead of blindly retrying.
 *
 * Everything is injected (step, review), so the loop itself is deterministic
 * and unit-testable with no model in sight.
 */

export interface LoopContext<T> {
  task: T;
  /** 1-based iteration number. */
  iteration: number;
  /** Feedback from every prior failed review, oldest first. */
  feedback: readonly string[];
}

export interface Attempt {
  output: unknown;
}

export interface Review {
  ok: boolean;
  /** Why it failed — re-injected into the next iteration's context. */
  feedback?: string;
}

export interface LoopOptions<T> {
  task: T;
  step: (ctx: LoopContext<T>) => Promise<Attempt> | Attempt;
  review: (attempt: Attempt, ctx: LoopContext<T>) => Promise<Review> | Review;
  /** Hard budget on iterations. Default 8. */
  maxIterations?: number;
  /** Optional observer, fired after every review. */
  onIteration?: (record: LoopRecord) => void;
}

export interface LoopRecord {
  iteration: number;
  attempt: Attempt;
  review: Review;
}

export interface LoopResult {
  ok: boolean;
  iterations: number;
  final: Attempt | null;
  history: LoopRecord[];
}

export async function runLoop<T>(opts: LoopOptions<T>): Promise<LoopResult> {
  const max = opts.maxIterations ?? 8;
  if (max < 1) throw new Error('maxIterations must be >= 1');

  const feedback: string[] = [];
  const history: LoopRecord[] = [];
  let final: Attempt | null = null;

  for (let iteration = 1; iteration <= max; iteration++) {
    const ctx: LoopContext<T> = {
      task: opts.task,
      iteration,
      feedback: [...feedback],
    };
    const attempt = await opts.step(ctx);
    final = attempt;
    const review = await opts.review(attempt, ctx);

    const record: LoopRecord = { iteration, attempt, review };
    history.push(record);
    opts.onIteration?.(record);

    if (review.ok) {
      return { ok: true, iterations: iteration, final: attempt, history };
    }
    // failure re-injection: next step sees this feedback
    if (review.feedback) feedback.push(review.feedback);
  }

  return { ok: false, iterations: max, final, history };
}
