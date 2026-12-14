import type { AxisOptions } from '../api/ordinate-api.js';
import type { DataEngineResult } from '../data/types.js';
import { resolveAxisTicks } from '../layout/layout.js';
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
    const scale = resolveAxisTicks(data.axes.get(id)!, base, 5);
    if (scale.kind === 'category') continue;
    const lo = Number(scale.domain[0]),
      hi = Number(scale.domain[1]);
    const extent = hi - lo;
    const position = layout.axes.get(id)!.position;
    const horizontal = position === 'top' || position === 'bottom';
    const pixels = horizontal ? plot.width : plot.height;
    if (!(pixels > 0 && extent > 0 && Number.isFinite(extent))) continue;
    const start = Number(current[id]?.min ?? lo);
    const span = Number(current[id]?.max ?? hi) - start;
    const time = scale.kind === 'time';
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
    const min = time ? Math.round(left) : left;
    const max = time ? Math.round(left + size) : left + size;
    if (max <= min || (min === start && max === Number(current[id]?.max ?? hi))) continue;
    changed = true;
    if (min === lo && max === hi) {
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
