import { OrdinateError } from '../diagnostics/errors.js';

export const Dirty = {
  NONE: 0,
  DATA: 1 << 0,
  LAYOUT: 1 << 1,
  STYLE: 1 << 2,
  RENDER: 1 << 3,
  INTERACTION: 1 << 4,
  ALL: (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4),
} as const;

export type ScheduleFn = (run: () => void) => () => void;

export interface Scheduler {
  readonly revision: number;
  readonly committedRevision: number;
  invalidate(flags: number): number;
  /** Resolves once the revision scheduled at call time has committed; rejects on error or disposal. */
  flush(): Promise<void>;
  dispose(): void;
}

const defaultSchedule: ScheduleFn = (run) => {
  let cancelled = false;
  queueMicrotask(() => {
    if (!cancelled) run();
  });
  return () => {
    cancelled = true;
  };
};

interface Waiter {
  readonly target: number;
  resolve(): void;
  reject(err: unknown): void;
}

/**
 * Dependency-driven microtask scheduler with dirty-flag coalescing and revision barriers.
 * Pure and DOM-free; accepts an optional `schedule` function for custom frame batching or tests.
 */
export function createScheduler(
  onCommit: (dirty: number, revision: number) => void,
  options: { readonly schedule?: ScheduleFn; readonly onError?: (error: Error) => void } = {},
): Scheduler {
  const schedule = options.schedule ?? defaultSchedule;
  let dirty = Dirty.NONE;
  let revision = 0;
  let committedRevision = 0;
  let cancelPending: (() => void) | null = null;
  let disposed = false;
  const waiters: Waiter[] = [];

  const settleUpTo = (rev: number, error?: unknown): void => {
    for (let i = waiters.length - 1; i >= 0; i--) {
      const w = waiters[i]!;
      if (w.target <= rev) {
        waiters.splice(i, 1);
        if (error !== undefined) w.reject(error);
        else w.resolve();
      }
    }
  };

  const commit = (): void => {
    cancelPending = null;
    if (disposed || dirty === Dirty.NONE) return;
    const flags = dirty;
    const rev = revision;
    dirty = Dirty.NONE;
    try {
      onCommit(flags, rev);
      committedRevision = rev;
      settleUpTo(rev);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      committedRevision = rev;
      options.onError?.(error);
      settleUpTo(rev, error);
    }
  };

  return {
    get revision() {
      return revision;
    },
    get committedRevision() {
      return committedRevision;
    },
    invalidate(flags: number): number {
      if (disposed) throw new OrdinateError('disposed', 'The chart has been disposed');
      dirty |= flags;
      revision++;
      if (!cancelPending) {
        cancelPending = schedule(commit);
      }
      return revision;
    },
    flush(): Promise<void> {
      if (disposed) {
        return Promise.reject(new OrdinateError('disposed', 'The chart has been disposed'));
      }
      if (dirty === Dirty.NONE && committedRevision >= revision) {
        return Promise.resolve();
      }
      const target = revision;
      return new Promise<void>((resolve, reject) => {
        waiters.push({ target, resolve, reject });
      });
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      cancelPending?.();
      cancelPending = null;
      dirty = Dirty.NONE;
      const err = new OrdinateError('disposed', 'The chart has been disposed');
      while (waiters.length > 0) waiters.pop()!.reject(err);
    },
  };
}
