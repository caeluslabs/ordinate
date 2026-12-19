import { describe, expect, it } from 'vitest';
import { bindZoom } from './zoom.js';

function createFakeEl() {
  const listeners = new Map<string, Array<(e: unknown) => void>>();
  const captured = new Set<number>();
  const el = {
    style: { touchAction: '' },
    clientHeight: 200,
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    setPointerCapture(id: number) {
      captured.add(id);
    },
    hasPointerCapture(id: number) {
      return captured.has(id);
    },
    releasePointerCapture(id: number) {
      captured.delete(id);
    },
    dispatch(type: string, event: Record<string, unknown>) {
      const e = { stopImmediatePropagation() {}, preventDefault() {}, ...event };
      for (const fn of listeners.get(type) ?? []) fn(e);
    },
  };
  return el as unknown as HTMLElement & {
    dispatch(type: string, event: Record<string, unknown>): void;
  };
}

describe('bindZoom cursor transitions', () => {
  it('shows grab inside plot, grabbing while dragging, and clears on leave/up/dispose', () => {
    const el = createFakeEl();
    const cursors: string[] = [];
    const stop = bindZoom(
      el,
      (e) => [e.clientX, e.clientY],
      (c) => cursors.push(c),
      { enabled: true, axes: ['x'], wheel: true, pan: true },
      (x, y) => x >= 10 && x <= 100 && y >= 10 && y <= 100,
      () => true,
    );

    // Move inside plot -> grab
    el.dispatch('pointermove', { clientX: 50, clientY: 50 });
    expect(cursors.at(-1)).toBe('grab');

    // Move outside plot -> cleared
    el.dispatch('pointermove', { clientX: 5, clientY: 5 });
    expect(cursors.at(-1)).toBe('');

    // Re-enter plot, start drag past threshold -> grabbing
    el.dispatch('pointermove', { clientX: 50, clientY: 50 });
    el.dispatch('pointerdown', {
      button: 0,
      isPrimary: true,
      pointerId: 1,
      clientX: 50,
      clientY: 50,
    });
    el.dispatch('pointermove', { pointerId: 1, clientX: 70, clientY: 50 });
    expect(cursors.at(-1)).toBe('grabbing');

    // Release inside plot -> grab
    el.dispatch('pointerup', { pointerId: 1, clientX: 70, clientY: 50 });
    expect(cursors.at(-1)).toBe('grab');

    // Leave -> cleared
    el.dispatch('pointerleave', {});
    expect(cursors.at(-1)).toBe('');

    // Teardown clears active cursor
    el.dispatch('pointermove', { clientX: 50, clientY: 50 });
    expect(cursors.at(-1)).toBe('grab');
    stop();
    expect(cursors.at(-1)).toBe('');
  });
});
