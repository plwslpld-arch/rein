import type { LoopContext, Attempt } from '@lapland/rein-core';

/** Anything that turns a prompt into text. Inject a real model or a stub. */
export interface ModelRunner {
  complete(prompt: string): Promise<string>;
}

/** Deterministic in-process model for tests and offline demos. */
export class MockModelRunner implements ModelRunner {
  private fn: (prompt: string) => string;
  constructor(fn: (prompt: string) => string) {
    this.fn = fn;
  }
  async complete(prompt: string): Promise<string> {
    return this.fn(prompt);
  }
}

type FetchLike = typeof fetch;

export interface ClaudeRunnerOptions {
  apiKey?: string;
  model?: string;
  maxTokens?: number;
  system?: string;
  fetchImpl?: FetchLike;
}

/**
 * Talks to Claude via the Anthropic Messages API over plain HTTP — no SDK, so
 * the package stays dependency-free. BYO `ANTHROPIC_API_KEY` to run live; swap
 * `fetchImpl` in tests. (Drop in the Claude Agent SDK here if you want its
 * tool-use loop instead of a single completion.)
 */
export class ClaudeRunner implements ModelRunner {
  private apiKey: string;
  private model: string;
  private maxTokens: number;
  private system: string | undefined;
  private fetchImpl: FetchLike;

  constructor(opts: ClaudeRunnerOptions = {}) {
    this.apiKey = opts.apiKey ?? process.env.ANTHROPIC_API_KEY ?? '';
    this.model = opts.model ?? 'claude-sonnet-5';
    this.maxTokens = opts.maxTokens ?? 1024;
    this.system = opts.system;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async complete(prompt: string): Promise<string> {
    if (!this.apiKey) throw new Error('ClaudeRunner needs ANTHROPIC_API_KEY');
    const res = await this.fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: this.maxTokens,
        ...(this.system ? { system: this.system } : {}),
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    const body = (await res.json()) as { content?: { type?: string; text?: string }[]; error?: { message?: string } };
    if (body.error) throw new Error('anthropic: ' + (body.error.message ?? 'error'));
    return body.content?.find((c) => c.type === 'text')?.text ?? body.content?.[0]?.text ?? '';
  }
}

/** Renders the loop context into a prompt (task + prior failure feedback). */
export function defaultRender<T>(ctx: LoopContext<T>): string {
  const fb = ctx.feedback.length
    ? `\n\nYour previous attempts were rejected:\n- ${ctx.feedback.join('\n- ')}\nAddress every point.`
    : '';
  return `Task: ${String(ctx.task)}${fb}`;
}

/**
 * Turns a {@link ModelRunner} into a loop `step`, so you can drop a real model
 * straight into `runLoop` — each iteration re-prompts with accumulated
 * failure feedback (that's the failure re-injection, made concrete).
 */
export function agentStep<T>(
  runner: ModelRunner,
  render: (ctx: LoopContext<T>) => string = defaultRender,
): (ctx: LoopContext<T>) => Promise<Attempt> {
  return async (ctx: LoopContext<T>): Promise<Attempt> => {
    const output = await runner.complete(render(ctx));
    return { output };
  };
}
