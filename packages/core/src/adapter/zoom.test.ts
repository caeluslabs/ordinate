import { describe, expect, it, vi } from 'vitest';
import { bindZoom } from './zoom.js';

interface ListenerEntry {
  fn: (e: unknown) => void;
  capture: boolean;
}

function createFakeEl() {
  const listeners = new Map<string, ListenerEntry[]>();
  const captured = new Set<number>();
  let failCapture = false;
  const el = {
    style: { touchAction: '' },
    clientHeight: 200,
    addEventListener(
      type: string,
      fn: (e: unknown) => void,
      opts?: boolean | AddEventListenerOptions,
    ) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      const signal = typeof opts === 'object' ? opts?.signal : undefined;
      if (signal?.aborted) return;
      const list = listeners.get(type) ?? [];
      const entry: ListenerEntry = { fn, capture };
      list.push(entry);
      listeners.set(type, list);
      signal?.addEventListener('abort', () => {
        const idx = list.indexOf(entry);
        if (idx >= 0) list.splice(idx, 1);
      });
    },
    setPointerCapture(id: number) {
      if (failCapture) throw new Error('InvalidStateError');
      captured.add(id);
    },
    hasPointerCapture(id: number) {
      return captured.has(id);
    },
    releasePointerCapture(id: number) {
      captured.delete(id);
    },
    setFailCapture(v: boolean) {
      failCapture = v;
    },
    capturedCount() {
      return captured.size;
    },
    listenerCount() {
      let total = 0;
      for (const list of listeners.values()) total += list.length;
      return total;
    },
    dispatch(type: string, event: Record<string, unknown>) {
      let stoppedNow = false;
      const e = {
        type,
        stopImmediatePropagation() {
          stoppedNow = true;
          (event['stopImmediatePropagation'] as (() => void) | undefined)?.();
        },
        preventDefault() {
          (event['preventDefault'] as (() => void) | undefined)?.();
        },
        ...event,
      };
      // Honor explicit callbacks passed by tests while still stopping subsequent listeners.
      if (typeof event['stopImmediatePropagation'] === 'function') {
        const orig = event['stopImmediatePropagation'] as () => void;
        e.stopImmediatePropagation = () => {
          stoppedNow = true;
          orig();
        };
      }
      const list = [...(listeners.get(type) ?? [])];
      const ordered = [...list.filter((x) => x.capture), ...list.filter((x) => !x.capture)];
      for (const entry of ordered) {
        if (stoppedNow) break;
        entry.fn(e);
      }
    },
  };
  return el as unknown as HTMLElement & {
    dispatch(type: string, event: Record<string, unknown>): void;
    setFailCapture(v: boolean): void;
    capturedCount(): number;
    listenerCount(): number;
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

  it('handles wheel deltaModes, pinch touch, drag threshold, click suppression, dblclick, keyboard, and teardown', () => {
    const el = createFakeEl();
    el.style.touchAction = 'auto';
    const cursors: string[] = [];
    const moves: Array<unknown> = [];
    const prevented: string[] = [];
    const stopped: string[] = [];
    const dispatch = (type: string, event: Record<string, unknown>) => {
      el.dispatch(type, {
        preventDefault: () => prevented.push(type),
        stopImmediatePropagation: () => stopped.push(type),
        ...event,
      });
    };
    const stop = bindZoom(
      el,
      (e) => [e.clientX, e.clientY],
      (c) => cursors.push(c),
      { enabled: true, axes: ['x'], wheel: true, pan: true },
      (x, y) => x >= 10 && x <= 100 && y >= 10 && y <= 100,
      (g) => {
        moves.push(g);
        return true;
      },
    );
    expect(el.style.touchAction).toBe('pan-y');

    // Wheel deltaMode 0/1/2, deltaY === 0, and outside-plot ignored
    dispatch('wheel', { clientX: 50, clientY: 50, deltaY: 0, deltaMode: 0 });
    dispatch('wheel', { clientX: 5, clientY: 5, deltaY: 100, deltaMode: 0 });
    expect(moves).toHaveLength(0);
    dispatch('wheel', { clientX: 50, clientY: 50, deltaY: 100, deltaMode: 0 });
    dispatch('wheel', { clientX: 50, clientY: 50, deltaY: 5, deltaMode: 1 });
    dispatch('wheel', { clientX: 50, clientY: 50, deltaY: 1, deltaMode: 2 });
    expect(moves).toHaveLength(3);
    expect(prevented.filter((t) => t === 'wheel')).toHaveLength(3);

    // Drag below 4px threshold does not pan or suppress click
    dispatch('pointerdown', { button: 0, isPrimary: true, pointerId: 1, clientX: 50, clientY: 50 });
    dispatch('pointermove', { pointerId: 1, clientX: 52, clientY: 51 });
    dispatch('pointerup', { pointerId: 1, clientX: 52, clientY: 51 });
    dispatch('click', { detail: 1 });
    expect(moves).toHaveLength(3);
    expect(stopped).toHaveLength(0);

    // Drag >= 4px pans and suppresses subsequent click
    dispatch('pointerdown', { button: 0, isPrimary: true, pointerId: 1, clientX: 50, clientY: 50 });
    dispatch('pointermove', { pointerId: 1, clientX: 60, clientY: 50 });
    dispatch('pointerup', { pointerId: 1, clientX: 60, clientY: 50 });
    dispatch('click', { detail: 1 });
    expect(moves).toHaveLength(4);
    expect(stopped).toContain('click');

    // Two-finger midpoint pinch zoom + lifting second finger absorbs remaining move without lurch
    dispatch('pointerdown', {
      button: 0,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'touch',
      clientX: 40,
      clientY: 50,
    });
    dispatch('pointerdown', {
      button: 0,
      isPrimary: false,
      pointerId: 2,
      pointerType: 'touch',
      clientX: 60,
      clientY: 50,
    });
    dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 80, clientY: 50 });
    expect(moves.at(-1)).toMatchObject({ x: 50, y: 50, dx: 10, dy: 0, factor: 0.5 });
    const countAfterPinch = moves.length;
    dispatch('pointerup', { pointerId: 2, pointerType: 'touch', clientX: 80, clientY: 50 });
    dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 50, clientY: 50 });
    expect(moves).toHaveLength(countAfterPinch);
    dispatch('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 50, clientY: 50 });

    // Mid-drag teardown releases capture, restores cursor and touchAction, removes listeners
    stop();
    expect(cursors.at(-1)).toBe('');
    expect(el.style.touchAction).toBe('auto');
    expect(el.listenerCount()).toBe(0);
    expect(el.capturedCount()).toBe(0);

    // dblclick and keyboard shortcuts
    const el2 = createFakeEl();
    const moves2: Array<unknown> = [];
    const prevented2: string[] = [];
    const stop2 = bindZoom(
      el2,
      (e) => [e.clientX, e.clientY],
      () => {},
      { enabled: true, axes: ['x', 'y'], wheel: true, pan: true },
      (x, y) => x >= 10 && x <= 100 && y >= 10 && y <= 100,
      (g) => {
        moves2.push(g);
        return true;
      },
    );
    el2.dispatch('dblclick', { clientX: 5, clientY: 5 });
    el2.dispatch('dblclick', { clientX: 50, clientY: 50 });
    expect(moves2).toEqual([undefined]);

    for (const key of ['0', '+', '=', '-']) {
      el2.dispatch('keydown', { key, preventDefault: () => prevented2.push(key) });
    }
    el2.dispatch('keydown', { key: '0', ctrlKey: true });
    el2.dispatch('keydown', { key: 'ArrowLeft', shiftKey: true });
    el2.dispatch('keydown', { key: 'ArrowUp', shiftKey: true });
    expect(prevented2).toEqual(['0', '+', '=', '-']);
    expect(moves2).toHaveLength(7);
    expect(moves2[1]).toBeUndefined();
    expect(moves2[2]).toEqual({ factor: 0.5 });
    expect(moves2[3]).toEqual({ factor: 0.5 });
    expect(moves2[4]).toEqual({ factor: 2 });
    expect(moves2[5]).toEqual({ dx: 60, dy: 0, factor: 1 });
    expect(moves2[6]).toEqual({ dx: 0, dy: 60, factor: 1 });
    stop2();
  });

  it('supports pinch when pan is false, 2nd finger outside plot, 3rd finger suppression, factor clamp, and double-tap reset', () => {
    const el = createFakeEl();
    const moves: Array<unknown> = [];
    const onGestureStart = vi.fn();
    const suppressed: boolean[] = [];
    let leakedMoves = 0;
    el.addEventListener('pointermove', () => {
      leakedMoves++;
    });

    const stop = bindZoom(
      el,
      (e) => [e.clientX, e.clientY],
      () => {},
      { enabled: true, axes: ['x'], wheel: true, pan: false },
      (x, y) => x >= 10 && x <= 100 && y >= 10 && y <= 100,
      (g) => {
        moves.push(g);
        return true;
      },
      { touchAction: 'pan-x pan-y', onGestureStart },
      (b) => suppressed.push(b),
    );
    expect(el.style.touchAction).toBe('pan-x pan-y');

    // Pinch works with pan: false, even when finger 2 lands outside plot bounds
    el.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 50, clientY: 50 });
    el.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 150, clientY: 50 });
    expect(onGestureStart).toHaveBeenCalledTimes(1);

    // 3rd finger move is suppressed and does not leak to bubble listeners
    el.dispatch('pointermove', { pointerId: 3, pointerType: 'touch', clientX: 60, clientY: 60 });
    expect(leakedMoves).toBe(0);

    // Near-zero pinch distance (< 12px) clamps factor to 1 instead of spiking
    el.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 52, clientY: 50 });
    expect(moves.at(-1)).toMatchObject({ factor: 1 });

    // Large pinch jump clamps factor to [0.25, 4]
    el.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 70, clientY: 50 });
    el.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 500, clientY: 50 });
    expect((moves.at(-1) as { factor: number }).factor).toBeGreaterThanOrEqual(0.25);

    // Primary lifts while finger 2 stays down; new finger 3 does not leak capture
    el.dispatch('pointerup', { pointerId: 1, pointerType: 'touch', clientX: 50, clientY: 50 });
    el.dispatch('pointerdown', {
      pointerId: 3,
      pointerType: 'touch',
      isPrimary: true,
      clientX: 40,
      clientY: 50,
    });
    expect(el.capturedCount()).toBe(2);
    el.dispatch('pointercancel', { pointerId: 2, pointerType: 'touch', clientX: 50, clientY: 50 });
    el.dispatch('pointercancel', { pointerId: 3, pointerType: 'touch', clientX: 40, clientY: 50 });
    expect(el.capturedCount()).toBe(0);
    expect(suppressed.at(-1)).toBe(true);

    // Double-tap resets zoom
    const before = moves.length;
    el.dispatch('pointerdown', { pointerId: 10, pointerType: 'touch', clientX: 50, clientY: 50 });
    el.dispatch('pointerup', { pointerId: 10, pointerType: 'touch', clientX: 50, clientY: 50 });
    el.dispatch('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 52, clientY: 51 });
    el.dispatch('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 52, clientY: 51 });
    expect(moves.slice(before)).toEqual([undefined]);

    // Capture errors never crash
    el.setFailCapture(true);
    expect(() =>
      el.dispatch('pointerdown', { pointerId: 20, pointerType: 'touch', clientX: 50, clientY: 50 }),
    ).not.toThrow();
    stop();
  });

  it('invokes onGestureStart even when move returns false at pan boundary', () => {
    const el = createFakeEl();
    const onGestureStart = vi.fn();
    const stop = bindZoom(
      el,
      (e) => [e.clientX, e.clientY],
      () => {},
      { enabled: true, axes: ['x'], wheel: true, pan: true },
      () => true,
      () => false,
      { onGestureStart },
    );
    el.dispatch('pointerdown', {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 50,
      clientY: 50,
    });
    el.dispatch('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 60, clientY: 50 });
    expect(onGestureStart).toHaveBeenCalledTimes(1);
    stop();
  });

  it('does not turn a mouse drag and a concurrent touch into a pinch or pair taps across a cancel', () => {
    const el = createFakeEl();
    const move = vi.fn(() => true);
    const stop = bindZoom(
      el,
      (e) => [e.clientX, e.clientY],
      vi.fn(),
      { enabled: true, axes: ['x'], wheel: true, pan: true },
      () => true,
      move,
    );
    const point = { pointerType: 'touch', pointerId: 2, clientX: 52, clientY: 50 };
    el.dispatch('pointerdown', { ...point, pointerType: 'mouse', pointerId: 1, button: 0 });
    el.dispatch('pointerdown', point);
    el.dispatch('pointermove', { ...point, clientX: 90 });
    el.dispatch('pointercancel', { pointerId: 1 });
    for (const end of ['pointerup', 'pointercancel', 'pointerup']) {
      el.dispatch('pointerdown', point);
      el.dispatch(end, point);
    }
    expect(move).not.toHaveBeenCalled();
    stop();
  });
});
