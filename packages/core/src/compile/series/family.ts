import { labelGrid } from '../label-grid.js';
import { invalidOption } from '../../diagnostics/errors.js';
import {
  checkArray,
  checkObj,
  checkString,
  checkNumber,
  checkPositive,
  joinPath,
} from '../../normalize/validate.js';
import type { Rect } from '../../layout/types.js';
import type { SceneNode } from '../../scene/types.js';
import { resolveStyleColors, type DatumAnchor, type SeriesCompiler } from '../series-compiler.js';
import { LABEL_FONT, middleTextNode, TAU } from './helpers.js';

type Family = 'treemap' | 'sunburst' | 'sankey';
type Vertex = {
  id?: string;
  name: string;
  value: number;
  level: number;
  children: number[];
  links: { target: number; weight: number }[];
};
function vertex(name: string, level = 0): Vertex {
  return { name, level, value: 0, children: [], links: [] };
}

function hierarchy(input: unknown, path: string, rows: Vertex[], raw: unknown[]) {
  // Explicit enter/leave frames preserve preorder identity and compute totals
  // postorder. Keep only the active path in the set so siblings can share data.
  const ancestors = new Set<unknown>();
  type Frame = { source: unknown; path: string; parent?: Vertex; leave?: Vertex };
  const stack: Frame[] = [{ source: input, path }];
  while (stack.length) {
    const { source, path: p, parent, leave } = stack.pop()!;
    if (leave) {
      ancestors.delete(source);
      checkNumber(leave.value, p + '.children');
      if (parent) parent.value += leave.value;
      continue;
    }
    if (ancestors.has(source)) invalidOption('Cyclic hierarchy', p);
    const item = checkObj(source, ['name', 'value', 'children'], 'tree field', p);
    const row = vertex(checkString(item['name'], p + '.name'), parent ? parent.level + 1 : 0);
    parent?.children.push(rows.length);
    rows.push(row);
    raw.push(source);
    if (item['children'] === undefined) {
      row.value = checkNumber(item['value'], p + '.value', 0);
      if (parent) parent.value += row.value;
    } else {
      if (item['value'] !== undefined) invalidOption('Only leaves have values', p + '.value');
      const children = checkArray(item['children'], p + '.children');
      if (!children.length) invalidOption('Expected child nodes', p + '.children');
      ancestors.add(source);
      stack.push({ source, path: p, leave: row, ...(parent && { parent }) });
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push({ source: children[i], path: p + '.children[' + i + ']', parent: row });
      }
    }
  }
}

function graph(input: unknown, path: string, rows: Vertex[], raw: unknown[]) {
  const data = checkObj(input, ['nodes', 'links'], 'graph field', path);
  const ids = new Map<string, number>();
  const read = (key: string) => checkArray(data[key], path + '.' + key);
  const nodes = read('nodes');
  for (let i = 0; i < nodes.length; i++) {
    const p = path + '.nodes[' + i + ']';
    const item = checkObj(nodes[i], ['id', 'name'], 'node field', p);
    const id = checkString(item['id'], p + '.id');
    if (ids.has(id)) invalidOption('Duplicate node ID', p + '.id');
    ids.set(id, i);
    const row = vertex(item['name'] === undefined ? id : checkString(item['name'], p + '.name'));
    row.id = id;
    rows.push(row);
    raw.push(item);
  }
  const degree = new Uint32Array(rows.length),
    incoming = new Float64Array(rows.length);
  const links = read('links');
  for (let i = 0; i < links.length; i++) {
    const p = path + '.links[' + i + ']';
    const link = checkObj(links[i], ['source', 'target', 'value'], 'link field', p);
    const find = (k: string) =>
      ids.get(checkString(link[k], p + '.' + k)) ?? invalidOption('Unknown node', p + '.' + k);
    const source = rows[find('source')]!,
      target = find('target'),
      weight = checkPositive(link['value'], p + '.value');
    source.links.push({ target, weight });
    source.value = checkPositive(source.value + weight, p + '.value');
    incoming[target] = checkPositive(incoming[target]! + weight, p + '.value');
    degree[target]!++;
  }
  // Longest-path layering in topological order. Multiple links retain input order.
  const queue: number[] = [];
  rows.forEach((row, i) => {
    row.value = Math.max(row.value, incoming[i]!);
    if (!row.value)
      invalidOption('Sankey node needs an incoming or outgoing link', path + '.nodes[' + i + ']');
    if (!degree[i]) queue.push(i);
  });
  for (const i of queue) {
    const row = rows[i]!;
    for (const { target } of row.links) {
      const next = rows[target]!;
      next.level = Math.max(next.level, row.level + 1);
      if (!--degree[target]!) queue.push(target);
    }
  }
  if (queue.length !== rows.length) invalidOption('Sankey links must be acyclic', path + '.links');
}

export function familyCompiler(type: Family): SeriesCompiler {
  const radial = type === 'sunburst',
    flow = type === 'sankey';
  return {
    type,
    normalizer: {
      extraKeys: ['color', 'style'],
      exclusiveMessage: 'Cannot mix ' + type + ' with other series',
      initChart({ input, sharedData, tooltip }) {
        if (input['axes'] !== undefined) invalidOption('No axes for ' + type, 'axes');
        if (input['labels'] !== undefined) invalidOption('Use node names', 'labels');
        if (sharedData) invalidOption('Put data on the series', 'data');
        if (tooltip.trigger === 'axis') invalidOption('Use item tooltips', 'tooltip.trigger');
      },
      parseSource({ raw, path }) {
        if (raw['dataKey'] !== undefined)
          invalidOption('Unsupported dataKey', joinPath(path, 'dataKey'));
        const rows: Vertex[] = [],
          rawData: unknown[] = [];
        (flow ? graph : hierarchy)(raw['data'], joinPath(path, 'data'), rows, rawData);
        return {
          source: { kind: 'records', rows, rawData, ...(flow && { dataKey: 'id' }) },
          encode: { x: 'name', y: 'value' },
        };
      },
      compose() {
        const encode = { x: 'name', y: 'value' };
        return radial
          ? {
              coordinate: { type: 'polar' },
              marks: [{ type: 'arc', encode: { angle: 'value', group: 'name' } }],
            }
          : {
              coordinate: { type: 'cartesian' },
              marks: flow
                ? [
                    { type: 'area', encode },
                    { type: 'rect', encode },
                  ]
                : [{ type: 'rect', encode }],
            };
      },
    },
    compile(ctx) {
      const { series, table, theme, states, nodeRef, paletteColor, seriesIndex } = ctx;
      const nodes: SceneNode[] = [],
        anchors: DatumAnchor[] = [],
        texts: SceneNode[] = [];
      if (
        ctx.hidden?.has(series.id) ||
        !table.rows.length ||
        ctx.plot.width <= 0 ||
        ctx.plot.height <= 0
      )
        return { nodes, anchors };
      const rows = table.rows as readonly Vertex[];
      const width = ctx.plot.width / ctx.stackContext.series.length;
      const plot = { ...ctx.plot, width, x: ctx.plot.x + width * seriesIndex };
      const style = resolveStyleColors(series.style, theme, 'series[' + seriesIndex + '].style');
      const color = (i: number) => style.fill ?? (series.color ? ctx.baseColor : paletteColor(i));
      const occupied = radial ? labelGrid(plot, 4) : undefined;
      const mark = (
        i: number,
        x: number,
        y: number,
        fill: string,
        space: number,
        h: number,
        mid?: number,
      ) => {
        const row = rows[i]!;
        anchors.push({
          x,
          y,
          seriesId: series.id,
          dataIndex: i,
          key: table.keyed ? table.keys[i]! : i,
          value: row.value,
          kind: radial ? 'arc' : 'rect',
          color: fill,
        });
        if (h < 18 || space < 12) return;
        const labelWidth = ctx.measurer.measure(row.name, LABEL_FONT).width + 6;
        if (occupied && mid !== undefined) {
          // Keep at least half the label within the available span. If the
          // center is crowded, try farther out along the same bisector.
          if (labelWidth / 2 > space) return;
          const fits = () =>
            Math.abs(x - plot.x - width / 2) + labelWidth / 2 <= width / 2 &&
            occupied.reserve(x, y, labelWidth);
          if (!fits()) {
            const shift = Math.min(h / 4, h / 2 - 9);
            x += Math.sin(mid) * shift;
            y -= Math.cos(mid) * shift;
            if (!fits()) return;
          }
        } else if (labelWidth > space) return;

        texts.push(
          {
            kind: 'rect',
            x: x - labelWidth / 2,
            y: y - 8,
            width: labelWidth,
            height: 16,
            radius: 3,
            style: { fill: theme.background, opacity: 0.92 },
          },
          middleTextNode(row.name, x, y, theme.tokens['text']!),
        );
      };
      let depth = 0;
      for (const row of rows) depth = Math.max(depth, row.level);
      if (flow) {
        const columns: number[][] = Array.from({ length: depth + 1 }, () => []);
        // Divide before summing or multiplying. Column totals can overflow even
        // when each individual node is finite, and subnormal weights are legal.
        let largest = 0,
          longest = 0;
        rows.forEach((r, i) => {
          largest = Math.max(largest, r.value);
          longest = Math.max(longest, columns[r.level]!.push(i));
        });
        const padding = Math.min(12, plot.height / (2 * longest));
        const sums = columns.map((col) =>
          col.reduce((sum, i) => sum + rows[i]!.value / largest, 0),
        );
        let unit = plot.height;
        for (const [level, col] of columns.entries()) {
          if (sums[level])
            unit = Math.min(unit, (plot.height - padding * (col.length - 1)) / sums[level]!);
        }
        const w = Math.min(16, width / columns.length / 3);
        const positions: Rect[] = [];
        for (const [level, col] of columns.entries()) {
          let y = plot.y + (plot.height - padding * (col.length - 1) - unit * sums[level]!) / 2;
          for (const i of col) {
            const height = (rows[i]!.value / largest) * unit;
            positions[i] = { x: plot.x + (level * (width - w)) / depth, y, width: w, height };
            y += height + padding;
          }
        }
        const offsets = positions.map((p) => p.y);
        rows.forEach((row, i) => {
          const p = positions[i]!;
          let y = p.y;
          for (const { target, weight } of row.links) {
            const x = p.x + w,
              end = positions[target]!.x,
              mid = (end + x) / 2,
              dy = offsets[target]!,
              h = (weight / largest) * unit;
            nodes.push({
              kind: 'path',
              d: `M${x} ${y}C${mid} ${y} ${mid} ${dy} ${end} ${dy}V${dy + h}C${mid} ${dy + h} ${mid} ${y + h} ${x} ${y + h}Z`,
              style: { fill: color(i), opacity: 0.32 },
            });
            y += h;
            offsets[target] = dy + h;
          }
        });
        positions.forEach((p, i) => {
          nodes.push({ kind: 'rect', ...p, ref: nodeRef(i), style: { fill: color(i), ...style } });
          const y = p.y + p.height / 2;
          mark(i, p.x + w / 2, y, color(i), 0, 0);
          const right = rows[i]!.level === depth;
          if (
            p.height >= 14 &&
            ctx.measurer.measure(rows[i]!.name, LABEL_FONT).width + 6 <
              ((width - w) / depth - w) / 2
          )
            texts.push(
              middleTextNode(
                rows[i]!.name,
                p.x + (right ? -4 : w + 4),
                y,
                theme.tokens['text']!,
                right ? 'end' : 'start',
                11,
              ),
            );
        });
      } else {
        const cx = plot.x + width / 2,
          cy = plot.y + plot.height / 2;
        const ring = Math.min(width, plot.height) / 2 / Math.max(1, depth);
        // Parents precede their children in the normalized table. Track the bounds
        // in that same order rather than recursing down potentially deep trees.
        const bounds = [{ box: plot, start: 0, end: TAU, branch: 0 }];
        for (const [i, row] of rows.entries()) {
          if (!row.value) continue;
          const { box, start, end, branch } = bounds[i]!;
          const fill = color(branch);
          if (radial && (i || !depth)) {
            const layer = Math.max(1, row.level);
            const radius = (layer - 0.5) * ring,
              mid = (start + end) / 2;
            nodes.push({
              kind: 'arc',
              cx,
              cy,
              innerRadius: (layer - 1) * ring,
              outerRadius: layer * ring,
              startAngle: start,
              endAngle: end,
              ref: nodeRef(i),
              style: { fill, stroke: theme.background, strokeWidth: 1, ...style },
            });
            const chord = 2 * layer * ring * Math.sin(Math.min(Math.PI, end - start) / 2);
            mark(
              i,
              cx + radius * Math.sin(mid),
              cy - radius * Math.cos(mid),
              fill,
              Math.min(ring, chord),
              ring,
              mid,
            );
          } else if (!row.children.length) {
            nodes.push({
              kind: 'rect',
              ...box,
              ref: nodeRef(i),
              style: { fill, stroke: theme.background, strokeWidth: 1, ...style },
            });
            mark(i, box.x + box.width / 2, box.y + box.height / 2, fill, box.width, box.height);
          }
          let offset = 0;
          for (const [k, j] of row.children.entries()) {
            const next =
              k === row.children.length - 1 ? 1 : Math.min(1, offset + rows[j]!.value / row.value);
            const share = next - offset;
            const child =
              box.width >= box.height
                ? { ...box, x: box.x + box.width * offset, width: box.width * share }
                : { ...box, y: box.y + box.height * offset, height: box.height * share };
            bounds[j] = {
              box: child,
              start: start + offset * (end - start),
              end: start + next * (end - start),
              branch: i ? branch : k,
            };
            offset = next;
          }
        }
      }
      for (const text of texts) nodes.push(text);
      return { nodes, anchors, meta: { seriesId: series.id, type, states } };
    },
  };
}
