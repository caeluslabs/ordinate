import type { BarStyle, GraphicStyle, LineStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { Adjustment, Composition, Coordinate } from '../../model/composition.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { AnyRow } from '../../normalize/types.js';
import {
  BASE_STYLE_SCHEMA,
  checkNumber,
  defined,
  styleValidator,
  checkStyleOption,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  vNum0,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import { parseColor } from '../../theme/parse-color.js';
import type { SceneNode, SceneStyle, TextNode } from '../../scene/types.js';
import type { TextMeasurer } from '../../text/measurer.js';
import type { LinearScale } from '../../scales/linear.js';
import type { SeriesSpec } from '../../model/from-series.js';
import {
  resolveStyleColors,
  round,
  type BuiltAxisScale,
  type SeriesCompiler,
  type SeriesCompilerResult,
  type SeriesCompilerContext,
} from '../series-compiler.js';

export const TAU = Math.PI * 2;
export const CART_ENCODE_KEYS = /* @__PURE__ */ words('x y color');
const PERCENT_RE = /^(\d+(?:\.\d+)?)%$/;

export function parseRadius(
  value: unknown,
  path: string,
): readonly [number | `${number}%`, boolean, number] {
  if (typeof value === 'number') return [checkNumber(value, path, 0), false, value];
  const match = typeof value === 'string' ? PERCENT_RE.exec(value) : null;
  if (match?.[1] !== undefined) {
    const pct = Number(match[1]);
    if (pct >= 0 && pct <= 100) return [value as `${number}%`, true, pct];
  }
  invalidOption('Expected a non-negative number or percentage (0%-100%)', path);
}

export function resolveRadiusPx(
  spec: number | `${number}%` | undefined,
  maxR: number,
  fallback: number,
): number {
  if (spec === undefined) return fallback;
  if (typeof spec === 'number') return Math.min(maxR, Math.max(0, spec));
  return (parseFloat(spec) / 100) * maxR;
}

export function polarRadii(raw: AnyRow, path: string, gauge = false) {
  const read = (key: string, fallback: string) => {
    const v = gauge ? (raw[key] ?? fallback) : raw[key];
    return v === undefined ? undefined : parseRadius(v, joinPath(path, key));
  };
  const inner = read('innerRadius', '72%'),
    outer = read('outerRadius', '92%');
  if (inner && outer && inner[1] === outer[1] && inner[2] >= outer[2])
    invalidOption('innerRadius must be less than outerRadius', joinPath(path, 'innerRadius'));
  return defined({ innerRadius: inner?.[0], outerRadius: outer?.[0] });
}

/** Center each polar series in its slot and validate mixed pixel/percent radii at layout time. */
export function polarGeometry(
  { plot, series, seriesIndex }: SeriesCompilerContext,
  coord: Extract<Coordinate, { type: 'polar' }>,
  width = plot.width,
  slot = 0,
) {
  const gauge = series.type === 'gauge';
  const maxR = Math.max(0, Math.min(width, plot.height) / 2 - 4);
  const outer = resolveRadiusPx(coord.outerRadius, maxR, gauge ? maxR * 0.92 : maxR);
  const inner = resolveRadiusPx(coord.innerRadius, maxR, gauge ? maxR * 0.72 : 0);
  if (maxR > 0 && inner >= outer)
    invalidOption(
      `Resolved ${series.type} innerRadius must be less than outerRadius`,
      `series[${seriesIndex}].innerRadius`,
    );
  const geometry = {
    cx: round(plot.x + width * (slot + 0.5)),
    cy: round(plot.y + plot.height / 2),
    innerRadius: round(inner),
    outerRadius: round(outer),
  };
  return { geometry, maxR, midR: (geometry.innerRadius + geometry.outerRadius) / 2 };
}

// Clip the baseline to the nearest domain endpoint when zero is off screen.
export function linearBaseline(scale: LinearScale) {
  const [min, max] = scale.domain;
  return scale(Math.min(Math.max(0, min), max));
}

export const cartesianCompose = (
  marks: Composition<AnyRow>['marks'],
  adjustments?: readonly Adjustment<AnyRow>[],
  transpose?: boolean,
): Composition<AnyRow> => ({
  coordinate: transpose ? { type: 'cartesian', transpose: true } : { type: 'cartesian' },
  ...(adjustments?.length && { adjustments }),
  marks,
});

const BAR_PIE_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  borderRadius: vNum0,
};

export const checkBarPieStyle = /* @__PURE__ */ styleValidator<BarStyle>(BAR_PIE_STYLE_SCHEMA);
const checkStroke = /* @__PURE__ */ styleValidator<LineStyle>(BASE_STYLE_SCHEMA);

export function checkLineStyle(value: unknown, path: string): LineStyle {
  if (isPlainObject(value) && value['fill'] !== undefined) {
    invalidOption("Use 'area.style.fill' for lines", joinPath(path, 'fill'));
  }
  return checkStroke(value, path);
}

export function normalizeArea(
  raw: AnyRow,
  path: string,
): { readonly enabled: boolean; readonly style?: GraphicStyle } | undefined {
  if (raw['area'] === undefined) return undefined;
  const parsed = checkStyleOption(raw['area'], 'area', joinPath(path, 'area'));
  return typeof parsed === 'boolean' ? { enabled: parsed } : { enabled: true, ...parsed };
}

export const LABEL_FONT = { family: 'Inter, system-ui, sans-serif', size: 11 } as const;

export function middleTextNode(
  text: string,
  x: number,
  y: number,
  fill: string,
  anchor: 'start' | 'middle' | 'end' = 'middle',
  fontSize: number = LABEL_FONT.size,
): TextNode {
  return {
    kind: 'text',
    text,
    x,
    y,
    anchor,
    baseline: 'middle',
    fontFamily: LABEL_FONT.family,
    fontSize,
    style: { fill },
  };
}

export function truncateLabel(
  text: string,
  maxWidth: number,
  font: { readonly family: string; readonly size: number },
  measurer: TextMeasurer,
): string {
  const width = measurer.measure(text, font).width;
  if (width <= maxWidth) return text;
  const chars = Array.from(text);
  return (
    chars.slice(0, Math.max(0, Math.floor((chars.length * maxWidth) / width) - 1)).join('') + '…'
  );
}

export function profileStyles({
  series: s,
  seriesIndex: idx,
  baseColor,
  theme,
}: SeriesCompilerContext) {
  const line = resolveStyleColors(s.style, theme, `series[${idx}].style`);
  const strokeColor = line.stroke ?? baseColor;
  const area = s.area?.style
    ? resolveStyleColors(s.area.style, theme, `series[${idx}].area.style`)
    : {};
  return {
    strokeColor,
    baseLineStyle: { stroke: strokeColor, strokeWidth: 2, ...line } as SceneStyle,
    baseAreaStyle: { fill: strokeColor, opacity: 0.15, ...area } as SceneStyle,
  };
}

/** Resolve physical axes once and present category/value axes in composition order. */
export function cartesianCompiler<T extends SeriesSpec['type']>(
  type: T,
  draw: (
    ctx: SeriesCompilerContext,
    spec: Extract<SeriesSpec, { type: T }>,
    first: BuiltAxisScale,
    second: BuiltAxisScale,
    horiz: boolean,
  ) => SeriesCompilerResult | undefined,
): SeriesCompiler['compile'] {
  return (ctx) => {
    const { series: s, scales, hidden } = ctx;
    if (s.axis && s.spec.type === type && !hidden?.has(s.id)) {
      const x = scales.get(s.axis.x),
        y = scales.get(s.axis.y);
      if (x && y) {
        const coord = s.composition.coordinate;
        const horiz = coord.type === 'cartesian' && coord.transpose === true;
        const result = draw(
          ctx,
          s.spec as Extract<SeriesSpec, { type: T }>,
          horiz ? y : x,
          horiz ? x : y,
          horiz,
        );
        if (result) return result;
      }
    }
    return { nodes: [], anchors: [] };
  };
}

function colorLum(color: string): number | null {
  const rgba = parseColor(color);
  return rgba ? 0.299 * Number(rgba[0]) + 0.587 * Number(rgba[1]) + 0.114 * Number(rgba[2]) : null;
}

/** True when `color` parses to a dark RGB luminance (< 128). */
export function isDarkBg(color: string): boolean {
  const lum = colorLum(color);
  return lum !== null && lum < 128;
}

/** High-contrast foreground text color (`#0f172a` or `#ffffff`) for a background fill. */
export function contrastText(color: string): string {
  const lum = colorLum(color);
  return lum !== null && lum > 158 ? '#0f172a' : '#ffffff';
}

/** Render a centered horizontal swatch legend along the bottom edge of `plot`. */
export function pushGroupLegend(
  nodes: SceneNode[],
  groups: ReadonlyMap<string, string>,
  plot: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  textColor: string,
  measurer: TextMeasurer,
  show = true,
): void {
  if (!show || !groups.size) return;
  const entries = [...groups.entries()];
  const gap = Math.min(16, Math.max(6, plot.width * 0.03));
  const rawLabels = entries.map(([label]) => label);
  const measureTotal = (labels: readonly string[]) => {
    const widths = labels.map((label) => 14 + measurer.measure(label, LABEL_FONT).width);
    return {
      widths,
      total: widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, labels.length - 1),
    };
  };
  let labels = rawLabels;
  let { widths, total } = measureTotal(labels);
  if (total > plot.width && entries.length > 0) {
    const perLabel = Math.max(
      14,
      (plot.width - gap * Math.max(0, entries.length - 1)) / entries.length - 14,
    );
    labels = rawLabels.map((l) => truncateLabel(l, perLabel, LABEL_FONT, measurer));
    ({ widths, total } = measureTotal(labels));
  }
  let lx = round(Math.max(plot.x, plot.x + (plot.width - total) / 2));
  const ly = round(plot.y + plot.height - 10);
  entries.forEach(([, col], idx) => {
    nodes.push(
      {
        kind: 'rect',
        x: lx,
        y: ly - 5,
        width: 10,
        height: 10,
        radius: 2,
        style: { fill: col },
      },
      middleTextNode(labels[idx]!, lx + 14, ly, textColor, 'start'),
    );
    lx = round(lx + widths[idx]! + gap);
  });
}
