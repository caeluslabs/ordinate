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
import type { GroupNode, SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  type DatumAnchor,
  type DrillTarget,
  type LinkHitTarget,
  type ResolvedSeriesStates,
  type SeriesCompiler,
  type SeriesCompilerContext,
  type SeriesCompilerResult,
  type SeriesInteractionMeta,
  type SeriesNormalizer,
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

const NODE_ENCODE = { x: 'name', y: 'value' };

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

function makeNextDrill(radial: boolean) {
  return (rawRows: readonly unknown[], currentIndex: number, clickedIndex: number) => {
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
  };
}

function hierarchy(input: unknown, path: string, rows: Vertex[], raw: unknown[]) {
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

function parseLayout({ raw, path }: { raw: Record<string, unknown>; path: string }) {
  const layout =
    raw['layout'] === undefined
      ? 'horizontal'
      : checkEnum(raw['layout'], ['horizontal', 'vertical'], 'layout', joinPath(path, 'layout'));
  return { specFields: { layout } };
}

function familyNormalizer(
  type: Family,
  parseData: typeof hierarchy,
  compose: SeriesNormalizer['compose'],
  hasLayout = false,
  flow = false,
): SeriesNormalizer {
  return {
    extraKeys: hasLayout ? ['color', 'style', 'layout'] : ['color', 'style'],
    exclusiveMessage: 'Cannot mix ' + type + ' with other series',
    ...(hasLayout && { parseSeries: parseLayout }),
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
      parseData(raw['data'], joinPath(path, 'data'), rows, rawData);
      return {
        source: { kind: 'records', rows, rawData, ...(flow && { dataKey: 'id' }) },
        encode: NODE_ENCODE,
      };
    },
    compose,
  };
}

interface FamilyState {
  readonly ctx: SeriesCompilerContext;
  readonly rows: readonly Vertex[];
  readonly width: number;
  readonly plot: Rect;
  readonly style: ReturnType<typeof resolveStyleColors>;
  readonly color: (i: number) => string;
  readonly depth: number;
  readonly nodes: SceneNode[];
  readonly anchors: DatumAnchor[];
  readonly texts: SceneNode[];
  readonly mark: (
    i: number,
    x: number,
    y: number,
    kind: 'rect' | 'circle' | 'arc',
    fill: string,
  ) => void;
}

function withFamily(
  type: Family,
  draw: (s: FamilyState) => {
    drillTargets?: DrillTarget[];
    linkTargets?: LinkHitTarget[];
    applyInteraction?: SeriesInteractionMeta['applyInteraction'];
  } | void,
): SeriesCompiler['compile'] {
  return (ctx): SeriesCompilerResult => {
    const { series, table, theme, states, paletteColor, seriesIndex } = ctx;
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
    let depth = 0;
    for (const row of rows) depth = Math.max(depth, row.level);
    const extra = draw({
      ctx,
      rows,
      width,
      plot,
      style,
      color: (i) => style.fill ?? (series.color ? ctx.baseColor : paletteColor(i)),
      depth,
      nodes,
      anchors,
      texts,
      mark: (i, x, y, kind, color) => {
        anchors.push({
          x,
          y,
          seriesId: series.id,
          dataIndex: i,
          key: table.keyed ? table.keys[i]! : i,
          value: rows[i]!.value,
          kind,
          color,
        });
      },
    });
    for (const text of texts) nodes.push(text);
    return {
      nodes,
      anchors,
      meta: {
        seriesId: series.id,
        type,
        states,
        ...(extra?.applyInteraction && { applyInteraction: extra.applyInteraction }),
      },
      ...(extra?.drillTargets?.length && { drillTargets: extra.drillTargets }),
      ...(extra?.linkTargets?.length && { linkTargets: extra.linkTargets }),
    };
  };
}

function computeBranches(rows: readonly Vertex[]) {
  const branch = new Int32Array(rows.length);
  const branchIndex = new Map<number, number>();
  rows[0]!.children.forEach((ci, k) => branchIndex.set(ci, k));
  rows.forEach((r, i) => {
    if (r.parent === 0) branch[i] = i;
    else if (r.parent > 0) branch[i] = branch[r.parent]!;
  });
  return (i: number) => (i === 0 ? 0 : (branchIndex.get(branch[i]!) ?? 0));
}

function pushBadge(
  texts: SceneNode[],
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  bg: string,
  fg: string,
  opacity: number,
) {
  texts.push(
    {
      kind: 'rect',
      x: x - w / 2,
      y: y - h / 2,
      width: w,
      height: h,
      radius: 3,
      style: { fill: bg, opacity },
    },
    middleTextNode(text, x, y, fg),
  );
}

function drillSetup(s: FamilyState) {
  const { ctx, rows, width, plot, depth, nodes, texts } = s;
  const { theme, series } = ctx;
  const drillTargets: DrillTarget[] = [];
  const resolved =
    series.drilldown && ctx.drillPath?.length ? resolveDrill(rows, ctx.drillPath) : 0;
  const activeRoot = resolved >= 0 ? resolved : 0;
  const barHeight = activeRoot > 0 && plot.height > 40 ? 24 : 0;
  const subPlot =
    barHeight > 0 ? { ...plot, y: plot.y + barHeight, height: plot.height - barHeight } : plot;
  const rootLevel = rows[activeRoot]!.level;
  let subDepth = activeRoot === 0 ? depth : 0;
  if (activeRoot > 0) {
    for (let i = activeRoot + 1; i < rows.length; i++) {
      const lvl = rows[i]!.level;
      if (lvl <= rootLevel) break;
      subDepth = Math.max(subDepth, lvl - rootLevel);
    }
  }
  if (barHeight > 0) {
    const trail: number[] = [];
    for (let i = activeRoot; i !== -1; i = rows[i]!.parent) trail.push(i);
    trail.reverse();
    const pillH = 18,
      pillY = plot.y + 3,
      sepW = ctx.measurer.measure('›', LABEL_FONT).width;
    const rawLabels = trail.map((idx) => rows[idx]!.name);
    const totalW =
      rawLabels.reduce((sum, l) => sum + ctx.measurer.measure(l, LABEL_FONT).width + 12, 0) +
      Math.max(0, trail.length - 1) * (sepW + 8);
    const maxLabelW =
      totalW > width
        ? Math.max(20, (width - (trail.length - 1) * (sepW + 8)) / trail.length - 12)
        : Infinity;
    let cx = plot.x;
    for (const [k, rawLabel] of rawLabels.entries()) {
      const label = Number.isFinite(maxLabelW)
        ? truncateLabel(rawLabel, maxLabelW, LABEL_FONT, ctx.measurer)
        : rawLabel;
      const pillW = ctx.measurer.measure(label, LABEL_FONT).width + 12;
      if (k > 0 && cx + sepW + 4 + pillW > plot.x + width) break;
      if (k > 0) {
        texts.push(middleTextNode('›', cx + sepW / 2, pillY + pillH / 2, theme.mutedText));
        cx += sepW + 4;
      }
      const isCur = k === trail.length - 1;
      const bounds: Rect = { x: cx, y: pillY, width: pillW, height: pillH };
      nodes.push({
        kind: 'rect',
        ...bounds,
        radius: 4,
        style: {
          fill: theme.background,
          stroke: theme.tokens['border'] ?? theme.mutedText,
          strokeWidth: 1,
          opacity: isCur ? 1 : 0.9,
        },
      });
      texts.push(
        middleTextNode(
          label,
          cx + pillW / 2,
          pillY + pillH / 2,
          isCur ? theme.tokens['text']! : theme.mutedText,
        ),
      );
      if (!isCur) {
        drillTargets.push({
          seriesId: series.id,
          path: trail.slice(1, k + 1).map((t) => rows[t]!.name),
          bounds,
        });
      }
      cx += pillW + 4;
    }
  }
  return { activeRoot, subPlot, rootLevel, subDepth, drillTargets };
}

function compileTree(s: FamilyState) {
  const { ctx, rows, plot, style, color, depth, nodes, texts, mark } = s;
  const { series, theme, nodeRef, measurer } = ctx;
  const vertical = series.spec.type === 'tree' && series.spec.layout === 'vertical';
  const leaves: number[] = [];
  const slot = new Float64Array(rows.length);
  const biOf = computeBranches(rows);
  rows.forEach((r, i) => {
    if (!r.children.length) leaves.push(i);
  });
  const leafCount = Math.max(1, leaves.length);
  leaves.forEach((idx, k) => {
    slot[idx] = leafCount === 1 ? 0.5 : k / (leafCount - 1);
  });
  for (let i = rows.length - 1; i >= 0; i--) {
    const ch = rows[i]!.children;
    if (ch.length) slot[i] = (slot[ch[0]!]! + slot[ch[ch.length - 1]!]!) / 2;
  }
  const rootW = measurer.measure(rows[0]!.name, LABEL_FONT).width;
  let maxLeafW = 0;
  for (const li of leaves)
    maxLeafW = Math.max(maxLeafW, measurer.measure(rows[li]!.name, LABEL_FONT).width);
  const padL = vertical ? 24 : Math.min(86, rootW + 16);
  const padR = vertical ? 24 : Math.min(110, maxLeafW + 18);
  const padT = vertical ? 26 : 18;
  const spanW = Math.max(1, plot.width - padL - padR);
  const spanH = Math.max(1, plot.height - padT * 2);
  const pos = rows.map((r, i) => {
    const dt = depth === 0 ? 0.5 : r.level / depth;
    const bt = slot[i]!;
    return vertical
      ? ([plot.x + padL + bt * spanW, plot.y + padT + dt * spanH] as const)
      : ([plot.x + padL + dt * spanW, plot.y + padT + bt * spanH] as const);
  });
  const maxVal = Math.max(1, rows[0]!.value);
  const baseR = Math.max(3.5, Math.min(6, (vertical ? spanW : spanH) / (leafCount * 4)));
  const strokeEdge = theme.tokens['border'] ?? '#cbd5e1';

  for (let i = 1; i < rows.length; i++) {
    const [px, py] = pos[rows[i]!.parent]!;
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
    const fill = color(biOf(i));
    nodes.push({
      kind: 'circle',
      id: `node-${i}`,
      cx: nx,
      cy: ny,
      r,
      ref: nodeRef(i),
      style: { fill, stroke: theme.background, strokeWidth: 1.5, ...style },
    });
    mark(i, nx, ny, 'circle', fill);
    const isLeaf = !row.children.length;
    const align: 'start' | 'middle' | 'end' = vertical
      ? 'middle'
      : i === 0
        ? 'end'
        : isLeaf
          ? 'start'
          : 'middle';
    const lx = vertical ? nx : i === 0 ? nx - r - 6 : isLeaf ? nx + r + 6 : nx;
    const ly = vertical ? (isLeaf ? ny + r + 11 : ny - r - 9) : i === 0 || isLeaf ? ny : ny - r - 9;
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
    const txt = truncateLabel(row.name, maxW, LABEL_FONT, measurer);
    const tw = measurer.measure(txt, LABEL_FONT).width + 4;
    const rx = align === 'start' ? lx + tw / 2 : align === 'end' ? lx - tw / 2 : lx;
    if (txt && labelBox.reserve(rx, ly, tw)) {
      texts.push(middleTextNode(txt, lx, ly, theme.tokens['text'] ?? '#0f172a', align));
    }
  });
}

function compilePack(s: FamilyState) {
  const { ctx, rows, plot, style, color, nodes, texts, mark } = s;
  const { theme, nodeRef, measurer } = ctx;
  interface CirclePos {
    x: number;
    y: number;
    r: number;
  }
  const circles: CirclePos[] = rows.map(() => ({ x: 0, y: 0, r: 0 }));
  const biOf = computeBranches(rows);
  const packSiblings = (indices: readonly number[]): number => {
    if (!indices.length) return 0;
    const ordered = [...indices].sort((a, b) => circles[b]!.r - circles[a]!.r);
    const placed: CirclePos[] = [];
    ordered.forEach((idx, k) => {
      const c = circles[idx]!,
        r = c.r;
      if (k < 2) {
        c.x = k ? placed[0]!.r + r : 0;
        c.y = 0;
      } else {
        let bestX = 0,
          bestY = 0,
          bestSq = Infinity;
        for (let i = 0; i < placed.length; i++) {
          const a = placed[i]!,
            r1 = a.r + r,
            r1Sq = r1 * r1;
          for (let j = i + 1; j < placed.length; j++) {
            const b = placed[j]!,
              dx = b.x - a.x,
              dy = b.y - a.y,
              dSq = dx * dx + dy * dy,
              r2 = b.r + r,
              maxD = r1 + r2;
            if (dSq > maxD * maxD) continue;
            const d = Math.sqrt(dSq) || 1e-6,
              xOff = (dSq + r1Sq - r2 * r2) / (2 * d),
              yOff = Math.sqrt(Math.max(0, r1Sq - xOff * xOff)),
              ux = dx / d,
              uy = dy / d,
              bx = a.x + ux * xOff,
              by = a.y + uy * xOff;
            for (const sgn of [1, -1]) {
              const cx = bx - uy * yOff * sgn,
                cy = by + ux * yOff * sgn,
                d0Sq = cx * cx + cy * cy;
              if (d0Sq >= bestSq) continue;
              let hit = false;
              for (let m = 0; m < placed.length; m++) {
                if (m === i || m === j) continue;
                const p = placed[m]!,
                  sr = p.r + r - 1e-3,
                  ox = cx - p.x,
                  oy = cy - p.y;
                if (ox * ox + oy * oy < sr * sr) {
                  hit = true;
                  break;
                }
              }
              if (!hit) {
                bestSq = d0Sq;
                bestX = cx;
                bestY = cy;
              }
            }
          }
        }
        if (bestSq === Infinity) {
          const a = (k * 2.39996) % TAU,
            dist = placed.reduce((m, p) => Math.max(m, Math.hypot(p.x, p.y) + p.r), 0) + r;
          bestX = Math.cos(a) * dist;
          bestY = Math.sin(a) * dist;
        }
        c.x = bestX;
        c.y = bestY;
      }
      placed.push(c);
    });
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
    const cx = (minX + maxX) / 2,
      cy = (minY + maxY) / 2;
    let maxR = 0;
    for (const idx of ordered) {
      const c = circles[idx]!;
      c.x -= cx;
      c.y -= cy;
      maxR = Math.max(maxR, Math.hypot(c.x, c.y) + c.r);
    }
    return maxR * 1.07;
  };
  const layoutNode = (idx: number) => {
    const row = rows[idx]!;
    if (!row.children.length) {
      circles[idx]!.r = Math.max(0.5, Math.sqrt(Math.max(0, row.value)));
      return;
    }
    for (const ci of row.children) layoutNode(ci);
    for (const ci of row.children) circles[ci]!.r *= 1.08;
    const enc = packSiblings(row.children);
    for (const ci of row.children) circles[ci]!.r /= 1.08;
    circles[idx]!.r = Math.max(enc, 1);
  };
  layoutNode(0);
  const scale = Math.max(10, Math.min(plot.width, plot.height) * 0.46) / (circles[0]!.r || 1);
  const absX = new Float64Array(rows.length),
    absY = new Float64Array(rows.length),
    absR = new Float64Array(rows.length);
  const applyAbs = (idx: number, px: number, py: number) => {
    const c = circles[idx]!;
    absX[idx] = px + c.x * scale;
    absY[idx] = py + c.y * scale;
    absR[idx] = Math.max(1, c.r * scale);
    for (const ci of rows[idx]!.children) applyAbs(ci, absX[idx]!, absY[idx]!);
  };
  applyAbs(0, plot.x + plot.width / 2, plot.y + plot.height / 2);
  const labelBox = labelGrid(plot, 4);
  const drawPack = (idx: number) => {
    const row = rows[idx]!,
      cx = absX[idx]!,
      cy = absY[idx]!,
      r = absR[idx]!,
      isLeaf = !row.children.length,
      isRoot = idx === 0 && !isLeaf,
      fill = isRoot ? (theme.tokens['border'] ?? '#e2e8f0') : color(biOf(idx));
    nodes.push({
      kind: 'circle',
      id: `pack-${idx}`,
      cx,
      cy,
      r,
      ref: nodeRef(idx),
      style: isRoot
        ? { fill, opacity: 0.14, stroke: theme.tokens['border'] ?? '#cbd5e1', strokeWidth: 1 }
        : isLeaf
          ? { fill, opacity: 0.86, stroke: theme.background, strokeWidth: 1.5, ...style }
          : { fill, opacity: 0.18, stroke: fill, strokeWidth: 1.25 },
    });
    mark(idx, cx, cy, 'circle', fill);
    if (isLeaf && r >= 18) {
      const maxW = r * 1.78;
      if (measurer.measure(row.name, LABEL_FONT).width <= maxW || r >= 28) {
        const txt = truncateLabel(row.name, maxW, LABEL_FONT, measurer);
        const tw = measurer.measure(txt, LABEL_FONT).width + 4;
        if (txt && tw <= maxW + 6 && labelBox.reserve(cx, cy, tw)) {
          texts.push(middleTextNode(txt, cx, cy, contrastText(fill), 'middle'));
        }
      }
    } else if (!isLeaf && idx > 0 && r >= 30) {
      const txt = truncateLabel(row.name, r * 1.4, LABEL_FONT, measurer);
      const tw = measurer.measure(txt, LABEL_FONT).width + 6;
      const ly = cy - r + 10;
      if (txt && labelBox.reserve(cx, ly, tw)) {
        pushBadge(
          texts,
          txt,
          cx,
          ly,
          tw,
          14,
          theme.background,
          theme.tokens['text'] ?? '#0f172a',
          0.84,
        );
      }
    }
    for (const ci of row.children) drawPack(ci);
  };
  drawPack(0);
}

function compileIcicle(s: FamilyState) {
  const { ctx, rows, plot, style, color, depth, nodes, texts, mark } = s;
  const { series, theme, nodeRef, measurer } = ctx;
  const vertical = series.spec.type === 'icicle' && series.spec.layout === 'vertical';
  const levels = Math.max(1, depth + 1),
    gap = 1.5,
    levelSpan = ((vertical ? plot.height : plot.width) - gap * (levels - 1)) / levels;
  const biOf = computeBranches(rows);
  const drawIcicle = (idx: number, start: number, span: number) => {
    const row = rows[idx]!,
      levelPos = (vertical ? plot.y : plot.x) + row.level * (levelSpan + gap),
      x = vertical ? start : levelPos,
      y = vertical ? levelPos : start,
      w = vertical ? Math.max(0.5, span - gap) : Math.max(0.5, levelSpan),
      h = vertical ? Math.max(0.5, levelSpan) : Math.max(0.5, span - gap),
      fill = idx === 0 ? (theme.tokens['border'] ?? '#94a3b8') : color(biOf(idx)),
      opacity = idx === 0 ? 0.55 : Math.max(0.45, 0.96 - (row.level - 1) * 0.14);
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
    mark(idx, x + w / 2, y + h / 2, 'rect', fill);
    if (w >= 34 && h >= 18) {
      const txt = truncateLabel(row.name, w - 10, LABEL_FONT, measurer);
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
}

function compileSankey(s: FamilyState) {
  const { ctx, rows, width, plot, style, color, depth, nodes, texts, mark } = s;
  const { series, theme, nodeRef, measurer } = ctx;
  const linkTargets: LinkHitTarget[] = [];
  const sankeyLinks: { source: number; target: number }[] = [];
  const columns: number[][] = Array.from({ length: depth + 1 }, () => []);
  let largest = 0,
    longest = 0;
  rows.forEach((r, i) => {
    largest = Math.max(largest, r.value);
    longest = Math.max(longest, columns[r.level]!.push(i));
  });
  const padding = Math.min(12, plot.height / (2 * longest));
  const sums = columns.map((col) => col.reduce((sum, i) => sum + rows[i]!.value / largest, 0));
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
      const py = drag ? Math.max(plot.y, Math.min(plot.y + plot.height - height, y + drag[1])) : y;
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
      nodes.push({
        kind: 'path',
        id: `link-${linkIndex}`,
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
    const fill = color(i);
    nodes.push({ kind: 'rect', ...p, ref: nodeRef(i), style: { fill, ...style } });
    const y = p.y + p.height / 2;
    mark(i, p.x + w / 2, y, 'rect', fill);
    const right = rows[i]!.level === depth;
    if (
      p.height >= 14 &&
      measurer.measure(rows[i]!.name, LABEL_FONT).width + 6 < ((width - w) / depth - w) / 2
    ) {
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
    }
  });
  return sankeyLinks.length
    ? {
        linkTargets,
        applyInteraction: ((group, textColor, interaction) =>
          applySankeyInteraction(
            group,
            sankeyLinks,
            ctx.states,
            textColor,
            interaction,
          )) satisfies NonNullable<SeriesInteractionMeta['applyInteraction']>,
      }
    : { linkTargets };
}

function hitSankeyLink(
  targets: readonly LinkHitTarget[],
  x: number,
  y: number,
): LinkHitTarget | null {
  for (let i = targets.length - 1; i >= 0; i--) {
    const link = targets[i]!;
    const { x0, x1, y0, y1, height } = link;
    if (x < Math.min(x0, x1) || x > Math.max(x0, x1)) continue;
    const span = x1 - x0;
    let t = 0;
    if (span !== 0) {
      const target = (x - x0) / span;
      t = target;
      for (let k = 0; k < 4; k++) {
        const u = 1 - t;
        const fx = 1.5 * t * u + t * t * t - target;
        const dfx = 1.5 * (1 - 2 * t) + 3 * t * t;
        if (Math.abs(dfx) < 1e-6) break;
        t = Math.max(0, Math.min(1, t - fx / dfx));
      }
    }
    const yTop = y0 + (y1 - y0) * (3 * t * t - 2 * t * t * t);
    if (y >= yTop && y <= yTop + height) return link;
  }
  return null;
}

function applySankeyInteraction(
  topNode: GroupNode,
  links: readonly { readonly source: number; readonly target: number }[],
  states: ResolvedSeriesStates,
  textColor: string,
  interaction: {
    readonly hovered: number | null;
    readonly hoveredLink: number | null;
    readonly active: ReadonlySet<number>;
  },
): GroupNode {
  const { hovered, hoveredLink, active } = interaction;
  if (hovered === null && hoveredLink === null && active.size === 0) return topNode;
  const activeLinks = new Set<number>();
  const activeNodes = new Set<number>(active);
  const addLink = (li: number, l: { readonly source: number; readonly target: number }) => {
    activeLinks.add(li);
    activeNodes.add(l.source);
    activeNodes.add(l.target);
  };
  if (hoveredLink !== null) {
    const link = links[hoveredLink];
    if (!link) return topNode;
    addLink(hoveredLink, link);
  } else {
    if (hovered !== null) activeNodes.add(hovered);
    const seeds = new Set(activeNodes);
    for (let li = 0; li < links.length; li++) {
      const link = links[li]!;
      if (seeds.has(link.source) || seeds.has(link.target)) addLink(li, link);
    }
  }
  let groupChanged = false;
  const nextChildren = topNode.children.map((child) => {
    if (child.kind === 'path' && child.id?.startsWith('link-')) {
      const li = Number(child.id.slice(5));
      const opacity = activeLinks.has(li) ? 0.72 : (states.dimmed?.opacity ?? 0.1);
      if (child.style?.opacity === opacity) return child;
      groupChanged = true;
      return { ...child, style: { ...child.style, opacity } };
    }
    if (child.kind === 'rect' && child.ref) {
      const baseStyle = child.style ?? {};
      const di = child.ref.dataIndex;
      const isHov = hovered !== null && di === hovered;
      const isSel = active.has(di);
      const nextStyle = activeNodes.has(di)
        ? isHov && states.hover
          ? { ...baseStyle, ...states.hover }
          : isSel
            ? states.selected
              ? { ...baseStyle, ...states.selected }
              : { ...baseStyle, stroke: textColor, strokeWidth: 2 }
            : baseStyle
        : { ...baseStyle, opacity: states.dimmed?.opacity ?? 0.35 };
      if (nextStyle === baseStyle) return child;
      groupChanged = true;
      return { ...child, style: nextStyle };
    }
    return child;
  });
  return groupChanged ? { ...topNode, children: nextChildren } : topNode;
}

function compileTreemap(s: FamilyState) {
  const { ctx, rows, style, color, nodes, texts, mark } = s;
  const { theme, nodeRef, measurer } = ctx;
  const { activeRoot, subPlot, rootLevel, drillTargets } = drillSetup(s);
  const bounds: Array<{ box: Rect; branch: number } | undefined> = [];
  bounds[activeRoot] = { box: subPlot, branch: 0 };
  for (let i = activeRoot; i < rows.length; i++) {
    const row = rows[i]!;
    if (i > activeRoot && row.level <= rootLevel) break;
    const bound = bounds[i];
    if (!row.value || !bound) continue;
    const { box, branch } = bound;
    const fill = color(branch);
    if (!row.children.length) {
      nodes.push({
        kind: 'rect',
        ...box,
        ref: nodeRef(i),
        style: { fill, stroke: theme.background, strokeWidth: 1, ...style },
      });
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2;
      mark(i, x, y, 'rect', fill);
      if (box.height >= 18 && box.width >= 12) {
        const lw = measurer.measure(row.name, LABEL_FONT).width + 6;
        if (lw <= box.width)
          pushBadge(texts, row.name, x, y, lw, 16, theme.background, theme.tokens['text']!, 0.92);
      }
    }
    let offset = 0;
    for (const [k, j] of row.children.entries()) {
      const next =
        k === row.children.length - 1 ? 1 : Math.min(1, offset + rows[j]!.value / row.value);
      const share = next - offset;
      bounds[j] = {
        box:
          box.width >= box.height
            ? { ...box, x: box.x + box.width * offset, width: box.width * share }
            : { ...box, y: box.y + box.height * offset, height: box.height * share },
        branch: i === activeRoot ? k : branch,
      };
      offset = next;
    }
  }
  return { drillTargets };
}

function compileSunburst(s: FamilyState) {
  const { ctx, rows, width, style, color, nodes, texts, mark } = s;
  const { series, theme, nodeRef, measurer } = ctx;
  const { activeRoot, subPlot, rootLevel, subDepth, drillTargets } = drillSetup(s);
  const occupied = labelGrid(subPlot, 4);
  const cx = subPlot.x + width / 2,
    cy = subPlot.y + subPlot.height / 2;
  const ring =
    Math.min(width, subPlot.height) / 2 / (activeRoot > 0 ? subDepth + 1 : Math.max(1, subDepth));
  if (activeRoot > 0) {
    nodes.push({
      kind: 'circle',
      cx,
      cy,
      r: ring,
      style: {
        fill: theme.background,
        stroke: theme.tokens['border'] ?? theme.mutedText,
        strokeWidth: 1,
      },
    });
    const full = '↑ ' + rows[activeRoot]!.name;
    texts.push(
      middleTextNode(
        measurer.measure(full, LABEL_FONT).width + 6 <= ring * 1.8 ? full : '↑',
        cx,
        cy,
        theme.tokens['text']!,
      ),
    );
    drillTargets.push({
      seriesId: series.id,
      path: vertexPath(rows, rows[activeRoot]!.parent),
      bounds: { x: cx - ring, y: cy - ring, width: ring * 2, height: ring * 2 },
      circle: { cx, cy, r: ring },
    });
  }
  const bounds: Array<{ start: number; end: number; branch: number } | undefined> = [];
  bounds[activeRoot] = { start: 0, end: TAU, branch: 0 };
  for (let i = activeRoot; i < rows.length; i++) {
    const row = rows[i]!;
    if (i > activeRoot && row.level <= rootLevel) break;
    const bound = bounds[i];
    if (!row.value || !bound) continue;
    const { start, end, branch } = bound;
    const fill = color(branch);
    if (i > activeRoot || !subDepth) {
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
      const space = Math.min(
        ring,
        2 * (ringBase + 1) * ring * Math.sin(Math.min(Math.PI, end - start) / 2),
      );
      let x = cx + radius * Math.sin(mid),
        y = cy - radius * Math.cos(mid);
      mark(i, x, y, 'arc', fill);
      if (ring >= 18 && space >= 12) {
        const lw = measurer.measure(row.name, LABEL_FONT).width + 6;
        if (lw / 2 <= space) {
          const fits = () =>
            Math.abs(x - subPlot.x - width / 2) + lw / 2 <= width / 2 && occupied.reserve(x, y, lw);
          let ok = fits();
          if (!ok) {
            const shift = Math.min(ring / 4, ring / 2 - 9);
            x += Math.sin(mid) * shift;
            y -= Math.cos(mid) * shift;
            ok = fits();
          }
          if (ok)
            pushBadge(texts, row.name, x, y, lw, 16, theme.background, theme.tokens['text']!, 0.92);
        }
      }
    }
    let offset = 0;
    for (const [k, j] of row.children.entries()) {
      const next =
        k === row.children.length - 1 ? 1 : Math.min(1, offset + rows[j]!.value / row.value);
      bounds[j] = {
        start: start + offset * (end - start),
        end: start + next * (end - start),
        branch: i === activeRoot ? k : branch,
      };
      offset = next;
    }
  }
  return { drillTargets };
}

export const treemapSeriesCompiler: SeriesCompiler = {
  type: 'treemap',
  normalizer: /* @__PURE__ */ familyNormalizer('treemap', hierarchy, () => ({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'rect', encode: NODE_ENCODE }],
  })),
  resolveDrill,
  nextDrill: /* @__PURE__ */ makeNextDrill(false),
  compile: /* @__PURE__ */ withFamily('treemap', compileTreemap),
};

export const sunburstSeriesCompiler: SeriesCompiler = {
  type: 'sunburst',
  normalizer: /* @__PURE__ */ familyNormalizer('sunburst', hierarchy, () => ({
    coordinate: { type: 'polar' },
    marks: [{ type: 'arc', encode: { angle: 'value', group: 'name' } }],
  })),
  resolveDrill,
  nextDrill: /* @__PURE__ */ makeNextDrill(true),
  compile: /* @__PURE__ */ withFamily('sunburst', compileSunburst),
};

export const sankeySeriesCompiler: SeriesCompiler = {
  type: 'sankey',
  normalizer: /* @__PURE__ */ familyNormalizer(
    'sankey',
    graph,
    () => ({
      coordinate: { type: 'cartesian' },
      marks: [
        { type: 'area', encode: NODE_ENCODE },
        { type: 'rect', encode: NODE_ENCODE },
      ],
    }),
    false,
    true,
  ),
  hitLink: hitSankeyLink,
  compile: /* @__PURE__ */ withFamily('sankey', compileSankey),
};

export const treeSeriesCompiler: SeriesCompiler = {
  type: 'tree',
  normalizer: /* @__PURE__ */ familyNormalizer(
    'tree',
    hierarchy,
    () => ({
      coordinate: { type: 'cartesian' },
      marks: [
        { type: 'line', encode: NODE_ENCODE },
        { type: 'point', encode: NODE_ENCODE },
      ],
    }),
    true,
  ),
  compile: /* @__PURE__ */ withFamily('tree', compileTree),
};

export const icicleSeriesCompiler: SeriesCompiler = {
  type: 'icicle',
  normalizer: /* @__PURE__ */ familyNormalizer(
    'icicle',
    hierarchy,
    (rawSpec) => ({
      coordinate:
        'layout' in rawSpec && rawSpec.layout === 'vertical'
          ? { type: 'cartesian' }
          : { type: 'cartesian', transpose: true },
      marks: [{ type: 'rect', encode: NODE_ENCODE }],
    }),
    true,
  ),
  compile: /* @__PURE__ */ withFamily('icicle', compileIcicle),
};

export const packSeriesCompiler: SeriesCompiler = {
  type: 'pack',
  normalizer: /* @__PURE__ */ familyNormalizer('pack', hierarchy, () => ({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'point', encode: NODE_ENCODE }],
  })),
  compile: /* @__PURE__ */ withFamily('pack', compilePack),
};
