import type { DataRow } from '../data/types.js';
import type { SeriesSpec } from '../model/from-series.js';
import type { NormalizedSeries } from '../normalize/types.js';
import type { ArcNode, CircleNode, NodeRef, RectNode, SceneNode } from '../scene/types.js';

export const refKey = (seriesId: string, dataIndex: number): string => `${seriesId}:${dataIndex}`;

export function seriesLabel(s: NormalizedSeries): string {
  return s.name ?? (s.explicitId ? s.id : '');
}

const vertical = { cat: 'x', val: 'y' } as const;
const horizontal = { cat: 'y', val: 'x' } as const;

export function channels(spec: SeriesSpec) {
  return spec.type === 'bar' && spec.orientation === 'horizontal' ? horizontal : vertical;
}

export function percentLabel(value: number, total: number): string {
  return `${Number(((value / total) * 100).toFixed(1))}%`;
}

export function sizeLabel(
  field: string | undefined,
  row: DataRow,
  format: (value: unknown, fmt: undefined) => string,
): string {
  return field ? ` · ${field} ${format(row[field], undefined)}` : '';
}

/** Numeric value reported for the same datum in pointer events and tooltip contexts. */
export function datumValue(spec: SeriesSpec, row: DataRow): number | null {
  const value =
    row[
      spec.type === 'pie'
        ? spec.encode.value
        : spec.type === 'heatmap'
          ? spec.encode.color
          : spec.encode[channels(spec).val]
    ];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Visit only referenced datum marks, in scene traversal order. */
export function visitDatumMarks(
  node: SceneNode,
  visit: (node: RectNode | CircleNode | ArcNode, ref: NodeRef, x: number, y: number) => void,
): void {
  if (node.kind === 'group') {
    for (const child of node.children) visitDatumMarks(child, visit);
  } else if (node.ref && (node.kind === 'rect' || node.kind === 'circle' || node.kind === 'arc')) {
    if (node.kind === 'rect')
      visit(node, node.ref, node.x + node.width / 2, node.y + node.height / 2);
    else visit(node, node.ref, node.cx, node.cy);
  }
}
