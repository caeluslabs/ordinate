import type { StepPosition } from '../api/ordinate-api.js';
import type { Adjustment, Composition, Mark } from './composition.js';
import { resolveCurve } from './curve.js';

type AnyRow = Record<string, unknown>;

interface CartesianEncode {
  x: string;
  y: string;
  color?: string;
}

/** A validated series, after shorthand and positional data were normalized to named fields. */
export type SeriesSpec =
  | {
      type: 'bar';
      encode: CartesianEncode;
      orientation?: 'vertical' | 'horizontal';
      stack?: string;
      stackMode?: 'normal' | 'percent';
      /** True when other unstacked bar series share the axis. */
      grouped?: boolean;
    }
  | {
      type: 'line';
      encode: CartesianEncode;
      smooth?: boolean | number;
      step?: StepPosition;
      area?: boolean;
      stack?: string;
      stackMode?: 'normal' | 'percent';
    }
  | {
      type: 'pie';
      encode: { name: string; value: string; color?: string };
      innerRadius?: number | `${number}%`;
      outerRadius?: number | `${number}%`;
    };

const withColor = (encode: CartesianEncode, base: { x: string; y: string }) =>
  encode.color === undefined ? base : { ...base, color: encode.color };

/**
 * The mapping from public series options to compositions. This is the one place that says
 * what `bar`, `line` and `pie` *are*; new chart types arrive as new recipes here.
 */
export function compose(spec: SeriesSpec): Composition<AnyRow> {
  switch (spec.type) {
    case 'bar': {
      const horizontal = spec.orientation === 'horizontal';
      const categoryField = horizontal ? spec.encode.y : spec.encode.x;
      const adjustments: Adjustment<AnyRow>[] = spec.stack
        ? [{ type: 'stack', groupBy: categoryField, mode: spec.stackMode ?? 'normal' }]
        : spec.grouped
          ? [{ type: 'dodge' }]
          : [];
      return {
        coordinate: horizontal ? { type: 'cartesian', transpose: true } : { type: 'cartesian' },
        ...(adjustments.length > 0 && { adjustments }),
        marks: [
          { type: 'rect', encode: withColor(spec.encode, { x: spec.encode.x, y: spec.encode.y }) },
        ],
      };
    }
    case 'line': {
      const curve = resolveCurve({ smooth: spec.smooth, step: spec.step });
      const encode = withColor(spec.encode, { x: spec.encode.x, y: spec.encode.y });
      const line: Mark<AnyRow> = { type: 'line', encode, curve };
      const marks: [Mark<AnyRow>, ...Mark<AnyRow>[]] = spec.area
        ? [{ type: 'area', encode, curve }, line]
        : [line];
      return {
        coordinate: { type: 'cartesian' },
        ...(spec.stack && {
          adjustments: [
            { type: 'stack', groupBy: spec.encode.x, mode: spec.stackMode ?? 'normal' },
          ] satisfies Adjustment<AnyRow>[],
        }),
        marks,
      };
    }
    case 'pie':
      return {
        coordinate: {
          type: 'polar',
          ...(spec.innerRadius !== undefined && { innerRadius: spec.innerRadius }),
          ...(spec.outerRadius !== undefined && { outerRadius: spec.outerRadius }),
        },
        adjustments: [{ type: 'stack', mode: 'percent' }],
        marks: [
          {
            type: 'arc',
            encode: {
              angle: spec.encode.value,
              group: spec.encode.name,
              color: spec.encode.color ?? spec.encode.name,
            },
          },
        ],
      };
  }
}
