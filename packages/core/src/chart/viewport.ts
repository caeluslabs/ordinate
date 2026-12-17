import type { AxisOptions } from '../api/ordinate-api.js';
import type { DataEngineResult } from '../data/types.js';
import type { resolveAxisTicks } from '../layout/layout.js';
import type { ChartLayout } from '../layout/types.js';
import type { CanonicalOptions } from '../normalize/types.js';

export interface ViewGesture {
  factor: number;
  x?: number;
  y?: number;
  dx?: number;
  dy?: number;
}

// Keep the original nice bounds as the pan limits, including explicit axis overrides.
export function changeView(
  ticks: typeof resolveAxisTicks,
  options: CanonicalOptions,
  data: DataEngineResult,
  layout: ChartLayout,
  current: CanonicalOptions['axes'],
  gesture: ViewGesture,
) {
  const { plot } = layout;
  const axes: Record<string, AxisOptions> = { ...current };
  let changed = false;
  for (const id of options.zoom.axes ?? []) {
    const base = options.axes[id];
    const scale = ticks(data.axes.get(id)!, base, 5);
    if (scale.kind === 'category') continue;
    const isLog = scale.kind === 'log';
    const time = scale.kind === 'time';
    const toU = isLog ? Math.log10 : (v: number) => v;
    const fromU = isLog ? (u: number) => 10 ** u : (u: number) => (time ? Math.round(u) : u);
    const fullMin = Number(scale.domain[0]);
    const fullMax = Number(scale.domain[1]);
    const lo = toU(fullMin);
    const hi = toU(fullMax);
    const extent = hi - lo;
    const position = layout.axes.get(id)!.position;
    const horizontal = position === 'top' || position === 'bottom';
    const pixels = horizontal ? plot.width : plot.height;
    if (!(pixels > 0 && extent > 0 && Number.isFinite(extent))) continue;
    const curMin = Number(current[id]?.min ?? fullMin);
    const curMax = Number(current[id]?.max ?? fullMax);
    const start = toU(curMin);
    const span = toU(curMax) - start;
    const size = Math.min(extent, Math.max(extent / 1000, time ? 1 : 0, span * gesture.factor));
    const fraction =
      gesture.x === undefined
        ? 0.5
        : horizontal
          ? (gesture.x - plot.x) / pixels
          : 1 - (gesture.y! - plot.y) / pixels;
    const shift = horizontal ? -(gesture.dx ?? 0) : (gesture.dy ?? 0);
    const left = Math.max(
      lo,
      Math.min(hi - size, start + (span - size) * fraction + (span * shift) / pixels),
    );
    const min = left === lo ? fullMin : fromU(left);
    const max = left + size >= hi ? fullMax : fromU(left + size);
    if (max <= min || (min === curMin && max === curMax)) continue;
    changed = true;
    if (min === fullMin && max === fullMax) {
      if (base) axes[id] = base;
      else delete axes[id];
    } else {
      const format =
        time && !base?.format && size < 5 * 86400000
          ? {
              date: {
                timeZone: 'UTC',
                hour: '2-digit',
                minute: '2-digit',
                ...(size >= 86400000 && { month: 'short', day: 'numeric' }),
                ...(size < 300000 && { second: '2-digit' }),
                ...(size < 5000 && { fractionalSecondDigits: 3 }),
              } as Intl.DateTimeFormatOptions,
            }
          : undefined;
      axes[id] = { ...base, min, max, ...(format && { format }) };
    }
  }
  return changed ? axes : current;
}
