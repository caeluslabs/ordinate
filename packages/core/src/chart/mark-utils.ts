import type { DataRow } from '../data/types.js';
import type { SeriesSpec } from '../model/from-series.js';
import type { NormalizedSeries } from '../normalize/types.js';
import type { ArcNode, CircleNode, NodeRef, RectNode, SceneNode } from '../scene/types.js';

export const refKey = (seriesId: string, dataIndex: number): string => `${seriesId}:${dataIndex}`;

export function seriesLabel(s: NormalizedSeries): string {
  return s.name ?? (s.explicitId ? s.id : '');
}

/** Numeric value reported for the same datum in pointer events and tooltip contexts. */
export function datumValue(spec: SeriesSpec, row: DataRow): number | null {
  const value =
    spec.type === 'pie'
      ? row[spec.encode.value]
      : spec.type === 'bar' && spec.orientation === 'horizontal'
        ? row[spec.encode.x]
        : row[spec.encode.y];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Visit only referenced datum marks, in scene traversal order. */
export function visitDatumMarks(
  node: SceneNode,
  visit: (node: RectNode | CircleNode | ArcNode, ref: NodeRef) => void,
): void {
  if (node.kind === 'group') {
    for (const child of node.children) visitDatumMarks(child, visit);
  } else if (node.ref && (node.kind === 'rect' || node.kind === 'circle' || node.kind === 'arc')) {
    visit(node, node.ref);
  }
}
