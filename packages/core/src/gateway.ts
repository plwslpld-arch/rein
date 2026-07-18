/**
 * A tiny provider gateway: pick one of several upstreams by strategy, fail
 * over when one is unhealthy, and let unhealthy upstreams recover after a
 * cooldown. Selection is fully deterministic (no randomness) so behaviour is
 * reproducible and testable. The actual network call is injected — this class
 * only owns *which* upstream to use and *health* bookkeeping.
 */

export interface Provider {
  name: string;
  /** Relative weight for the 'weighted' strategy. Default 1. */
  weight?: number;
}

export type Strategy = 'round-robin' | 'weighted' | 'failover';

interface State {
  name: string;
  weight: number;
  healthy: boolean;
  /** Smooth-weighted-round-robin running counter. */
  currentWeight: number;
  failedAt: number | null;
}

export interface GatewayOptions {
  strategy?: Strategy;
  /** How long an upstream stays unhealthy before it is retried. Default 30s. */
  cooldownMs?: number;
  /** Injectable clock for deterministic tests. */
  now?: () => number;
}

export class Gateway {
  private states: State[];
  private strategy: Strategy;
  private cooldownMs: number;
  private now: () => number;
  private rrIndex = 0;

  constructor(providers: Provider[], opts: GatewayOptions = {}) {
    if (providers.length === 0) throw new Error('gateway needs at least one provider');
    this.states = providers.map((p) => ({
      name: p.name,
      weight: p.weight ?? 1,
      healthy: true,
      currentWeight: 0,
      failedAt: null,
    }));
    this.strategy = opts.strategy ?? 'round-robin';
    this.cooldownMs = opts.cooldownMs ?? 30_000;
    this.now = opts.now ?? Date.now;
  }

  private refreshHealth(): void {
    for (const s of this.states) {
      if (!s.healthy && s.failedAt != null && this.now() - s.failedAt >= this.cooldownMs) {
        s.healthy = true;
        s.failedAt = null;
      }
    }
  }

  private healthy(): State[] {
    return this.states.filter((s) => s.healthy);
  }

  markUnhealthy(name: string): void {
    const s = this.states.find((x) => x.name === name);
    if (s) {
      s.healthy = false;
      s.failedAt = this.now();
    }
  }

  markHealthy(name: string): void {
    const s = this.states.find((x) => x.name === name);
    if (s) {
      s.healthy = true;
      s.failedAt = null;
    }
  }

  /** Pick the next provider per the active strategy, or null if all are down. */
  pick(): string | null {
    this.refreshHealth();
    const up = this.healthy();
    if (up.length === 0) return null;

    if (this.strategy === 'failover') {
      // Always the first healthy provider in declared order.
      return up[0].name;
    }

    if (this.strategy === 'weighted') {
      // Smooth weighted round robin (nginx algorithm): deterministic and fair.
      let total = 0;
      let best: State | null = null;
      for (const s of up) {
        s.currentWeight += s.weight;
        total += s.weight;
        if (best === null || s.currentWeight > best.currentWeight) best = s;
      }
      if (best) best.currentWeight -= total;
      return best ? best.name : null;
    }

    // round-robin over the healthy set
    const chosen = up[this.rrIndex % up.length];
    this.rrIndex++;
    return chosen.name;
  }

  /**
   * Run `fn` against a picked provider; on throw, mark it unhealthy and fail
   * over to the next one, up to `maxAttempts` distinct providers. Rethrows the
   * last error if every attempt fails.
   */
  async call<T>(fn: (provider: string) => Promise<T>, maxAttempts = this.states.length): Promise<T> {
    let lastErr: unknown;
    const tried = new Set<string>();
    for (let i = 0; i < maxAttempts; i++) {
      const provider = this.pick();
      if (provider == null || tried.has(provider)) break;
      tried.add(provider);
      try {
        const result = await fn(provider);
        return result;
      } catch (err) {
        lastErr = err;
        this.markUnhealthy(provider);
      }
    }
    throw lastErr ?? new Error('no healthy provider available');
  }

  snapshot(): { name: string; healthy: boolean; weight: number }[] {
    this.refreshHealth();
    return this.states.map((s) => ({ name: s.name, healthy: s.healthy, weight: s.weight }));
  }
}
