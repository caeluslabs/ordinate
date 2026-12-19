import type { AxisOptions, ZoomEvent, ZoomRanges } from '../api/ordinate-api.js';
import type { DataEngineResult } from '../data/types.js';
import { invalidOption, OrdinateError } from '../diagnostics/errors.js';
import type { resolveAxisTicks } from '../layout/layout.js';
import type { ChartLayout } from '../layout/types.js';
import { isPlainObject } from '../normalize/option-object.js';
import type { CanonicalOptions } from '../normalize/types.js';

export interface ViewGesture {
  factor: number;
  x?: number;
  y?: number;
  dx?: number;
  dy?: number;
}

const MAX_ZOOM = 1e6;

function updateView(
  ticks: typeof resolveAxisTicks,
  options: CanonicalOptions,
  data: DataEngineResult,
  current: CanonicalOptions['axes'],
  compute: (
    id: string,
    lo: number,
    hi: number,
    extent: number,
    minSpan: number,
    curMin: number,
    curMax: number,
    toU: (v: number) => number,
    isLog: boolean,
    time: boolean,
  ) => readonly [number, number] | undefined,
): CanonicalOptions['axes'] {
  const axes: Record<string, AxisOptions> = { ...current };
  let changed = false;
  let allFull = true;
  for (const id of options.zoom.axes ?? []) {
    const inferred = data.axes.get(id);
    if (!inferred) continue;
    const base = options.axes[id];
    const scale = ticks(inferred, base, 5);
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
    const curMin = Number(current[id]?.min ?? fullMin);
    const curMax = Number(current[id]?.max ?? fullMax);
    const minSpan = Math.max(
      extent / MAX_ZOOM,
      time ? 1 : Math.max(Math.abs(lo), Math.abs(hi), 1) * 1e-12,
    );
    const next =
      extent > 0 && Number.isFinite(extent)
        ? compute(id, lo, hi, extent, minSpan, curMin, curMax, toU, isLog, time)
        : undefined;
    let min = curMin;
    let max = curMax;
    if (next) {
      const [left, right] = next;
      const nMin = left === lo ? fullMin : fromU(left);
      const nMax = right >= hi ? fullMax : fromU(right);
      if (nMax > nMin && (nMin !== curMin || nMax !== curMax)) {
        changed = true;
        min = nMin;
        max = nMax;
        if (min === fullMin && max === fullMax) {
          if (base) axes[id] = base;
          else delete axes[id];
        } else {
          const spanU = right - left;
          const format =
            time && !base?.format && spanU < 5 * 86400000
              ? {
                  date: {
                    timeZone: 'UTC',
                    hour: '2-digit',
                    minute: '2-digit',
                    ...(spanU >= 86400000 && { month: 'short', day: 'numeric' }),
                    ...(spanU < 300000 && { second: '2-digit' }),
                    ...(spanU < 5000 && { fractionalSecondDigits: 3 }),
                  } as Intl.DateTimeFormatOptions,
                }
              : undefined;
          axes[id] = { ...base, min, max, ...(format && { format }) };
        }
      }
    }
    if (min !== fullMin || max !== fullMax) allFull = false;
  }
  return !changed ? current : allFull ? options.axes : axes;
}

const toBound = (v: unknown, id: string, isLog: boolean, time: boolean, path: string): number => {
  if (v instanceof Date) {
    const ms = v.getTime();
    if (!Number.isFinite(ms)) invalidOption('Invalid Date', path);
    if (!time) invalidOption(`Axis '${id}' expects numeric bound`, path);
    return ms;
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) invalidOption('Expected number or Date', path);
  if (isLog && v <= 0) invalidOption(`Log axis '${id}' bound must be > 0`, path);
  return v;
};

// Keep the original nice bounds as the pan limits, including explicit axis overrides.
export function changeView(
  ticks: typeof resolveAxisTicks,
  options: CanonicalOptions,
  data: DataEngineResult,
  layout: ChartLayout,
  current: CanonicalOptions['axes'],
  gesture: ViewGesture,
) {
  return updateView(
    ticks,
    options,
    data,
    current,
    (id, lo, hi, extent, minSpan, curMin, curMax, toU) => {
      const axisLayout = layout.axes.get(id);
      if (!axisLayout) return;
      const pos = axisLayout.position;
      const horiz = pos === 'top' || pos === 'bottom';
      const px = horiz ? layout.plot.width : layout.plot.height;
      if (!(px > 0)) return;
      const start = toU(curMin);
      const span = toU(curMax) - start;
      const size = Math.min(extent, Math.max(minSpan, span * gesture.factor));
      const frac =
        gesture.x === undefined
          ? 0.5
          : horiz
            ? (gesture.x - layout.plot.x) / px
            : 1 - (gesture.y! - layout.plot.y) / px;
      const shift = horiz ? -(gesture.dx ?? 0) : (gesture.dy ?? 0);
      const left = Math.max(
        lo,
        Math.min(hi - size, start + (span - size) * frac + (size * shift) / px),
      );
      return [left, left + size];
    },
  );
}

/** Validates and clamps programmatic axis zoom ranges against the initial displayed domains. */
export function applyZoomRanges(
  ticks: typeof resolveAxisTicks,
  options: CanonicalOptions,
  data: DataEngineResult,
  current: CanonicalOptions['axes'],
  ranges: ZoomRanges,
): CanonicalOptions['axes'] {
  if (!isPlainObject(ranges)) invalidOption('setZoom() ranges must be an object', 'zoom');
  const zoomAxes = options.zoom.axes ?? [];
  for (const [id, raw] of Object.entries(ranges)) {
    if (raw !== undefined && !zoomAxes.includes(id)) {
      throw new OrdinateError('invalid-binding', `Axis '${id}' is not enabled for zoom`, {
        path: `zoom.${id}`,
      });
    }
  }
  return updateView(
    ticks,
    options,
    data,
    current,
    (id, lo, hi, _ext, minSpan, _cMin, _cMax, toU, isLog, time) => {
      const raw = (ranges as Record<string, unknown>)[id];
      if (raw === undefined) return;
      if (!Array.isArray(raw) || raw.length !== 2)
        invalidOption('Expected [min, max]', `zoom.${id}`);
      const r0 = toBound(raw[0], id, isLog, time, `zoom.${id}[0]`);
      const r1 = toBound(raw[1], id, isLog, time, `zoom.${id}[1]`);
      if (r0 >= r1) invalidOption(`Axis '${id}' requires min < max`, `zoom.${id}`);
      let left = Math.max(lo, Math.min(hi, toU(r0)));
      let right = Math.max(lo, Math.min(hi, toU(r1)));
      if (right - left < minSpan) {
        left = Math.max(lo, Math.min(hi - minSpan, (left + right - minSpan) / 2));
        right = Math.min(hi, left + minSpan);
      }
      return [left, right];
    },
  );
}

/** Builds the public `ZoomEvent` payload reporting numeric bounds for each zoomable axis. */
export function viewRanges(
  ticks: typeof resolveAxisTicks,
  options: CanonicalOptions,
  data: DataEngineResult,
  axes: CanonicalOptions['axes'],
): ZoomEvent {
  const ranges: Record<string, readonly [number, number]> = {};
  for (const id of options.zoom.axes ?? []) {
    const inferred = data.axes.get(id);
    if (!inferred) continue;
    const scale = ticks(inferred, options.axes[id], 5);
    if (scale.kind !== 'category') {
      ranges[id] = [
        Number(axes[id]?.min ?? scale.domain[0]),
        Number(axes[id]?.max ?? scale.domain[1]),
      ];
    }
  }
  return { ranges, reset: axes === options.axes };
}
