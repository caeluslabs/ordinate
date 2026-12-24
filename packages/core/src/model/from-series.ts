import type { GeoProjection, StepPosition } from '../api/ordinate-api.js';
import { normalizerOf } from '../normalize/normalize.js';
import type { Composition } from './composition.js';

type AnyRow = Record<string, unknown>;

interface CartesianEncode {
  x: string;
  y: string;
  color?: string;
}

/** A validated series, after shorthand and positional data were normalized to named fields. */
export type SeriesSpec =
  | {
      type: 'treemap' | 'sunburst' | 'sankey';
      encode: CartesianEncode;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'tree';
      encode: CartesianEncode;
      layout?: 'horizontal' | 'vertical';
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'heatmap';
      encode: CartesianEncode & { color: string };
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'radar';
      encode: CartesianEncode;
      area?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'scatter';
      encode: CartesianEncode & { size?: string };
      stack?: never;
      stackMode?: never;
    }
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
    }
  | {
      type: 'histogram';
      encode: { x: string; x2: string; y: string };
      valueField: string;
      bins?: number | readonly number[];
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'rangeBar';
      encode: { x: string; y: string; x2?: string; y2?: string; color?: string };
      orientation?: 'vertical' | 'horizontal';
      grouped?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'rangeArea';
      encode: { x: string; y: string; y2: string };
      smooth?: boolean | number;
      step?: StepPosition;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'candlestick';
      encode: { x: string; y: string; open: string; high: string; low: string; close: string };
      grouped?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'waterfall';
      encode: { x: string; y: string; x2?: string; y2?: string; delta: string; total: string };
      orientation?: 'vertical' | 'horizontal';
      grouped?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'boxplot';
      encode: {
        x: string;
        y: string;
        min: string;
        q1: string;
        median: string;
        q3: string;
        max: string;
        low: string;
        high: string;
        outliers?: string;
      };
      orientation?: 'vertical' | 'horizontal';
      grouped?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'gauge';
      encode: { x: string; y: string };
      min: number;
      max: number;
      startAngle: number;
      endAngle: number;
      innerRadius: number | `${number}%`;
      outerRadius: number | `${number}%`;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'funnel';
      encode: { name: string; value: string; color?: string };
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'polarBar';
      encode: { name: string; value: string; color?: string };
      innerRadius?: number | `${number}%`;
      outerRadius?: number | `${number}%`;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'map';
      encode: { x: string; y: string; color: string };
      projection?: GeoProjection;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'bullet';
      encode: { x: string; y: string };
      orientation?: 'horizontal' | 'vertical';
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'calendar';
      encode: { x: string; y: string; color: string };
      year?: number;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'gantt';
      encode: { x: string; y: string };
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'errorBar';
      encode: { x: string; y: string; low: string; high: string };
      orientation?: 'vertical' | 'horizontal';
      grouped?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'violin';
      encode: { x: string; y: string };
      orientation?: 'vertical' | 'horizontal';
      bandwidth?: number;
      grouped?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'density';
      encode: { x: string; y: string };
      bandwidth?: number;
      area?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'dumbbell';
      encode: { x: string; y: string; start: string; end: string };
      orientation?: 'horizontal' | 'vertical';
      grouped?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'parallel';
      encode: { x: string; y: string };
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'hexbin';
      encode: { x: string; y: string };
      radius?: number;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'pack';
      encode: CartesianEncode;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'icicle';
      encode: CartesianEncode;
      layout?: 'horizontal' | 'vertical';
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'network';
      encode: CartesianEncode;
      layout?: 'force' | 'circular';
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'chord';
      encode: CartesianEncode;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'timeline';
      encode: CartesianEncode;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'radialBar';
      encode: { name: string; value: string; color?: string };
      max?: number;
      startAngle?: number;
      endAngle?: number;
      innerRadius?: number | `${number}%`;
      outerRadius?: number | `${number}%`;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'waffle';
      encode: { name: string; value: string; color?: string };
      rows?: number;
      columns?: number;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'ohlc';
      encode: { x: string; y: string; open: string; high: string; low: string; close: string };
      grouped?: boolean;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'streamgraph';
      encode: CartesianEncode;
      offset?: 'wiggle' | 'silhouette' | 'expand';
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'marimekko';
      encode: CartesianEncode;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'contour';
      encode: { x: string; y: string };
      levels?: number;
      bandwidth?: number;
      stack?: never;
      stackMode?: never;
    }
  | {
      type: 'venn';
      encode: CartesianEncode;
      stack?: never;
      stackMode?: never;
    };

/**
 * The mapping from public series options to compositions. This is the one place that says
 * how each series maps to marks; new chart types arrive as new recipes here.
 */
export function compose(spec: SeriesSpec): Composition<AnyRow> {
  if (spec.type === 'map') {
    return {
      coordinate: {
        type: 'geo',
        ...(spec.projection !== undefined && { projection: spec.projection }),
      },
      marks: [{ type: 'area', encode: { ...spec.encode } }],
    };
  }
  return normalizerOf(spec.type).compose(spec);
}
