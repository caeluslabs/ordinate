import type { NormalizedPoint, NormalizedRect } from '../adapter/inspection.js';
import type { LinkableChart, LinkOptions, Unsubscribe, ZoomEvent } from '../api/ordinate-api.js';
import { disposedError, invalidOption } from '../diagnostics/errors.js';
import { checkBool, checkSchema } from '../normalize/validate.js';

export interface ChartLinkBridge {
  isDisposed(): boolean;
  onDispose(fn: () => void): Unsubscribe;
  onZoom(fn: (event: ZoomEvent) => void): Unsubscribe;
  applyZoom(event: ZoomEvent): void;
  onPointer(fn: (pos: NormalizedPoint | null) => void): Unsubscribe;
  applyPointer(pos: NormalizedPoint | null): void;
  onBrush(fn: (norm: NormalizedRect | null) => void): Unsubscribe;
  applyBrush(norm: NormalizedRect | null): void;
}

const BRIDGES = /* @__PURE__ */ new WeakMap<object, ChartLinkBridge>();
const DISPOSED_CHARTS = /* @__PURE__ */ new WeakSet<object>();

export function registerLinkBridge(chart: object, bridge: ChartLinkBridge): void {
  DISPOSED_CHARTS.delete(chart);
  BRIDGES.set(chart, bridge);
}

export function unregisterLinkBridge(chart: object): void {
  BRIDGES.delete(chart);
  DISPOSED_CHARTS.add(chart);
}

const boolOpt = (v: unknown, p: string) => checkBool(v, true, p);
const LINK_SCHEMA = {
  axisPointer: boolOpt,
  zoom: boolOpt,
  brush: boolOpt,
};

/**
 * Links two or more Chart instances so axis pointers, zoom/pan ranges, and brush selections
 * stay synchronized. Returns an idempotent unsubscribe function with zero global state.
 */
export function linkCharts(charts: readonly LinkableChart[], options?: LinkOptions): Unsubscribe {
  if (!Array.isArray(charts)) invalidOption('Expected an array of Chart instances', 'charts');
  const opts =
    options !== undefined
      ? (checkSchema(options, LINK_SCHEMA, 'link option', 'options') as LinkOptions)
      : undefined;
  const syncPointer = opts?.axisPointer ?? true;
  const syncZoom = opts?.zoom ?? true;
  const syncBrush = opts?.brush ?? true;

  const active = new Set<ChartLinkBridge>();
  charts.forEach((chart, i) => {
    if (chart && typeof chart === 'object' && DISPOSED_CHARTS.has(chart)) throw disposedError();
    const bridge = chart && typeof chart === 'object' ? BRIDGES.get(chart) : undefined;
    if (!bridge) invalidOption('Expected a Chart instance', `charts[${i}]`);
    if (bridge.isDisposed()) throw disposedError();
    active.add(bridge);
  });

  let syncing = false;
  let unlinked = false;
  const teardowns: Unsubscribe[] = [];

  const propagate = (source: ChartLinkBridge, fn: (peer: ChartLinkBridge) => void) => {
    if (syncing || unlinked) return;
    syncing = true;
    try {
      for (const peer of active) {
        if (peer !== source && !peer.isDisposed()) fn(peer);
      }
    } finally {
      syncing = false;
    }
  };

  for (const bridge of active) {
    teardowns.push(bridge.onDispose(() => active.delete(bridge)));
    if (syncZoom) {
      teardowns.push(bridge.onZoom((event) => propagate(bridge, (peer) => peer.applyZoom(event))));
    }
    if (syncPointer) {
      teardowns.push(
        bridge.onPointer((pos) => propagate(bridge, (peer) => peer.applyPointer(pos))),
      );
    }
    if (syncBrush) {
      teardowns.push(bridge.onBrush((norm) => propagate(bridge, (peer) => peer.applyBrush(norm))));
    }
  }

  return () => {
    if (unlinked) return;
    unlinked = true;
    active.clear();
    for (const off of teardowns) off();
    teardowns.length = 0;
  };
}
