// Multi-user build queue with live waitlist positions, preview semaphore,
// and sliding-window per-IP rate limiting for Hosted Mode (--hosted / CF_DIARY_HOSTED=1).

export interface QueueUpdate {
  position: number;       // 0 = active (running now), 1..N = waiting in queue
  queueLength: number;    // total waiting jobs behind active workers
  activeWorkers: number;
  maxWorkers: number;
  estimatedWaitSec: number;
}

export interface BuildQueueJob {
  id: string;
  clientKey: string;
  mode: "all" | "full" | "sampler" | "templates" | "templates-all";
  onQueueUpdate: (upd: QueueUpdate) => void;
  execute: () => Promise<void>;
  onCancelQueued: () => void;
  onAbortActive: () => void;
}

export class BoundedBuildQueue {
  readonly maxConcurrency: number;
  readonly maxQueueLength: number;
  readonly maxActivePerClient: number;

  private active = new Map<string, BuildQueueJob>();
  private waiting: BuildQueueJob[] = [];
  private avgDurationMs: Record<string, number> = {
    all: 16000,
    full: 9000,
    sampler: 2500,
    templates: 3500,
    "templates-all": 6500,
  };

  constructor(opts: { maxConcurrency: number; maxQueueLength: number; maxActivePerClient?: number }) {
    this.maxConcurrency = Math.max(1, opts.maxConcurrency);
    this.maxQueueLength = Math.max(1, opts.maxQueueLength);
    this.maxActivePerClient = Math.max(1, opts.maxActivePerClient ?? 1);
  }

  private countForClient(clientKey: string): number {
    let n = 0;
    for (const j of this.active.values()) {
      if (j.clientKey === clientKey) n++;
    }
    for (const j of this.waiting) {
      if (j.clientKey === clientKey) n++;
    }
    return n;
  }

  private estimateWaitSec(waitingIndex: number): number {
    // waitingIndex: 0 = next up (position 1)
    let aheadMs = 0;
    // Assume active workers are roughly halfway done on average
    for (const j of this.active.values()) {
      aheadMs += (this.avgDurationMs[j.mode] ?? 5000) * 0.5;
    }
    for (let i = 0; i < waitingIndex; i++) {
      aheadMs += this.avgDurationMs[this.waiting[i]!.mode] ?? 5000;
    }
    return Math.max(1, Math.round(aheadMs / this.maxConcurrency / 1000));
  }

  private broadcastWaiting() {
    const qLen = this.waiting.length;
    for (let i = 0; i < qLen; i++) {
      const job = this.waiting[i]!;
      try {
        job.onQueueUpdate({
          position: i + 1,
          queueLength: qLen,
          activeWorkers: this.active.size,
          maxWorkers: this.maxConcurrency,
          estimatedWaitSec: this.estimateWaitSec(i),
        });
      } catch {
        // ignore listener errors
      }
    }
  }

  private startJob(job: BuildQueueJob) {
    this.active.set(job.id, job);
    const startedAt = Date.now();
    try {
      job.onQueueUpdate({
        position: 0,
        queueLength: this.waiting.length,
        activeWorkers: this.active.size,
        maxWorkers: this.maxConcurrency,
        estimatedWaitSec: 0,
      });
    } catch {
      // ignore
    }

    job
      .execute()
      .catch(() => undefined)
      .finally(() => {
        const elapsed = Date.now() - startedAt;
        if (elapsed >= 200 && elapsed <= 180_000) {
          const prev = this.avgDurationMs[job.mode] ?? elapsed;
          this.avgDurationMs[job.mode] = Math.round(prev * 0.7 + elapsed * 0.3);
        }
        this.active.delete(job.id);
        this.drain();
      });
  }

  private drain() {
    while (this.active.size < this.maxConcurrency && this.waiting.length > 0) {
      const next = this.waiting.shift()!;
      this.startJob(next);
    }
    this.broadcastWaiting();
  }

  enqueue(job: BuildQueueJob):
    | { ok: true; status: QueueUpdate }
    | { ok: false; reason: "queue_full" | "client_busy"; error: string; statusCode: number } {
    if (this.countForClient(job.clientKey) >= this.maxActivePerClient) {
      return {
        ok: false,
        reason: "client_busy",
        error: "You already have a build running or waiting in the queue. Wait for it to finish or cancel it first.",
        statusCode: 429,
      };
    }

    if (this.active.size < this.maxConcurrency && this.waiting.length === 0) {
      this.startJob(job);
      return {
        ok: true,
        status: {
          position: 0,
          queueLength: 0,
          activeWorkers: this.active.size,
          maxWorkers: this.maxConcurrency,
          estimatedWaitSec: 0,
        },
      };
    }

    if (this.waiting.length >= this.maxQueueLength) {
      return {
        ok: false,
        reason: "queue_full",
        error: `Build waitlist is currently full (${this.maxQueueLength} waiting). Please try again shortly.`,
        statusCode: 503,
      };
    }

    this.waiting.push(job);
    const idx = this.waiting.length - 1;
    const status: QueueUpdate = {
      position: idx + 1,
      queueLength: this.waiting.length,
      activeWorkers: this.active.size,
      maxWorkers: this.maxConcurrency,
      estimatedWaitSec: this.estimateWaitSec(idx),
    };
    this.broadcastWaiting();
    return { ok: true, status };
  }

  cancel(id: string): boolean {
    const waitIdx = this.waiting.findIndex((j) => j.id === id);
    if (waitIdx >= 0) {
      const [removed] = this.waiting.splice(waitIdx, 1);
      try {
        removed?.onCancelQueued();
      } catch {
        // ignore
      }
      this.broadcastWaiting();
      return true;
    }
    const activeJob = this.active.get(id);
    if (activeJob) {
      try {
        activeJob.onAbortActive();
      } catch {
        // ignore
      }
      return true;
    }
    return false;
  }

  getStats() {
    return {
      activeWorkers: this.active.size,
      maxWorkers: this.maxConcurrency,
      queueLength: this.waiting.length,
      maxQueueLength: this.maxQueueLength,
      avgDurationMs: { ...this.avgDurationMs },
    };
  }
}

// Lightweight FIFO concurrency semaphore (used to bound parallel preview Typst compiles).
export class ConcurrencySemaphore {
  private active = 0;
  private waiters: Array<() => void> = [];

  constructor(readonly max: number) {
    this.max = Math.max(1, max);
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.waiters.shift();
      if (next) next();
    }
  }

  getStats() {
    return { active: this.active, max: this.max, waiting: this.waiters.length };
  }
}

// Sliding-window per-client rate limiter with bounded memory cleanup.
export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();
  private lastPrune = Date.now();

  constructor(
    readonly maxRequests: number,
    readonly windowMs: number,
  ) {}

  check(key: string, now = Date.now()): { allowed: true; remaining: number } | { allowed: false; retryAfterSec: number } {
    const cutoff = now - this.windowMs;
    let timestamps = this.hits.get(key);
    if (timestamps) {
      timestamps = timestamps.filter((t) => t > cutoff);
    } else {
      timestamps = [];
    }

    if (timestamps.length >= this.maxRequests) {
      this.hits.set(key, timestamps);
      const oldest = timestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      return { allowed: false, retryAfterSec };
    }

    timestamps.push(now);
    this.hits.set(key, timestamps);

    // Opportunistic prune every 60s so map stays small under high IP churn
    if (now - this.lastPrune > 60_000) {
      this.lastPrune = now;
      for (const [k, arr] of this.hits) {
        const kept = arr.filter((t) => t > cutoff);
        if (kept.length === 0) this.hits.delete(k);
        else this.hits.set(k, kept);
      }
    }

    return { allowed: true, remaining: Math.max(0, this.maxRequests - timestamps.length) };
  }
}

export function extractClientIp(req: Request, trustProxy: boolean, fallback = "local"): string {
  if (trustProxy) {
    const cf = req.headers.get("cf-connecting-ip")?.trim();
    if (cf) return cf;
    const xff = req.headers.get("x-forwarded-for");
    if (xff) {
      const first = xff.split(",")[0]?.trim();
      if (first) return first;
    }
    const real = req.headers.get("x-real-ip")?.trim();
    if (real) return real;
  }
  return fallback;
}
