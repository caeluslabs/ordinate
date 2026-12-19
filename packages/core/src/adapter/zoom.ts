import type { HostEnvironment, ZoomBindingOptions } from './dom-host.js';

interface ActivePointer {
  id: number;
  x: number;
  y: number;
  type: string;
}

const safeCapture = (el: HTMLElement, id: number): void => {
  try {
    el.setPointerCapture?.(id);
  } catch {
    // Synthetic or already-released pointers can reject capture.
  }
};

const safeRelease = (el: HTMLElement, id: number): void => {
  try {
    if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
  } catch {
    // Already released or detached.
  }
};

export function bindZoom(
  el: HTMLElement,
  localPoint: (event: MouseEvent) => [number, number],
  setCursor: (cursor: string) => void,
  zoom: Parameters<NonNullable<HostEnvironment['bindZoom']>>[0],
  inside: Parameters<NonNullable<HostEnvironment['bindZoom']>>[1],
  move: Parameters<NonNullable<HostEnvironment['bindZoom']>>[2],
  options?: ZoomBindingOptions,
  setClickSuppressed?: (suppressed: boolean) => void,
) {
  const controller = new AbortController();
  const signal = controller.signal;
  const previous = el.style.touchAction;
  const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (target === el || typeof Element === 'undefined' || !(target instanceof Element))
      return false;
    const control = target.closest('details,summary,button,a,input,select,textarea');
    return !!control && el.contains(control);
  };
  const resolveTouchAction = (): string => {
    if (options?.touchAction) return options.touchAction;
    if (!zoom.pan) return 'pan-x pan-y';
    const axes = zoom.axes ?? [];
    const layoutAxes = options?.getAxes?.();
    if (layoutAxes) {
      let h = false;
      let v = false;
      for (const id of axes) {
        const pos = layoutAxes.get(id)?.position;
        if (pos === 'top' || pos === 'bottom') h = true;
        else if (pos === 'left' || pos === 'right') v = true;
      }
      if (h !== v) return h ? 'pan-y' : 'pan-x';
      if (h && v) return 'none';
    }
    return axes.length === 1 && axes[0] === 'x' ? 'pan-y' : 'none';
  };
  const touchAction = resolveTouchAction();
  let first: ActivePointer | undefined;
  let second: ActivePointer | undefined;
  let moved = false;
  let pinched = false;
  let claimedDrag = false;
  let suppressClick = false;
  let suppressTimer: ReturnType<typeof setTimeout> | undefined;
  let lastTapTime = -Infinity;
  let lastTapX = 0;
  let lastTapY = 0;
  let cursor = '';

  const set = (next: string) => {
    if (cursor !== next) setCursor((cursor = next));
  };
  const clearSuppress = () => {
    if (suppressTimer !== undefined) {
      clearTimeout(suppressTimer);
      suppressTimer = undefined;
    }
    suppressClick = false;
    setClickSuppressed?.(false);
  };
  const armSuppress = () => {
    clearSuppress();
    suppressClick = true;
    setClickSuppressed?.(true);
    suppressTimer = setTimeout(clearSuppress, 0);
  };

  const finish = (e: PointerEvent, tearingDown = false) => {
    safeRelease(el, e.pointerId);
    const isFirst = first?.id === e.pointerId;
    const isSecond = second?.id === e.pointerId;
    if (!isFirst && !isSecond) return;

    if (
      !tearingDown &&
      e.type === 'pointerup' &&
      e.pointerType === 'touch' &&
      isFirst &&
      !second &&
      !moved &&
      !pinched &&
      inside(...localPoint(e))
    ) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (
        now - lastTapTime <= 300 &&
        Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) <= 32
      ) {
        lastTapTime = -Infinity;
        if (move()) armSuppress();
      } else {
        lastTapTime = now;
        lastTapX = e.clientX;
        lastTapY = e.clientY;
      }
    } else {
      lastTapTime = -Infinity;
    }

    if (isFirst) {
      first = second;
      second = undefined;
    } else {
      second = undefined;
    }

    if (!first) {
      if (!tearingDown && (moved || pinched)) armSuppress();
      moved = false;
      pinched = false;
      claimedDrag = false;
      if (
        !tearingDown &&
        zoom.pan &&
        e.type === 'pointerup' &&
        e.pointerType !== 'touch' &&
        inside(...localPoint(e))
      ) {
        set('grab');
      } else {
        set('');
      }
    }
  };

  el.style.touchAction = touchAction;

  if (zoom.wheel) {
    el.addEventListener(
      'wheel',
      (e) => {
        const [x, y] = localPoint(e);
        if (!inside(x, y) || !e.deltaY || isInteractiveTarget(e.target)) return;
        const pixels =
          e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1);
        if (move({ x, y, factor: Math.exp(Math.max(-1, Math.min(1, pixels * 0.002))) })) {
          e.preventDefault();
        }
      },
      { signal, passive: false },
    );
  }

  el.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch' && e.button !== 0) return;
      if (isInteractiveTarget(e.target)) return;
      if (!first) {
        if (!inside(...localPoint(e))) return;
        clearSuppress();
        moved = false;
        pinched = false;
        claimedDrag = false;
        first = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType ?? '' };
        safeCapture(el, e.pointerId);
      } else if (
        !second &&
        first.type === 'touch' &&
        e.pointerType === 'touch' &&
        e.pointerId !== first.id
      ) {
        // Accept second touch finger even outside plot bounds for tight mobile layouts.
        second = { id: e.pointerId, x: e.clientX, y: e.clientY, type: 'touch' };
        pinched = true;
        moved = true;
        options?.onGestureStart?.();
        safeCapture(el, e.pointerId);
      }
    },
    { signal },
  );

  el.addEventListener(
    'pointermove',
    (e) => {
      if (!first) {
        if (zoom.pan && e.pointerType !== 'touch') {
          if (inside(...localPoint(e))) set('grab');
          else if (cursor === 'grab') set('');
        }
        return;
      }
      if (second) {
        const firstMoving = first.id === e.pointerId;
        if (!firstMoving && second.id !== e.pointerId) {
          e.stopImmediatePropagation();
          return;
        }
        const mx0 = (first.x + second.x) * 0.5;
        const my0 = (first.y + second.y) * 0.5;
        const d0 = Math.hypot(first.x - second.x, first.y - second.y);
        if (firstMoving) {
          first.x = e.clientX;
          first.y = e.clientY;
        } else {
          second.x = e.clientX;
          second.y = e.clientY;
        }
        const mx1 = (first.x + second.x) * 0.5;
        const my1 = (first.y + second.y) * 0.5;
        const d1 = Math.hypot(first.x - second.x, first.y - second.y);
        const dx = mx1 - mx0;
        const dy = my1 - my0;
        const factor = d0 >= 12 && d1 >= 12 ? Math.max(0.25, Math.min(4, d0 / d1)) : 1;
        const [ax, ay] = localPoint({ clientX: mx0, clientY: my0 } as MouseEvent);
        if (factor !== 1 || dx !== 0 || dy !== 0) {
          move({ x: ax, y: ay, dx, dy, factor });
        }
        moved = true;
        e.stopImmediatePropagation();
        return;
      }
      if (first.id !== e.pointerId) {
        e.stopImmediatePropagation();
        return;
      }
      if (!zoom.pan || pinched) {
        // After a pinch lifts one finger, absorb the remaining finger without panning.
        first.x = e.clientX;
        first.y = e.clientY;
        if (pinched) e.stopImmediatePropagation();
        return;
      }
      const dx = e.clientX - first.x;
      const dy = e.clientY - first.y;
      if (!claimedDrag) {
        const isTouch = e.pointerType === 'touch' || first.type === 'touch';
        const dist = Math.hypot(dx, dy);
        const threshold = isTouch && (touchAction === 'pan-y' || touchAction === 'pan-x') ? 6 : 4;
        if (dist < threshold) return;
        if (isTouch && touchAction === 'pan-y' && Math.abs(dy) > Math.abs(dx)) return;
        if (isTouch && touchAction === 'pan-x' && Math.abs(dx) > Math.abs(dy)) return;
        claimedDrag = true;
        options?.onGestureStart?.();
      }
      first.x = e.clientX;
      first.y = e.clientY;
      if (e.pointerType !== 'touch' && first.type !== 'touch') set('grabbing');
      move({ dx, dy, factor: 1 });
      moved = true;
      e.stopImmediatePropagation();
    },
    { signal, capture: true },
  );

  el.addEventListener(
    'pointerleave',
    () => {
      if (!first && cursor === 'grab') set('');
    },
    { signal },
  );

  for (const key of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    el.addEventListener(key, (e) => finish(e), { signal });
  }

  el.addEventListener(
    'click',
    (e) => {
      if (suppressClick) {
        clearSuppress();
        e.stopImmediatePropagation();
      }
    },
    { signal, capture: true },
  );

  el.addEventListener(
    'dblclick',
    (e) => {
      if (!isInteractiveTarget(e.target) && inside(...localPoint(e))) move();
    },
    { signal },
  );

  el.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isInteractiveTarget(e.target)) return;
      if (e.key === '0' && move()) e.preventDefault();
      if (e.key === '+' || e.key === '=' || e.key === '-') {
        if (move({ factor: e.key === '-' ? 2 : 0.5 })) e.preventDefault();
      }
      if (
        e.shiftKey &&
        zoom.pan &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)
      ) {
        const dx = e.key === 'ArrowLeft' ? 60 : e.key === 'ArrowRight' ? -60 : 0;
        const dy = e.key === 'ArrowUp' ? 60 : e.key === 'ArrowDown' ? -60 : 0;
        move({ dx, dy, factor: 1 });
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    { signal, capture: true },
  );

  return () => {
    controller.abort();
    clearSuppress();
    if (second) safeRelease(el, second.id);
    if (first) safeRelease(el, first.id);
    first = undefined;
    second = undefined;
    set('');
    el.style.touchAction = previous;
  };
}
