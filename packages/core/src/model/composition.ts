/**
 * Internal composition grammar (not public API).
 *
 *   Chart = Marks + Coordinates + Encodings + Transforms + Layout + Styles + Components
 *
 * Public options (see ../api) normalize into a `Composition`.
 * Chart types are compositions, never classes. See docs/design/architecture.md.
 *
 * Two kinds of "transform", deliberately separate:
 *  - `DataTransform`: row -> row, runs in the data engine, before scales.
 *  - `Adjustment`: stack, dodge. Position adjustments, run in the geometry stage, after scales.
 */
import type {
  BarStyle,
  Field,
  GeoProjection,
  GraphicStyle,
  LineStyle,
  PieStyle,
} from '../api/ordinate-api.js';

export type MarkType = 'rect' | 'line' | 'area' | 'arc' | 'point' | 'text';

interface CommonChannels<Row> {
  color?: Field<Row>;
  opacity?: Field<Row>;
  group?: Field<Row>;
}
export interface RectEncoding<Row> extends CommonChannels<Row> {
  x: Field<Row>;
  y: Field<Row>;
  x2?: Field<Row>;
  y2?: Field<Row>;
}
export interface LineEncoding<Row> extends CommonChannels<Row> {
  x: Field<Row>;
  y: Field<Row>;
}
export interface AreaEncoding<Row> extends CommonChannels<Row> {
  x: Field<Row>;
  y: Field<Row>;
  /** Baseline; defaults to zero. */
  y2?: Field<Row>;
}
export interface ArcEncoding<Row> extends CommonChannels<Row> {
  /** Value that becomes the angular extent (via polar percent stack adjustment). */
  angle: Field<Row>;
  radius?: Field<Row>;
}
export interface PointEncoding<Row> extends CommonChannels<Row> {
  x: Field<Row>;
  y: Field<Row>;
  size?: Field<Row>;
  shape?: Field<Row>;
}
export interface TextEncoding<Row> extends CommonChannels<Row> {
  x: Field<Row>;
  y: Field<Row>;
  text: Field<Row>;
}

/** Interpolation is a property of line/area geometry, not a data transform. */
export type Curve =
  | 'linear'
  | 'monotone'
  | 'step'
  | 'stepBefore'
  | 'stepAfter'
  | { readonly type: 'bezier'; readonly smoothing: number };

/** Discriminated by `type`, so each mark only accepts its own channels and options. */
export type Mark<Row> =
  | { type: 'rect'; encode: RectEncoding<Row>; style?: BarStyle }
  | { type: 'line'; encode: LineEncoding<Row>; style?: LineStyle; curve?: Curve }
  | { type: 'area'; encode: AreaEncoding<Row>; style?: GraphicStyle; curve?: Curve }
  | { type: 'arc'; encode: ArcEncoding<Row>; style?: PieStyle }
  | { type: 'point'; encode: PointEncoding<Row>; style?: GraphicStyle }
  | { type: 'text'; encode: TextEncoding<Row>; style?: GraphicStyle };

export type MarkOf<T extends MarkType, Row> = Extract<Mark<Row>, { type: T }>;

/**
 * `transpose` means the category axis is vertical (horizontal bars). Encoding channels stay
 * physical: `x` is always the horizontal channel.
 * Further systems (geo, calendar, parallel, ternary...) extend this union when they
 * ship, each with a composition recipe.
 */
export type Coordinate =
  | { type: 'radar' }
  | { type: 'calendar' }
  | { type: 'parallel' }
  | { type: 'geo'; projection?: GeoProjection }
  | { type: 'cartesian'; transpose?: boolean }
  | {
      type: 'polar';
      innerRadius?: number | `${number}%`;
      outerRadius?: number | `${number}%`;
      startAngle?: number;
      endAngle?: number;
      /** Connect last point to first (radar). */
      closed?: boolean;
    };

/** Row -> row operations. Dataset-level ones (filter, aggregate, ...) are deferred post-0.1.0. */
export type DataTransform<Row> =
  | { type: 'sort'; by: Field<Row>; order?: 'asc' | 'desc' }
  | { type: 'bin'; field: Field<Row>; thresholds?: number | readonly number[] }
  | { type: 'normalize'; field: Field<Row>; groupBy?: Field<Row> }
  | { type: 'cumulative'; field: Field<Row> };

/**
 * Position adjustments. `stack` with mode 'percent' normalizes each group to 100%; in a polar
 * coordinate the same stack becomes the angular layout of a pie.
 */
export type Adjustment<Row> =
  | { type: 'stack'; groupBy?: Field<Row>; mode?: 'normal' | 'percent' }
  | { type: 'dodge'; padding?: number };

export interface Composition<Row> {
  coordinate: Coordinate;
  transforms?: readonly DataTransform<Row>[];
  adjustments?: readonly Adjustment<Row>[];
  marks: readonly [Mark<Row>, ...Mark<Row>[]];
}
