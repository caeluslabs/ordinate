import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrdinateError } from '../diagnostics/errors.js';
import { createBrowserHost } from './full-browser-host.js';
import { createBrowserHost as createCoreHost } from './dom-host.js';
import { createRegistry, type Usable } from '../registry/registry.js';
import { a11y, tooltip } from '../entries/components.js';

interface FakeNode {
  tagName: string;
  style: Record<string, string>;
  attrs: Record<string, string>;
  children: FakeNode[];
  parent: FakeNode | null;
  textContent: string;
  offsetWidth: number;
  offsetHeight: number;
  clientWidth: number;
  clientHeight: number;
  ownerDocument: {
    createElement(tag: string): FakeNode;
    fonts?: {
      status?: string;
      ready?: Promise<unknown>;
      addEventListener?(type: string, fn: () => void): void;
      removeEventListener?(type: string, fn: () => void): void;
    };
  };
  listeners: Map<string, Set<(e: unknown) => void>>;
  innerHTMLWrites: number;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild(child: FakeNode): FakeNode;
  replaceChildren(...nodes: FakeNode[]): void;
  remove(): void;
  addEventListener(type: string, fn: (e: unknown) => void): void;
  removeEventListener(type: string, fn: (e: unknown) => void): void;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  dispatch(type: string, event: unknown): void;
}

function makeFakeElement(
  tagName = 'div',
  rect = { left: 20, top: 10, width: 400, height: 240 },
  doc?: { createElement(tag: string): FakeNode },
): FakeNode {
  const ownerDocument: { createElement(tag: string): FakeNode } = doc ?? {
    createElement: (tag: string) =>
      makeFakeElement(tag, { left: 0, top: 0, width: 0, height: 0 }, ownerDocument),
  };
  let htmlWrites = 0;
  const node: FakeNode = {
    tagName,
    style: { position: '', cursor: '', display: '' },
    attrs: {},
    children: [],
    parent: null,
    textContent: '',
    offsetWidth: 90,
    offsetHeight: 40,
    clientWidth: rect.width,
    clientHeight: rect.height,
    ownerDocument,
    listeners: new Map(),
    get innerHTMLWrites() {
      return htmlWrites;
    },
    getAttribute(name) {
      return name in this.attrs ? this.attrs[name]! : null;
    },
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    removeAttribute(name) {
      delete this.attrs[name];
    },
    appendChild(child) {
      child.parent = this;
      this.children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      for (const c of this.children) c.parent = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    },
    remove() {
      if (!this.parent) return;
      const idx = this.parent.children.indexOf(this);
      if (idx !== -1) this.parent.children.splice(idx, 1);
      this.parent = null;
    },
    addEventListener(type, fn) {
      let set = this.listeners.get(type);
      if (!set) {
        set = new Set();
        this.listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    },
    getBoundingClientRect: () => rect,
    dispatch(type, event) {
      for (const fn of [...(this.listeners.get(type) ?? [])]) fn(event);
    },
  };
  Object.defineProperty(node, 'innerHTML', {
    get: () => '',
    set: () => {
      htmlWrites++;
      throw new Error('innerHTML must never be written by dom-host');
    },
  });
  return node;
}

function collectText(node: FakeNode): string[] {
  const out: string[] = [];
  if (node.textContent) out.push(node.textContent);
  for (const child of node.children) out.push(...collectText(child));
  return out;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createBrowserHost', () => {
  it('instantiates only registered overlays, including registration after host creation (#60)', () => {
    const el = makeFakeElement();
    const registry = createRegistry();
    const host = createCoreHost(el as unknown as HTMLElement, registry);
    const tip = {
      x: 100,
      y: 80,
      width: 400,
      height: 240,
      text: 'tooltip text',
      theme: { background: '#fff', text: '#111', muted: '#666', border: '#ddd' },
    };
    const accessible = {
      role: 'region' as const,
      roleDescription: 'chart',
      label: 'accessible chart',
      description: '',
      focusable: true,
      announcement: '',
    };
    host.setTooltip?.(tip);
    host.setAria?.(accessible);
    expect(el.children).toHaveLength(0);
    expect(el.attrs['role']).toBeUndefined();

    registry.use(tooltip as unknown as Usable);
    host.setTooltip?.(tip);
    host.setAria?.(accessible);
    expect(el.children).toHaveLength(2);
    expect(el.attrs['role']).toBeUndefined();

    registry.use(a11y as unknown as Usable);
    host.setAria?.(accessible);
    expect(el.children).toHaveLength(3);
    expect(el.attrs['role']).toBe('region');
    host.dispose?.();
    host.dispose?.();
    expect(el.children).toHaveLength(0);
    expect(el.attrs['role']).toBeUndefined();
  });

  it('validates container arguments and resolves CSS selectors via document', () => {
    vi.stubGlobal('document', undefined);
    expect(() => createBrowserHost('#chart')).toThrowError(OrdinateError);
    expect(() => createBrowserHost(null as unknown as HTMLElement)).toThrowError(OrdinateError);

    const fakeEl = makeFakeElement();
    vi.stubGlobal('document', {
      querySelector: (sel: string) => (sel === '#chart' ? fakeEl : null),
    });
    expect(() => createBrowserHost('#missing')).toThrowError(OrdinateError);
    const host = createBrowserHost('#chart');
    expect(host.element).toBe(fakeEl);
  });

  it('measures dimensions with aspectRatio/minHeight fallback and manages ResizeObserver', () => {
    const unsized = makeFakeElement('div', { left: 0, top: 0, width: 320, height: 0 });
    const hostNoRO = createBrowserHost(unsized as unknown as HTMLElement);
    expect(hostNoRO.measure(2, 100)).toEqual({ width: 320, height: 160 });
    expect(hostNoRO.measure(4, 120)).toEqual({ width: 320, height: 120 });
    expect(() => hostNoRO.observeResize(() => {})()).not.toThrow();

    let roCb: (() => void) | null = null;
    const disconnect = vi.fn();
    class FakeResizeObserver {
      constructor(cb: () => void) {
        roCb = cb;
      }
      observe = vi.fn();
      disconnect = disconnect;
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);

    const onResize = vi.fn();
    const stop = hostNoRO.observeResize(onResize);
    roCb!();
    expect(onResize).toHaveBeenCalledTimes(1);
    stop();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('translates pointer coordinates relative to container bounds and unbinds cleanly', () => {
    const el = makeFakeElement('div', { left: 50, top: 30, width: 300, height: 200 });
    const host = createBrowserHost(el as unknown as HTMLElement);
    const onClick = vi.fn();
    const onMove = vi.fn();
    const onLeave = vi.fn();
    const unbind = host.bindPointer({ onClick, onMove, onLeave });

    const clickEvt = { clientX: 85, clientY: 90 };
    const moveEvt = { clientX: 120, clientY: 75 };
    const leaveEvt = {};
    el.dispatch('click', clickEvt);
    el.dispatch('pointermove', moveEvt);
    el.dispatch('pointerleave', leaveEvt);

    expect(onClick).toHaveBeenCalledWith(35, 60, clickEvt, '');
    expect(onMove).toHaveBeenCalledWith(70, 45, moveEvt);
    expect(onLeave).toHaveBeenCalledWith(leaveEvt);

    // Non-primary pointermove is ignored; pointercancel triggers onLeave
    el.dispatch('pointermove', {
      clientX: 100,
      clientY: 80,
      isPrimary: false,
      pointerType: 'touch',
    });
    expect(onMove).toHaveBeenCalledTimes(1);
    const cancelEvt = { type: 'pointercancel', pointerType: 'touch' };
    el.dispatch('pointercancel', cancelEvt);
    expect(onLeave).toHaveBeenCalledTimes(2);
    expect(onLeave).toHaveBeenLastCalledWith(cancelEvt);

    // Tracks touch pointerType through click
    el.dispatch('pointerdown', { clientX: 60, clientY: 60, isPrimary: true, pointerType: 'touch' });
    el.dispatch('click', clickEvt);
    expect(onClick).toHaveBeenLastCalledWith(35, 60, clickEvt, 'touch');

    const compatibilityClick = { ...clickEvt, pointerType: 'mouse' };
    el.dispatch('pointerdown', { pointerType: 'touch' });
    el.dispatch('click', compatibilityClick);
    expect(onClick).toHaveBeenLastCalledWith(35, 60, compatibilityClick, 'touch');
    el.dispatch('pointerdown', { pointerType: 'touch' });
    el.dispatch('pointercancel', cancelEvt);
    el.dispatch('click', compatibilityClick);
    expect(onClick).toHaveBeenLastCalledWith(35, 60, compatibilityClick, 'mouse');
    unbind();
    el.dispatch('click', clickEvt);
    expect(onClick).toHaveBeenCalledTimes(4);
  });

  it('captures pointer when onDown returns true, releases on up/lostpointercapture, and does not swallow clicks', () => {
    const el = makeFakeElement('div', { left: 0, top: 0, width: 300, height: 200 });
    const captured = new Set<number>();
    const setPointerCapture = vi.fn((id: number) => captured.add(id));
    const hasPointerCapture = vi.fn((id: number) => captured.has(id));
    const releasePointerCapture = vi.fn((id: number) => captured.delete(id));
    Object.assign(el, { setPointerCapture, hasPointerCapture, releasePointerCapture });

    const host = createBrowserHost(el as unknown as HTMLElement);
    const onDown = vi.fn(() => true);
    const onUp = vi.fn();
    const onClick = vi.fn();
    host.bindPointer({ onDown, onUp, onClick, onMove: vi.fn(), onLeave: vi.fn() });

    el.dispatch('pointerdown', {
      clientX: 10,
      clientY: 10,
      pointerId: 7,
      isPrimary: true,
      pointerType: 'mouse',
    });
    expect(setPointerCapture).toHaveBeenCalledWith(7);
    el.dispatch('pointerup', { clientX: 10, clientY: 10, pointerId: 7, isPrimary: true });
    expect(releasePointerCapture).toHaveBeenCalledWith(7);
    expect(onUp).toHaveBeenCalledTimes(1);
    // Click is delegated to Chart (not unconditionally swallowed by dom-host).
    el.dispatch('click', { clientX: 10, clientY: 10, pointerType: 'mouse' });
    expect(onClick).toHaveBeenCalledTimes(1);

    // lostpointercapture also triggers onUp cleanup.
    el.dispatch('pointerdown', {
      clientX: 20,
      clientY: 20,
      pointerId: 9,
      isPrimary: true,
      pointerType: 'mouse',
    });
    expect(setPointerCapture).toHaveBeenCalledWith(9);
    el.dispatch('lostpointercapture', { pointerId: 9 });
    expect(onUp).toHaveBeenCalledTimes(2);
  });

  it('renders XSS-safe tooltips via textContent, restores inline cursor/position, and handles rAF/reducedMotion', () => {
    const cancelAnimationFrame = vi.fn();
    let rafId = 0;
    let rafCb: ((t: number) => void) | null = null;
    vi.stubGlobal('window', {
      devicePixelRatio: 2,
      getComputedStyle: () => ({ position: 'static' }),
      requestAnimationFrame: (cb: (t: number) => void) => {
        rafCb = cb;
        return ++rafId;
      },
      cancelAnimationFrame,
      matchMedia: (q: string) => ({ matches: q.includes('reduce') }),
    });

    const el = makeFakeElement('div', { left: 0, top: 0, width: 400, height: 250 });
    el.style['cursor'] = 'crosshair';
    const host = createBrowserHost(el as unknown as HTMLElement);

    expect(host.devicePixelRatio).toBe(2);
    expect(host.prefersReducedMotion?.()).toBe(true);
    const stopRaf = host.requestFrame?.(() => {});
    expect(rafCb).not.toBeNull();
    stopRaf?.();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(1);

    // Cursor preserves and restores pre-existing inline cursor value
    host.setCursor?.('pointer');
    expect(el.style['cursor']).toBe('pointer');
    host.setCursor?.('');
    expect(el.style['cursor']).toBe('crosshair');
    host.setCursor?.('pointer');

    const payload = '<img src=x onerror=alert(1)>';
    host.setTooltip?.({
      x: 100,
      y: 80,
      width: 400,
      height: 250,
      title: payload,
      rows: [{ label: 'Rev', value: '$100', color: '#6366f1' }],
      guide: { orientation: 'vertical', x: 100, y: 20, length: 180 },
      theme: { background: '#fff', text: '#111', muted: '#666', border: '#ddd' },
    });
    expect(el.style['position']).toBe('relative');
    expect(el.children).toHaveLength(2);
    const [guide, tip] = el.children;
    expect(guide?.style['display']).toBe('block');
    expect(guide?.style['height']).toBe('180px');
    expect(tip?.style['display']).toBe('block');
    expect(tip?.attrs['aria-hidden']).toBe('true');
    expect(collectText(tip!)).toEqual([payload, 'Rev', '$100']);

    // Plain formatted text mode
    host.setTooltip?.({
      x: 380,
      y: 10,
      width: 400,
      height: 250,
      text: `<b>${payload}</b>`,
      theme: { background: '#fff', text: '#111', muted: '#666', border: '#ddd' },
    });
    expect(guide?.style['display']).toBe('none');
    expect(tip?.textContent).toBe(`<b>${payload}</b>`);
    expect(tip?.style['transform']).toBe('translate3d(278px,6px,0)');

    // Hide tooltip
    host.setTooltip?.(null);
    expect(tip?.style['display']).toBe('none');

    // Dispose removes overlays and restores inline position & cursor idempotently
    host.dispose?.();
    host.dispose?.();
    expect(el.children).toHaveLength(0);
    expect(el.style['position']).toBe('');
    expect(el.style['cursor']).toBe('crosshair');
  });

  it('manages XSS-safe ARIA attributes, live region, sr-only dataTable, keyboard events, and font reload hooks', async () => {
    const el = makeFakeElement('div', { left: 0, top: 0, width: 400, height: 240 });
    el.setAttribute('aria-label', 'Pre-existing');

    let resolveFonts!: () => void;
    const fontListeners = new Set<() => void>();
    el.ownerDocument.fonts = {
      status: 'loading',
      ready: new Promise<void>((r) => {
        resolveFonts = r;
      }),
      addEventListener(_type, fn) {
        fontListeners.add(fn);
      },
      removeEventListener(_type, fn) {
        fontListeners.delete(fn);
      },
    };

    const host = createBrowserHost(el as unknown as HTMLElement);
    const onKey = vi.fn();
    const onBlur = vi.fn();
    const unbindKey = host.bindKeyboard?.({ onKey, onBlur });
    const keyEvt = { key: 'ArrowRight' };
    el.dispatch('keydown', keyEvt);
    el.dispatch('blur', {});
    expect(onKey).toHaveBeenCalledWith('ArrowRight', keyEvt);
    expect(onBlur).toHaveBeenCalledTimes(1);
    unbindKey?.();
    el.dispatch('keydown', keyEvt);
    expect(onKey).toHaveBeenCalledTimes(1);

    const onFonts = vi.fn();
    const unbindFonts = host.onFontsReady?.(onFonts);
    resolveFonts();
    await Promise.resolve();
    expect(onFonts).toHaveBeenCalledTimes(1);
    for (const fn of fontListeners) fn();
    expect(onFonts).toHaveBeenCalledTimes(2);
    unbindFonts?.();
    expect(fontListeners.size).toBe(0);

    const dataTable = {
      caption: '<script>x</script>',
      headers: ['Month', 'Sales'],
      rows: [['Jan', '$100']],
    };
    host.setAria?.({
      role: 'region',
      roleDescription: 'chart',
      label: 'Sales',
      description: 'Monthly sales',
      focusable: true,
      announcement: 'Jan: $100 (1 of 1)',
      dataTable,
    });
    expect(el.attrs['role']).toBe('region');
    expect(el.attrs['aria-roledescription']).toBe('chart');
    expect(el.attrs['aria-label']).toBe('Sales');
    expect(el.attrs['aria-description']).toBe('Monthly sales');
    expect(el.attrs['tabindex']).toBe('0');

    const live = el.children.find((c) => c.attrs['aria-live'] === 'polite');
    const table = el.children.find((c) => c.tagName === 'table');
    expect(live?.textContent).toBe('Jan: $100 (1 of 1)');
    expect(table).toBeDefined();
    expect(collectText(table!)).toEqual(['<script>x</script>', 'Month', 'Sales', 'Jan', '$100']);

    // Passing same dataTable ref updates live text without rebuilding table children
    const firstCaption = table!.children[0];
    host.setAria?.({
      role: 'region',
      roleDescription: 'chart',
      label: 'Sales',
      description: 'Monthly sales',
      focusable: true,
      announcement: 'Feb: $200 (2 of 2)',
      dataTable,
    });
    expect(table!.children[0]).toBe(firstCaption);
    expect(live?.textContent).toBe('Feb: $200 (2 of 2)');

    // Clearing ARIA removes injected nodes and restores original attributes
    host.setAria?.(null);
    expect(el.children).toHaveLength(0);
    expect(el.attrs['role']).toBeUndefined();
    expect(el.attrs['tabindex']).toBeUndefined();
    expect(el.attrs['aria-label']).toBe('Pre-existing');
  });

  it('re-arms resolution media queries across DPR increases and decreases and cleans up on unbind (#27)', () => {
    const mqlListeners = new Map<string, Set<() => void>>();
    const winListeners = new Set<() => void>();
    const fakeWin = {
      devicePixelRatio: 1,
      matchMedia(query: string) {
        let set = mqlListeners.get(query);
        if (!set) {
          set = new Set();
          mqlListeners.set(query, set);
        }
        const target = set;
        return {
          matches: query === `(resolution: ${fakeWin.devicePixelRatio}dppx)`,
          addEventListener(_type: string, fn: () => void) {
            target.add(fn);
          },
          removeEventListener(_type: string, fn: () => void) {
            target.delete(fn);
          },
        };
      },
      addEventListener(_type: string, fn: () => void) {
        winListeners.add(fn);
      },
      removeEventListener(_type: string, fn: () => void) {
        winListeners.delete(fn);
      },
    };
    vi.stubGlobal('window', fakeWin);

    const host = createBrowserHost(makeFakeElement() as unknown as HTMLElement);
    const onDpr = vi.fn();
    const unbind = host.observeDpr!(onDpr);
    expect(mqlListeners.get('(resolution: 1dppx)')?.size).toBe(1);

    // Increase 1 -> 2 via matchMedia change + duplicate window resize (deduplicated)
    fakeWin.devicePixelRatio = 2;
    for (const fn of [...(mqlListeners.get('(resolution: 1dppx)') ?? [])]) fn();
    for (const fn of [...winListeners]) fn();
    expect(onDpr).toHaveBeenCalledTimes(1);
    expect(mqlListeners.get('(resolution: 1dppx)')?.size).toBe(0);
    expect(mqlListeners.get('(resolution: 2dppx)')?.size).toBe(1);

    // Further increase 2 -> 3
    fakeWin.devicePixelRatio = 3;
    for (const fn of [...(mqlListeners.get('(resolution: 2dppx)') ?? [])]) fn();
    expect(onDpr).toHaveBeenCalledTimes(2);
    expect(mqlListeners.get('(resolution: 3dppx)')?.size).toBe(1);

    // Decrease 3 -> 1.5
    fakeWin.devicePixelRatio = 1.5;
    for (const fn of [...(mqlListeners.get('(resolution: 3dppx)') ?? [])]) fn();
    expect(onDpr).toHaveBeenCalledTimes(3);
    expect(mqlListeners.get('(resolution: 1.5dppx)')?.size).toBe(1);

    unbind();
    expect(mqlListeners.get('(resolution: 1.5dppx)')?.size).toBe(0);
    expect(winListeners.size).toBe(0);
  });
});
