import { labelGrid } from '../label-grid.js';
import { invalidOption } from '../../diagnostics/errors.js';
import {
  checkArray,
  checkEnum,
  checkObj,
  checkString,
  checkNumber,
  checkPositive,
  joinPath,
} from '../../normalize/validate.js';
import type { Rect } from '../../layout/types.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  type DatumAnchor,
  type DrillTarget,
  type LinkHitTarget,
  type SeriesCompiler,
} from '../series-compiler.js';
import { LABEL_FONT, middleTextNode, TAU, truncateLabel } from './helpers.js';

type Family = 'treemap' | 'sunburst' | 'sankey' | 'tree';
type Vertex = {
  id?: string;
  name: string;
  value: number;
  level: number;
  parent: number;
  children: number[];
  links: { target: number; weight: number }[];
};
function vertex(name: string, level = 0, parent = -1): Vertex {
  return { name, level, parent, value: 0, children: [], links: [] };
}

function vertexPath(rows: readonly Vertex[], index: number): string[] {
  const path: string[] = [];
  for (let i = index; i > 0; i = rows[i]!.parent) {
    path.push(rows[i]!.name);
  }
  return path.reverse();
}

function resolveDrill(rawRows: readonly unknown[], path: readonly string[]): number {
  const rows = rawRows as readonly Vertex[];
  if (!rows.length) return -1;
  let cur = 0;
  for (const seg of path) {
    const next = rows[cur]!.children.find(
      (j) => rows[j]!.name === seg && rows[j]!.children.length > 0,
    );
    if (next === undefined) return -1;
    cur = next;
  }
  return cur;
}

function hierarchy(input: unknown, path: string, rows: Vertex[], raw: unknown[]) {
  // Explicit enter/leave frames preserve preorder identity and compute totals
  // postorder. Keep only the active path in the set so siblings can share data.
  const ancestors = new Set<unknown>();
  type Frame = { source: unknown; path: string; parent?: number; leave?: Vertex };
  const stack: Frame[] = [{ source: input, path }];
  while (stack.length) {
    const { source, path: p, parent, leave } = stack.pop()!;
    if (leave) {
      ancestors.delete(source);
      checkNumber(leave.value, p + '.children');
      if (parent !== undefined) rows[parent]!.value += leave.value;
      continue;
    }
    if (ancestors.has(source)) invalidOption('Cyclic hierarchy', p);
    const item = checkObj(source, ['name', 'value', 'children'], 'tree field', p);
    const parentRow = parent !== undefined ? rows[parent] : undefined;
    const row = vertex(
      checkString(item['name'], p + '.name'),
      parentRow ? parentRow.level + 1 : 0,
      parent ?? -1,
    );
    const index = rows.length;
    parentRow?.children.push(index);
    rows.push(row);
    raw.push(source);
    if (item['children'] === undefined) {
      row.value = checkNumber(item['value'], p + '.value', 0);
      if (parentRow) parentRow.value += row.value;
    } else {
      if (item['value'] !== undefined) invalidOption('Only leaves have values', p + '.value');
      const children = checkArray(item['children'], p + '.children');
      if (!children.length) invalidOption('Expected child nodes', p + '.children');
      ancestors.add(source);
      stack.push({ source, path: p, leave: row, ...(parent !== undefined && { parent }) });
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push({ source: children[i], path: p + '.children[' + i + ']', parent: index });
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
    flow = type === 'sankey',
    isTree = type === 'tree';
  return {
    type,
    normalizer: {
      extraKeys: isTree ? ['color', 'style', 'layout'] : ['color', 'style'],
      exclusiveMessage: 'Cannot mix ' + type + ' with other series',
      ...(isTree && {
        parseSeries({ raw, path }) {
          const layout =
            raw['layout'] === undefined
              ? 'horizontal'
              : checkEnum(
                  raw['layout'],
                  ['horizontal', 'vertical'],
                  'layout',
                  joinPath(path, 'layout'),
                );
          return { specFields: { layout } };
        },
      }),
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
          : isTree
            ? {
                coordinate: { type: 'cartesian' },
                marks: [
                  { type: 'line', encode },
                  { type: 'point', encode },
                ],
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
    ...(!flow &&
      !isTree && {
        resolveDrill,
        nextDrill(rawRows: readonly unknown[], currentIndex: number, clickedIndex: number) {
          const rows = rawRows as readonly Vertex[];
          if (
            currentIndex < 0 ||
            currentIndex >= rows.length ||
            clickedIndex < 0 ||
            clickedIndex >= rows.length ||
            clickedIndex === currentIndex
          )
            return null;
          if (radial) {
            if (!rows[clickedIndex]!.children.length) return null;
            let p = rows[clickedIndex]!.parent;
            while (p !== -1 && p !== currentIndex) p = rows[p]!.parent;
            return p === currentIndex ? vertexPath(rows, clickedIndex) : null;
          }
          let node = clickedIndex;
          while (node !== -1 && rows[node]!.parent !== currentIndex) node = rows[node]!.parent;
          return node !== -1 && rows[node]!.children.length > 0 ? vertexPath(rows, node) : null;
        },
      }),
    compile(ctx) {
      const { series, table, theme, states, nodeRef, paletteColor, seriesIndex } = ctx;
      const nodes: SceneNode[] = [],
        anchors: DatumAnchor[] = [],
        texts: SceneNode[] = [],
        drillTargets: DrillTarget[] = [],
        linkTargets: LinkHitTarget[] = [],
        sankeyLinks: { source: number; target: number }[] = [];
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
      const drillEnabled = !flow && !isTree && !!series.drilldown;
      const resolvedRoot =
        drillEnabled && ctx.drillPath?.length ? resolveDrill(rows, ctx.drillPath) : 0;
      const activeRoot = resolvedRoot >= 0 ? resolvedRoot : 0;
      const barHeight = activeRoot > 0 && plot.height > 40 ? 24 : 0;
      const subPlot =
        barHeight > 0 ? { ...plot, y: plot.y + barHeight, height: plot.height - barHeight } : plot;
      const occupied = radial ? labelGrid(subPlot, 4) : undefined;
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
            Math.abs(x - subPlot.x - width / 2) + labelWidth / 2 <= width / 2 &&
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
      if (isTree) {
        const vertical = series.spec.type === 'tree' && series.spec.layout === 'vertical';
        const leaves: number[] = [];
        const slot = new Float64Array(rows.length);
        const branch = new Int32Array(rows.length);
        rows.forEach((r, i) => {
          if (!r.children.length) leaves.push(i);
          if (r.parent === 0) branch[i] = i;
          else if (r.parent > 0) branch[i] = branch[r.parent]!;
        });
        const leafCount = Math.max(1, leaves.length);
        leaves.forEach((idx, k) => {
          slot[idx] = leafCount === 1 ? 0.5 : k / (leafCount - 1);
        });
        for (let i = rows.length - 1; i >= 0; i--) {
          const ch = rows[i]!.children;
          if (ch.length) slot[i] = (slot[ch[0]!]! + slot[ch[ch.length - 1]!]!) / 2;
        }
        const rootW = ctx.measurer.measure(rows[0]!.name, LABEL_FONT).width;
        let maxLeafW = 0;
        for (const li of leaves) {
          maxLeafW = Math.max(maxLeafW, ctx.measurer.measure(rows[li]!.name, LABEL_FONT).width);
        }
        const padL = vertical ? 24 : Math.min(86, rootW + 16);
        const padR = vertical ? 24 : Math.min(110, maxLeafW + 18);
        const padT = vertical ? 26 : 18;
        const padB = vertical ? 26 : 18;
        const spanW = Math.max(1, plot.width - padL - padR);
        const spanH = Math.max(1, plot.height - padT - padB);
        const pos = rows.map((r, i) => {
          const dt = depth === 0 ? 0.5 : r.level / depth;
          const bt = slot[i]!;
          return vertical
            ? ([plot.x + padL + bt * spanW, plot.y + padT + dt * spanH] as const)
            : ([plot.x + padL + dt * spanW, plot.y + padT + bt * spanH] as const);
        });
        const maxVal = Math.max(1, rows[0]!.value);
        const baseR = Math.max(3.5, Math.min(6, (vertical ? spanW : spanH) / (leafCount * 4)));
        const branchIndex = new Map<number, number>();
        rows[0]!.children.forEach((ci, k) => branchIndex.set(ci, k));
        const strokeEdge = theme.tokens['border'] ?? '#cbd5e1';

        for (let i = 1; i < rows.length; i++) {
          const p = rows[i]!.parent;
          const [px, py] = pos[p]!;
          const [cx, cy] = pos[i]!;
          const d = vertical
            ? `M ${px} ${py} C ${px} ${(py + cy) / 2} ${cx} ${(py + cy) / 2} ${cx} ${cy}`
            : `M ${px} ${py} C ${(px + cx) / 2} ${py} ${(px + cx) / 2} ${cy} ${cx} ${cy}`;
          nodes.push({ kind: 'path', d, style: { stroke: strokeEdge, strokeWidth: 1.5 } });
        }

        const labelBox = labelGrid(plot, 4);
        rows.forEach((row, i) => {
          const [nx, ny] = pos[i]!;
          const r = Number(
            (baseR * (0.75 + 0.55 * Math.sqrt(Math.max(0, row.value) / maxVal))).toFixed(2),
          );
          const bi = i === 0 ? 0 : (branchIndex.get(branch[i]!) ?? 0);
          const fill = color(bi);
          nodes.push({
            kind: 'circle',
            id: `node-${i}`,
            cx: nx,
            cy: ny,
            r,
            ref: nodeRef(i),
            style: { fill, stroke: theme.background, strokeWidth: 1.5, ...style },
          });
          anchors.push({
            x: nx,
            y: ny,
            seriesId: series.id,
            dataIndex: i,
            key: i,
            value: row.value,
            kind: 'circle',
            color: fill,
          });
          const isLeaf = !row.children.length;
          const align: 'start' | 'middle' | 'end' = vertical
            ? 'middle'
            : i === 0
              ? 'end'
              : isLeaf
                ? 'start'
                : 'middle';
          const lx = vertical ? nx : i === 0 ? nx - r - 6 : isLeaf ? nx + r + 6 : nx;
          const ly = vertical
            ? isLeaf
              ? ny + r + 11
              : ny - r - 9
            : i === 0 || isLeaf
              ? ny
              : ny - r - 9;
          const maxW = vertical
            ? Math.max(48, spanW / Math.max(2, leafCount * 0.6))
            : isLeaf
              ? padR - 6
              : padL + 20;
          const txt = truncateLabel(row.name, maxW, LABEL_FONT, ctx.measurer);
          const tw = ctx.measurer.measure(txt, LABEL_FONT).width + 4;
          const rx = align === 'start' ? lx + tw / 2 : align === 'end' ? lx - tw / 2 : lx;
          if (txt && labelBox.reserve(rx, ly, tw)) {
            texts.push(middleTextNode(txt, lx, ly, theme.tokens['text'] ?? '#0f172a', align));
          }
        });
      } else if (flow) {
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
            const rawX = plot.x + (level * (width - w)) / depth;
            const drag = ctx.nodeOffsets?.get(i);
            const px = drag ? Math.max(plot.x, Math.min(plot.x + width - w, rawX + drag[0])) : rawX;
            const py = drag
              ? Math.max(plot.y, Math.min(plot.y + plot.height - height, y + drag[1]))
              : y;
            positions[i] = { x: px, y: py, width: w, height };
            y += height + padding;
          }
        }
        const offsets = positions.map((p) => p.y);
        let linkIndex = 0;
        rows.forEach((row, i) => {
          const p = positions[i]!;
          let y = p.y;
          const fill = color(i);
          for (const { target, weight } of row.links) {
            const x = p.x + w,
              end = positions[target]!.x,
              mid = (end + x) / 2,
              dy = offsets[target]!,
              h = (weight / largest) * unit;
            const id = `link-${linkIndex}`;
            nodes.push({
              kind: 'path',
              id,
              d: `M${x} ${y}C${mid} ${y} ${mid} ${dy} ${end} ${dy}V${dy + h}C${mid} ${dy + h} ${mid} ${y + h} ${x} ${y + h}Z`,
              style: { fill, opacity: 0.32 },
            });
            linkTargets.push({
              seriesId: series.id,
              linkIndex,
              sourceIndex: i,
              targetIndex: target,
              sourceLabel: row.name,
              targetLabel: rows[target]!.name,
              value: weight,
              color: fill,
              x0: x,
              y0: y,
              x1: end,
              y1: dy,
              height: h,
            });
            sankeyLinks.push({ source: i, target });
            linkIndex++;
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
        if (barHeight > 0) {
          const trail: number[] = [];
          for (let i = activeRoot; i !== -1; i = rows[i]!.parent) trail.push(i);
          trail.reverse();
          const padX = 6,
            pillH = 18,
            pillY = plot.y + 3,
            sepW = ctx.measurer.measure('›', LABEL_FONT).width;
          let cursorX = plot.x;
          for (const [k, idx] of trail.entries()) {
            const label = rows[idx]!.name;
            const pillW = ctx.measurer.measure(label, LABEL_FONT).width + padX * 2;
            if (k > 0 && cursorX + sepW + 4 + pillW > plot.x + width) break;
            if (k > 0) {
              texts.push(
                middleTextNode('›', cursorX + sepW / 2, pillY + pillH / 2, theme.mutedText),
              );
              cursorX += sepW + 4;
            }
            const isCurrent = k === trail.length - 1;
            const bounds: Rect = { x: cursorX, y: pillY, width: pillW, height: pillH };
            nodes.push({
              kind: 'rect',
              ...bounds,
              radius: 4,
              style: {
                fill: theme.background,
                stroke: theme.tokens['border'] ?? theme.mutedText,
                strokeWidth: 1,
                opacity: isCurrent ? 1 : 0.9,
              },
            });
            texts.push(
              middleTextNode(
                label,
                cursorX + pillW / 2,
                pillY + pillH / 2,
                isCurrent ? theme.tokens['text']! : theme.mutedText,
              ),
            );
            if (!isCurrent) {
              drillTargets.push({
                seriesId: series.id,
                path: trail.slice(1, k + 1).map((t) => rows[t]!.name),
                bounds,
              });
            }
            cursorX += pillW + 4;
          }
        }
        const rootLevel = rows[activeRoot]!.level;
        let subDepth = 0;
        if (activeRoot === 0) subDepth = depth;
        else {
          for (let i = activeRoot + 1; i < rows.length; i++) {
            const lvl = rows[i]!.level;
            if (lvl <= rootLevel) break;
            subDepth = Math.max(subDepth, lvl - rootLevel);
          }
        }
        const cx = subPlot.x + width / 2,
          cy = subPlot.y + subPlot.height / 2;
        const ring =
          activeRoot > 0
            ? Math.min(width, subPlot.height) / 2 / (subDepth + 1)
            : Math.min(width, subPlot.height) / 2 / Math.max(1, subDepth);
        if (radial && activeRoot > 0) {
          const backR = ring;
          nodes.push({
            kind: 'circle',
            cx,
            cy,
            r: backR,
            style: {
              fill: theme.background,
              stroke: theme.tokens['border'] ?? theme.mutedText,
              strokeWidth: 1,
            },
          });
          const fullLabel = '↑ ' + rows[activeRoot]!.name;
          const label =
            ctx.measurer.measure(fullLabel, LABEL_FONT).width + 6 <= backR * 1.8 ? fullLabel : '↑';
          texts.push(middleTextNode(label, cx, cy, theme.tokens['text']!));
          drillTargets.push({
            seriesId: series.id,
            path: vertexPath(rows, rows[activeRoot]!.parent),
            bounds: { x: cx - backR, y: cy - backR, width: backR * 2, height: backR * 2 },
            circle: { cx, cy, r: backR },
          });
        }
        // Parents precede their children in the normalized table. Track the bounds
        // in that same order rather than recursing down potentially deep trees.
        const bounds: Array<{ box: Rect; start: number; end: number; branch: number } | undefined> =
          [];
        bounds[activeRoot] = { box: subPlot, start: 0, end: TAU, branch: 0 };
        for (let i = activeRoot; i < rows.length; i++) {
          const row = rows[i]!;
          if (i > activeRoot && row.level <= rootLevel) break;
          const bound = bounds[i];
          if (!row.value || !bound) continue;
          const { box, start, end, branch } = bound;
          const fill = color(branch);
          if (radial && (i > activeRoot || !subDepth)) {
            const layer = activeRoot > 0 ? row.level - rootLevel : Math.max(1, row.level);
            const ringBase = activeRoot > 0 ? layer : layer - 1;
            const radius = (ringBase + 0.5) * ring,
              mid = (start + end) / 2;
            nodes.push({
              kind: 'arc',
              cx,
              cy,
              innerRadius: ringBase * ring,
              outerRadius: (ringBase + 1) * ring,
              startAngle: start,
              endAngle: end,
              ref: nodeRef(i),
              style: { fill, stroke: theme.background, strokeWidth: 1, ...style },
            });
            const chord = 2 * (ringBase + 1) * ring * Math.sin(Math.min(Math.PI, end - start) / 2);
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
              branch: i === activeRoot ? k : branch,
            };
            offset = next;
          }
        }
      }
      for (const text of texts) nodes.push(text);
      return {
        nodes,
        anchors,
        meta: {
          seriesId: series.id,
          type,
          states,
          ...(sankeyLinks.length > 0 && { sankeyLinks }),
        },
        ...(drillTargets.length > 0 && { drillTargets }),
        ...(linkTargets.length > 0 && { linkTargets }),
      };
    },
  };
}
