import { describe, expect, it, vi } from 'vitest';
import { OrdinateError } from '../diagnostics/errors.js';
import { createScheduler, Dirty } from './scheduler.js';

describe('createScheduler', () => {
  it('coalesces multiple synchronous invalidations into one commit with ORed flags', async () => {
    const commits: Array<{ flags: number; rev: number }> = [];
    const sched = createScheduler((flags, rev) => commits.push({ flags, rev }));

    sched.invalidate(Dirty.DATA);
    sched.invalidate(Dirty.LAYOUT);
    sched.invalidate(Dirty.RENDER);
    expect(commits).toHaveLength(0);

    await sched.flush();
    expect(commits).toEqual([{ flags: Dirty.DATA | Dirty.LAYOUT | Dirty.RENDER, rev: 3 }]);
    // Clean flush resolves immediately without extra commit
    await sched.flush();
    expect(commits).toHaveLength(1);
  });

  it('flush() barrier rejects on commit error and notifies onError', async () => {
    const onError = vi.fn();
    const sched = createScheduler(
      () => {
        throw new Error('boom');
      },
      { onError },
    );
    sched.invalidate(Dirty.RENDER);
    await expect(sched.flush()).rejects.toThrow('boom');
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('dispose() cancels scheduled commit, rejects pending flush, and is idempotent', async () => {
    const onCommit = vi.fn();
    const sched = createScheduler(onCommit);
    sched.invalidate(Dirty.RENDER);
    const pending = sched.flush();
    sched.dispose();
    sched.dispose(); // idempotent

    await expect(pending).rejects.toBeInstanceOf(OrdinateError);
    expect(onCommit).not.toHaveBeenCalled();
    expect(() => sched.invalidate(Dirty.RENDER)).toThrow(OrdinateError);
    await expect(sched.flush()).rejects.toBeInstanceOf(OrdinateError);
  });
});
