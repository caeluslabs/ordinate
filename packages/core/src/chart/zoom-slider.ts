import type { ZoomRanges } from '../api/ordinate-api.js';
import type { DataEngineResult } from '../data/types.js';
import type { resolveAxisTicks } from '../layout/layout.js';
import { horizontalAxis } from '../layout/position.js';
import type { ChartLayout, Rect } from '../layout/types.js';
import type { CanonicalOptions } from '../normalize/types.js';
import type { SceneNode } from '../scene/types.js';
import type { ResolvedTheme } from '../theme/theme.js';

export interface SliderState {
  readonly axisId: string;
  readonly fullMin: number;
  readonly fullMax: number;
  readonly curMin: number;
  readonly curMax: number;
  readonly isLog: boolean;
  readonly isTime: boolean;
  readonly startFrac: number;
  readonly endFrac: number;
}

export type SliderPart = 'left' | 'right' | 'window' | 'track';

const HANDLE_W = 8;
const HANDLE_HIT_PAD = 7;
const VERT_HIT_PAD = 4;
const MIN_SPAN = 1e-4;
const MAX_SPARKLINE_SAMPLES = 64;

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Resolves the active horizontal zoom axis domain and normalized slider fractions. */
export function resolveSliderState(
  ticks: typeof resolveAxisTicks,
  options: CanonicalOptions,
  data: DataEngineResult,
  layout: ChartLayout,
  fullAxes: CanonicalOptions['axes'],
  currentAxes: CanonicalOptions['axes'],
): SliderState | null {
  if (!options.zoom.enabled || !options.zoom.slider || !layout.slider) return null;
  for (const id of options.zoom.axes ?? []) {
    const inferred = data.axes.get(id);
    if (!inferred || inferred.type === 'category') continue;
    const pos =
      layout.axes.get(id)?.position ??
      fullAxes[id]?.position ??
      (id.startsWith('x') ? 'bottom' : 'left');
    if (!horizontalAxis(pos)) continue;
    const scale = ticks(inferred, fullAxes[id], 5);
    if (scale.kind === 'category') continue;
    const isLog = scale.kind === 'log';
    const isTime = scale.kind === 'time';
    const toU = isLog ? Math.log10 : (v: number) => v;
    const fullMin = Number(scale.domain[0]);
    const fullMax = Number(scale.domain[1]);
    const lo = toU(fullMin);
    const hi = toU(fullMax);
    const extent = hi - lo;
    if (!(extent > 0) || !Number.isFinite(extent)) return null;
    const curMin = Math.max(fullMin, Math.min(fullMax, Number(currentAxes[id]?.min ?? fullMin)));
    const curMax = Math.max(curMin, Math.min(fullMax, Number(currentAxes[id]?.max ?? fullMax)));
    const startFrac = Math.max(0, Math.min(1, (toU(curMin) - lo) / extent));
    const endFrac = Math.max(startFrac, Math.min(1, (toU(curMax) - lo) / extent));
    return { axisId: id, fullMin, fullMax, curMin, curMax, isLog, isTime, startFrac, endFrac };
  }
  return null;
}

function buildSparklinePath(
  state: SliderState,
  slider: Rect,
  options: CanonicalOptions,
  data: DataEngineResult,
  hidden?: ReadonlySet<string>,
): string | null {
  const series =
    options.series.find((s) => s.axis?.x === state.axisId && !hidden?.has(s.id)) ??
    options.series.find((s) => s.axis?.x === state.axisId);
  if (!series) return null;
  const table = data.tables.get(series.id);
  const count = table?.rawData.length ?? 0;
  if (!table || count < 2) return null;
  const encode = series.spec.encode as Record<string, string | undefined>;
  const xField = encode['x'];
  const yField = encode['y'] ?? encode['close'] ?? encode['high'];
  if (!xField || !yField) return null;
  const readX = table.col(xField);
  const readY = table.col(yField);
  const toU = state.isLog ? Math.log10 : (v: number) => v;
  const lo = toU(state.fullMin);
  const extent = toU(state.fullMax) - lo;
  if (!(extent > 0)) return null;

  const samples = Math.min(count, MAX_SPARKLINE_SAMPLES);
  const pts: Array<[number, number]> = [];
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let s = 0; s < samples; s++) {
    const i = Math.round((s * (count - 1)) / (samples - 1));
    const rawX = readX(i);
    const rawY = readY(i);
    const xv = rawX instanceof Date ? rawX.getTime() : typeof rawX === 'number' ? rawX : Number.NaN;
    if (!Number.isFinite(xv) || typeof rawY !== 'number' || !Number.isFinite(rawY)) continue;
    if (state.isLog && xv <= 0) continue;
    const fx = Math.max(0, Math.min(1, (toU(xv) - lo) / extent));
    pts.push([fx, rawY]);
    if (rawY < yMin) yMin = rawY;
    if (rawY > yMax) yMax = rawY;
  }
  if (pts.length < 2) return null;
  const innerX = slider.x + 2;
  const innerW = Math.max(0, slider.width - 4);
  const innerTop = slider.y + 4;
  const innerH = Math.max(0, slider.height - 8);
  const ySpan = yMax - yMin;
  return pts
    .map(([fx, yv], idx) => {
      const px = round2(innerX + fx * innerW);
      const fy = ySpan > 0 ? (yv - yMin) / ySpan : 0.5;
      const py = round2(innerTop + (1 - fy) * innerH);
      return `${idx ? 'L' : 'M'}${px} ${py}`;
    })
    .join('');
}

/** Builds pure Scene IR nodes for the data zoom overview track, window, and handles. */
export function buildSliderNodes(
  ticks: typeof resolveAxisTicks,
  options: CanonicalOptions,
  data: DataEngineResult,
  layout: ChartLayout,
  theme: ResolvedTheme,
  fullAxes: CanonicalOptions['axes'],
  currentAxes: CanonicalOptions['axes'],
  hidden?: ReadonlySet<string>,
): readonly SceneNode[] {
  const slider = layout.slider;
  if (!slider || slider.width <= 0 || slider.height <= 0) return [];
  const state = resolveSliderState(ticks, options, data, layout, fullAxes, currentAxes);
  if (!state) return [];

  const { x, y, width, height } = slider;
  const winLeft = x + state.startFrac * width;
  const winRight = x + state.endFrac * width;
  const border = theme.tokens['border'] ?? '#cbd5e1';
  const accent = theme.tokens['accent-1'] ?? theme.palette[0] ?? '#2563eb';
  const nodes: SceneNode[] = [
    {
      kind: 'rect',
      x: round2(x),
      y: round2(y),
      width: round2(width),
      height: round2(height),
      radius: 4,
      style: { fill: theme.background, stroke: border, strokeWidth: 1 },
    },
  ];

  const spark = buildSparklinePath(state, slider, options, data, hidden);
  if (spark) {
    nodes.push({
      kind: 'path',
      d: spark,
      style: { stroke: accent, strokeWidth: 1, opacity: 0.45 },
    });
  }

  if (winLeft > x) {
    nodes.push({
      kind: 'rect',
      x: round2(x),
      y: round2(y),
      width: round2(winLeft - x),
      height: round2(height),
      style: { fill: border, opacity: 0.35 },
    });
  }
  if (x + width > winRight) {
    nodes.push({
      kind: 'rect',
      x: round2(winRight),
      y: round2(y),
      width: round2(x + width - winRight),
      height: round2(height),
      style: { fill: border, opacity: 0.35 },
    });
  }

  nodes.push({
    kind: 'rect',
    x: round2(winLeft),
    y: round2(y),
    width: round2(Math.max(0, winRight - winLeft)),
    height: round2(height),
    style: { fill: accent, opacity: 0.14, stroke: accent, strokeWidth: 1 },
  });

  const handleH = Math.max(8, height - 4);
  const handleY = y + (height - handleH) / 2;
  for (const edge of [winLeft, winRight]) {
    const hx = Math.max(x, Math.min(x + width - HANDLE_W, edge - HANDLE_W / 2));
    const gx = hx + HANDLE_W / 2;
    nodes.push(
      {
        kind: 'rect',
        x: round2(hx),
        y: round2(handleY),
        width: HANDLE_W,
        height: round2(handleH),
        radius: 3,
        style: { fill: theme.background, stroke: accent, strokeWidth: 1.5 },
      },
      {
        kind: 'path',
        d: `M${round2(gx)} ${round2(handleY + 4)}V${round2(handleY + handleH - 4)}`,
        style: { stroke: accent, strokeWidth: 1 },
      },
    );
  }
  return nodes;
}

/** Hit-tests pointer `(x, y)` against slider handles, active window, or track. */
export function hitTestSlider(
  slider: Rect,
  state: SliderState,
  x: number,
  y: number,
): SliderPart | null {
  if (
    slider.width <= 0 ||
    slider.height <= 0 ||
    y < slider.y - VERT_HIT_PAD ||
    y > slider.y + slider.height + VERT_HIT_PAD
  ) {
    return null;
  }
  const winLeft = slider.x + state.startFrac * slider.width;
  const winRight = slider.x + state.endFrac * slider.width;
  const dl = Math.abs(x - winLeft);
  const dr = Math.abs(x - winRight);
  if (dl <= HANDLE_HIT_PAD || dr <= HANDLE_HIT_PAD) {
    return dl <= dr ? 'left' : 'right';
  }
  if (x >= winLeft && x <= winRight) return 'window';
  if (x >= slider.x && x <= slider.x + slider.width) return 'track';
  return null;
}

/** Computes the next axis zoom range for a slider drag or track click. */
export function sliderDragRange(
  state: SliderState,
  part: SliderPart,
  startX: number,
  curX: number,
  slider: Rect,
): ZoomRanges | null {
  if (slider.width <= 0) return null;
  const delta = (curX - startX) / slider.width;
  let start = state.startFrac;
  let end = state.endFrac;
  const span = end - start;
  if (part === 'left') {
    start = Math.max(0, Math.min(end - MIN_SPAN, start + delta));
  } else if (part === 'right') {
    end = Math.min(1, Math.max(start + MIN_SPAN, end + delta));
  } else if (part === 'window') {
    start = Math.max(0, Math.min(1 - span, start + delta));
    end = start + span;
  } else {
    const center = Math.max(0, Math.min(1, (curX - slider.x) / slider.width));
    start = Math.max(0, Math.min(1 - span, center - span / 2));
    end = start + span;
  }
  const toU = state.isLog ? Math.log10 : (v: number) => v;
  const lo = toU(state.fullMin);
  const extent = toU(state.fullMax) - lo;
  const decode = (frac: number): number | Date => {
    const u = lo + frac * extent;
    const v = state.isLog ? 10 ** u : u;
    return state.isTime ? new Date(Math.round(v)) : v;
  };
  return { [state.axisId]: [decode(start), decode(end)] };
}
