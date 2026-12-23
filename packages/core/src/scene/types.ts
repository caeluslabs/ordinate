import type { Key, ScatterStyle } from '../api/ordinate-api.js';
import type { Rect } from '../layout/types.js';

/**
 * Scene IR: a plain-data, renderer-independent description of what to draw.
 * Canvas, live SVG and the deterministic SVG writer consume the same scene.
 * Colors are already-resolved CSS colors (theme tokens are resolved before this stage).
 * Filled path and arc nodes use the even-odd fill rule in Canvas and SVG.
 * Angles are radians, 0 at 12 o'clock, increasing clockwise.
 */
export interface SceneStyle {
  readonly fill?: string;
  readonly stroke?: string;
  readonly strokeWidth?: number;
  readonly opacity?: number;
  readonly lineDash?: readonly number[];
}

/** Links a drawn node back to data, for hit testing, scoped events, and keyed mark reconciliation. */
export interface NodeRef {
  readonly seriesId: string;
  readonly dataIndex: number;
  /** Stable datum identity when `dataKey` is configured; omitted for positional/unkeyed data. */
  readonly key?: Key;
}

interface NodeBase {
  readonly id?: string;
  readonly style?: SceneStyle;
  readonly ref?: NodeRef;
}

export interface GroupNode extends NodeBase {
  readonly kind: 'group';
  readonly children: readonly SceneNode[];
  /** Bounds in scene coordinates shared by drawing and pointer hits on descendants. */
  readonly clip?: Rect;
}
/** Corner radii: uniform `r` or `[topLeft, topRight, bottomRight, bottomLeft]`. */
export type CornerRadii = number | readonly [number, number, number, number];

export interface RectNode extends NodeBase {
  readonly kind: 'rect';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius?: CornerRadii;
}
export interface CircleNode extends NodeBase {
  readonly kind: 'circle';
  /** Optional marker outline, centered and animated by the same radius. */
  readonly shape?: ScatterStyle['shape'];
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}
export interface PathNode extends NodeBase {
  readonly kind: 'path';
  /** SVG path data. */
  readonly d: string;
  /** Independent axis-aligned M/L segments for direct replay, [x0,y0,x1,y1,...]. */
  readonly segments?: readonly number[] | undefined;
  /** Flat open polyline vertices for direct Canvas replay without Path2D, [x0,y0,x1,y1,...]. */
  readonly points?: readonly number[] | Float64Array | undefined;
  /** Projected polygon rings for pure even-odd hit testing, each [x0,y0,x1,y1,...]. */
  readonly hitPolygons?: readonly (readonly number[])[] | undefined;
}
export interface ArcNode extends NodeBase {
  readonly kind: 'arc';
  readonly cx: number;
  readonly cy: number;
  readonly innerRadius: number;
  readonly outerRadius: number;
  readonly cornerRadius?: number;
  readonly startAngle: number;
  readonly endAngle: number;
}
export interface TextNode extends NodeBase {
  readonly kind: 'text';
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly anchor?: 'start' | 'middle' | 'end';
  readonly baseline?: 'alphabetic' | 'middle' | 'hanging';
  readonly fontSize?: number;
  readonly fontFamily?: string;
  readonly fontWeight?: number | string;
  /** Clockwise rotation around `(x, y)` in radians (`0` = horizontal). */
  readonly rotation?: number;
}

export type SceneNode = GroupNode | RectNode | CircleNode | PathNode | ArcNode | TextNode;

export interface Scene {
  readonly width: number;
  readonly height: number;
  readonly background?: string;
  readonly root: GroupNode;
}
