import type { HostEnvironment } from './dom-host.js';

export function bindZoom(
  el: HTMLElement,
  localPoint: (event: MouseEvent) => [number, number],
  setCursor: (cursor: string) => void,
  ...[zoom, inside, move]: Parameters<NonNullable<HostEnvironment['bindZoom']>>
) {
  const controller = new AbortController();
  const signal = controller.signal;
  const previous = el.style.touchAction;
  let drag: PointerEvent | undefined;
  let second: PointerEvent | undefined;
  let moved = false;
  let cursor = '';
  const set = (next: string) => {
    if (cursor !== next) setCursor((cursor = next));
  };
  const finish = (e: PointerEvent) => {
    if (drag?.pointerId === e.pointerId) drag = second;
    else if (second?.pointerId !== e.pointerId) return;
    second = undefined;
    if (!drag && zoom.pan) set(inside(...localPoint(e)) ? 'grab' : '');
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };
  if (zoom.wheel)
    el.addEventListener(
      'wheel',
      (e) => {
        const [x, y] = localPoint(e);
        if (!inside(x, y) || !e.deltaY) return;
        const pixels =
          e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1);
        if (move({ x, y, factor: Math.exp(Math.max(-1, Math.min(1, pixels * 0.002))) }))
          e.preventDefault();
      },
      { signal, passive: false },
    );
  if (zoom.pan) {
    el.style.touchAction = zoom.axes?.length === 1 && zoom.axes[0] === 'x' ? 'pan-y' : 'none';
    el.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0) return;
        if (e.isPrimary) moved = false;
        if (!inside(...localPoint(e))) return;
        if (e.isPrimary) drag = e;
        else if (drag && !second && e.pointerType === 'touch') second = e;
        else return;
        el.setPointerCapture(e.pointerId);
      },
      { signal },
    );
    el.addEventListener(
      'pointermove',
      (e) => {
        if (!drag) {
          if (inside(...localPoint(e))) set('grab');
          else if (cursor === 'grab') set('');
          return;
        }
        if (second) {
          const firstMoving = drag.pointerId === e.pointerId;
          if (!firstMoving && second.pointerId !== e.pointerId) return;
          const fixed = firstMoving ? second : drag;
          const distance = (a: PointerEvent, b: PointerEvent) =>
            Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
          const before = distance(drag, second),
            after = distance(e, fixed);
          const [x, y] = localPoint(fixed);
          if (firstMoving) drag = e;
          else second = e;
          if (before && after) move({ x, y, factor: before / after });
        } else {
          if (drag.pointerId !== e.pointerId) return;
          const dx = e.clientX - drag.clientX,
            dy = e.clientY - drag.clientY;
          if (!moved && Math.hypot(dx, dy) < 4) return;
          drag = e;
          set('grabbing');
          move({ dx, dy, factor: 1 });
        }
        moved = true;
        e.stopImmediatePropagation();
      },
      { signal, capture: true },
    );
    el.addEventListener(
      'pointerleave',
      () => {
        if (!drag && cursor === 'grab') set('');
      },
      { signal },
    );
    for (const key of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
      el.addEventListener(key, finish, { signal });
    el.addEventListener(
      'click',
      (e) => {
        if (moved && e.detail) e.stopImmediatePropagation();
        moved = false;
      },
      { signal, capture: true },
    );
  }
  el.addEventListener(
    'dblclick',
    (e) => {
      if (inside(...localPoint(e))) move();
    },
    { signal },
  );
  el.addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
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
    if (second) finish(second);
    if (drag) finish(drag);
    set('');
    if (zoom.pan) el.style.touchAction = previous;
  };
}
