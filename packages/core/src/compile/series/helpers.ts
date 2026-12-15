import type { BarStyle, GraphicStyle, LineStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { Adjustment, Composition } from '../../model/composition.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { AnyRow } from '../../normalize/types.js';
import {
  BASE_STYLE_SCHEMA,
  checkSchema,
  checkStyleOption,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  vNum0,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneStyle, TextNode } from '../../scene/types.js';
import type { TextMeasurer } from '../../text/measurer.js';
import { resolveStyleColors, type SeriesCompilerContext } from '../series-compiler.js';

export const TAU = Math.PI * 2;
export const CART_ENCODE_KEYS = /* @__PURE__ */ words('x y color');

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

export function checkBarPieStyle(value: unknown, path: string): BarStyle {
  return checkSchema(value, BAR_PIE_STYLE_SCHEMA, 'style property', path) as BarStyle;
}

export function checkLineStyle(value: unknown, path: string): LineStyle {
  if (isPlainObject(value) && value['fill'] !== undefined) {
    invalidOption("Use 'area.style.fill' for lines", joinPath(path, 'fill'));
  }
  return checkSchema(value, BASE_STYLE_SCHEMA, 'style property', path) as LineStyle;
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
