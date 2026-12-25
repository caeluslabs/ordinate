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
import { contrastText, LABEL_FONT, middleTextNode, TAU, truncateLabel } from './helpers.js';

type Family = 'treemap' | 'sunburst' | 'sankey' | 'tree' | 'pack' | 'icicle';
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
    isTree = type === 'tree',
    isPack = type === 'pack',
    isIcicle = type === 'icicle',
    hasLayout = isTree || isIcicle;
  return {
    type,
    normalizer: {
      extraKeys: hasLayout ? ['color', 'style', 'layout'] : ['color', 'style'],
      exclusiveMessage: 'Cannot mix ' + type + ' with other series',
      ...(hasLayout && {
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
      compose(rawSpec) {
        const encode = { x: 'name', y: 'value' };
        const verticalIcicle = isIcicle && 'layout' in rawSpec && rawSpec.layout === 'vertical';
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
            : isPack
              ? {
                  coordinate: { type: 'cartesian' },
                  marks: [{ type: 'point', encode }],
                }
              : isIcicle
                ? {
                    coordinate: verticalIcicle
                      ? { type: 'cartesian' }
                      : { type: 'cartesian', transpose: true },
                    marks: [{ type: 'rect', encode }],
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
      !isTree &&
      !isPack &&
      !isIcicle && {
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
      const drillEnabled = !flow && !isTree && !isPack && !isIcicle && !!series.drilldown;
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
            ? Math.max(
                32,
                Math.min(
                  spanW / Math.max(2, leafCount * 0.6),
                  Math.min(nx - plot.x, plot.x + plot.width - nx) * 2 - 4,
                ),
              )
            : isLeaf
              ? Math.max(16, padR - 6)
              : i === 0
                ? Math.max(16, padL - r - 8)
                : Math.max(16, padL + 20);
          const txt = truncateLabel(row.name, maxW, LABEL_FONT, ctx.measurer);
          const tw = ctx.measurer.measure(txt, LABEL_FONT).width + 4;
          const rx = align === 'start' ? lx + tw / 2 : align === 'end' ? lx - tw / 2 : lx;
          if (txt && labelBox.reserve(rx, ly, tw)) {
            texts.push(middleTextNode(txt, lx, ly, theme.tokens['text'] ?? '#0f172a', align));
          }
        });
      } else if (isPack) {
        interface CirclePos {
          x: number;
          y: number;
          r: number;
        }
        const circles: CirclePos[] = rows.map(() => ({ x: 0, y: 0, r: 0 }));
        const branch = new Int32Array(rows.length);
        const branchIndex = new Map<number, number>();
        rows[0]!.children.forEach((ci, k) => branchIndex.set(ci, k));
        rows.forEach((r, i) => {
          if (r.parent === 0) branch[i] = i;
          else if (r.parent > 0) branch[i] = branch[r.parent]!;
        });
        const packSiblings = (indices: readonly number[]): number => {
          if (!indices.length) return 0;
          const ordered = [...indices].sort((a, b) => circles[b]!.r - circles[a]!.r);
          const placed: CirclePos[] = [];
          const placeOn = (a: CirclePos, b: CirclePos, r: number, sign: number): CirclePos => {
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d = Math.hypot(dx, dy) || 1e-6;
            const r1 = a.r + r;
            const r2 = b.r + r;
            const xOff = (d * d + r1 * r1 - r2 * r2) / (2 * d);
            const ySq = Math.max(0, r1 * r1 - xOff * xOff);
            const yOff = Math.sqrt(ySq) * sign;
            const ux = dx / d;
            const uy = dy / d;
            return { x: a.x + ux * xOff - uy * yOff, y: a.y + uy * xOff + ux * yOff, r };
          };
          const overlaps = (cand: CirclePos): boolean => {
            for (const p of placed) {
              if (Math.hypot(cand.x - p.x, cand.y - p.y) < cand.r + p.r - 1e-3) return true;
            }
            return false;
          };
          ordered.forEach((idx, k) => {
            const c = circles[idx]!;
            if (k === 0) {
              c.x = 0;
              c.y = 0;
            } else if (k === 1) {
              c.x = placed[0]!.r + c.r;
              c.y = 0;
            } else {
              let best: CirclePos | undefined;
              let bestDist = Infinity;
              for (let i = 0; i < placed.length; i++) {
                for (let j = i + 1; j < placed.length; j++) {
                  for (const sign of [1, -1]) {
                    const cand = placeOn(placed[i]!, placed[j]!, c.r, sign);
                    if (!overlaps(cand)) {
                      const d0 = Math.hypot(cand.x, cand.y);
                      if (d0 < bestDist) {
                        bestDist = d0;
                        best = cand;
                      }
                    }
                  }
                }
              }
              if (!best) {
                const a = (k * 2.39996) % TAU;
                const dist =
                  placed.reduce((m, p) => Math.max(m, Math.hypot(p.x, p.y) + p.r), 0) + c.r;
                best = { x: Math.cos(a) * dist, y: Math.sin(a) * dist, r: c.r };
              }
              c.x = best.x;
              c.y = best.y;
            }
            placed.push(c);
          });
          // Compute tight bounding center and radius around placed siblings.
          let minX = Infinity,
            maxX = -Infinity,
            minY = Infinity,
            maxY = -Infinity;
          for (const p of placed) {
            minX = Math.min(minX, p.x - p.r);
            maxX = Math.max(maxX, p.x + p.r);
            minY = Math.min(minY, p.y - p.r);
            maxY = Math.max(maxY, p.y + p.r);
          }
          const cx = (minX + maxX) / 2;
          const cy = (minY + maxY) / 2;
          let maxR = 0;
          for (const idx of ordered) {
            const c = circles[idx]!;
            c.x -= cx;
            c.y -= cy;
            maxR = Math.max(maxR, Math.hypot(c.x, c.y) + c.r);
          }
          return maxR * 1.07;
        };
        const gap = 0.08;
        const layoutNode = (idx: number) => {
          const row = rows[idx]!;
          if (!row.children.length) {
            circles[idx]!.r = Math.max(0.5, Math.sqrt(Math.max(0, row.value)));
            return;
          }
          for (const ci of row.children) layoutNode(ci);
          for (const ci of row.children) circles[ci]!.r *= 1 + gap;
          const enc = packSiblings(row.children);
          for (const ci of row.children) circles[ci]!.r /= 1 + gap;
          circles[idx]!.r = Math.max(enc, 1);
        };
        layoutNode(0);
        const targetR = Math.max(10, Math.min(plot.width, plot.height) * 0.46);
        const scale = targetR / (circles[0]!.r || 1);
        const rootCx = plot.x + plot.width / 2;
        const rootCy = plot.y + plot.height / 2;
        const absX = new Float64Array(rows.length);
        const absY = new Float64Array(rows.length);
        const absR = new Float64Array(rows.length);
        const applyAbs = (idx: number, px: number, py: number) => {
          const c = circles[idx]!;
          absX[idx] = px + c.x * scale;
          absY[idx] = py + c.y * scale;
          absR[idx] = Math.max(1, c.r * scale);
          for (const ci of rows[idx]!.children) applyAbs(ci, absX[idx]!, absY[idx]!);
        };
        applyAbs(0, rootCx, rootCy);
        const labelBox = labelGrid(plot, 4);
        const drawPack = (idx: number) => {
          const row = rows[idx]!;
          const cx = absX[idx]!;
          const cy = absY[idx]!;
          const r = absR[idx]!;
          const isLeaf = !row.children.length;
          const isContainerRoot = idx === 0 && !isLeaf;
          const bi = idx === 0 ? 0 : (branchIndex.get(branch[idx]!) ?? 0);
          const fill = isContainerRoot ? (theme.tokens['border'] ?? '#e2e8f0') : color(bi);
          nodes.push({
            kind: 'circle',
            id: `pack-${idx}`,
            cx,
            cy,
            r,
            ref: nodeRef(idx),
            style: isContainerRoot
              ? {
                  fill,
                  opacity: 0.14,
                  stroke: theme.tokens['border'] ?? '#cbd5e1',
                  strokeWidth: 1,
                }
              : isLeaf
                ? { fill, opacity: 0.86, stroke: theme.background, strokeWidth: 1.5, ...style }
                : { fill, opacity: 0.18, stroke: fill, strokeWidth: 1.25 },
          });
          anchors.push({
            x: cx,
            y: cy,
            seriesId: series.id,
            dataIndex: idx,
            key: idx,
            value: row.value,
            kind: 'circle',
            color: fill,
          });
          if (isLeaf && r >= 18) {
            const maxW = r * 1.78;
            const fullW = ctx.measurer.measure(row.name, LABEL_FONT).width;
            if (fullW <= maxW || r >= 28) {
              const txt = truncateLabel(row.name, maxW, LABEL_FONT, ctx.measurer);
              const tw = ctx.measurer.measure(txt, LABEL_FONT).width + 4;
              if (txt && tw <= maxW + 6 && labelBox.reserve(cx, cy, tw)) {
                texts.push(middleTextNode(txt, cx, cy, contrastText(fill), 'middle'));
              }
            }
          } else if (!isLeaf && idx > 0 && r >= 30) {
            const txt = truncateLabel(row.name, r * 1.4, LABEL_FONT, ctx.measurer);
            const tw = ctx.measurer.measure(txt, LABEL_FONT).width + 6;
            const ly = cy - r + 10;
            if (txt && labelBox.reserve(cx, ly, tw)) {
              texts.push(
                {
                  kind: 'rect',
                  x: cx - tw / 2,
                  y: ly - 7,
                  width: tw,
                  height: 14,
                  radius: 3,
                  style: { fill: theme.background, opacity: 0.84 },
                },
                middleTextNode(txt, cx, ly, theme.tokens['text'] ?? '#0f172a', 'middle'),
              );
            }
          }
          for (const ci of row.children) drawPack(ci);
        };
        drawPack(0);
      } else if (isIcicle) {
        const vertical = series.spec.type === 'icicle' && series.spec.layout === 'vertical';
        const levels = Math.max(1, depth + 1);
        const gap = 1.5;
        const levelSpan = ((vertical ? plot.height : plot.width) - gap * (levels - 1)) / levels;
        const branch = new Int32Array(rows.length);
        const branchIndex = new Map<number, number>();
        rows[0]!.children.forEach((ci, k) => branchIndex.set(ci, k));
        rows.forEach((r, i) => {
          if (r.parent === 0) branch[i] = i;
          else if (r.parent > 0) branch[i] = branch[r.parent]!;
        });
        const drawIcicle = (idx: number, start: number, span: number) => {
          const row = rows[idx]!;
          const levelPos = (vertical ? plot.y : plot.x) + row.level * (levelSpan + gap);
          const x = vertical ? start : levelPos;
          const y = vertical ? levelPos : start;
          const w = vertical ? Math.max(0.5, span - gap) : Math.max(0.5, levelSpan);
          const h = vertical ? Math.max(0.5, levelSpan) : Math.max(0.5, span - gap);
          const bi = idx === 0 ? 0 : (branchIndex.get(branch[idx]!) ?? 0);
          const fill = idx === 0 ? (theme.tokens['border'] ?? '#94a3b8') : color(bi);
          const opacity = idx === 0 ? 0.55 : Math.max(0.45, 0.96 - (row.level - 1) * 0.14);
          nodes.push({
            kind: 'rect',
            id: `icicle-${idx}`,
            x,
            y,
            width: w,
            height: h,
            radius: 2,
            ref: nodeRef(idx),
            style: { fill, opacity, stroke: theme.background, strokeWidth: 1, ...style },
          });
          anchors.push({
            x: x + w / 2,
            y: y + h / 2,
            seriesId: series.id,
            dataIndex: idx,
            key: idx,
            value: row.value,
            kind: 'rect',
            color: fill,
          });
          if (w >= 34 && h >= 18) {
            const txt = truncateLabel(row.name, w - 10, LABEL_FONT, ctx.measurer);
            if (txt) {
              texts.push(
                middleTextNode(
                  txt,
                  x + w / 2,
                  y + h / 2,
                  idx === 0 || opacity < 0.65
                    ? (theme.tokens['text'] ?? '#0f172a')
                    : contrastText(style.fill ?? fill),
                  'middle',
                ),
              );
            }
          }
          if (row.children.length && row.value > 0) {
            let cur = start;
            for (const ci of row.children) {
              const childSpan = (rows[ci]!.value / row.value) * span;
              drawIcicle(ci, cur, childSpan);
              cur += childSpan;
            }
          }
        };
        drawIcicle(0, vertical ? plot.x : plot.y, vertical ? plot.width : plot.height);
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
