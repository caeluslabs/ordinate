import type { NetworkStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import {
  checkArray,
  checkColor,
  checkEnum,
  checkNumber,
  checkObj,
  checkPositive,
  checkString,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  styleValidator,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import { labelGrid } from '../label-grid.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { LABEL_FONT, middleTextNode, TAU, truncateLabel } from './helpers.js';

const NETWORK_DATA_KEYS = /* @__PURE__ */ words('nodes links');
const NETWORK_NODE_KEYS = /* @__PURE__ */ words('id name group value');
const NETWORK_LINK_KEYS = /* @__PURE__ */ words('source target value');
const NETWORK_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  nodeRadius: checkPositive,
  linkColor: checkColor,
  linkWidth: checkPositive,
};

interface NetNodeRow extends Record<string, unknown> {
  readonly id: string;
  readonly name: string;
  readonly group?: string;
  readonly value: number;
  readonly degree: number;
  readonly links: readonly {
    readonly source: number;
    readonly target: number;
    readonly value: number;
  }[];
}

function parseNetworkData(input: unknown, path: string) {
  const data = checkObj(input, NETWORK_DATA_KEYS, 'network data field', path);
  const rawNodes = checkArray(data['nodes'], joinPath(path, 'nodes'));
  if (!rawNodes.length)
    invalidOption('Network graph requires at least one node', joinPath(path, 'nodes'));
  const ids = new Map<string, number>();
  const baseNodes: { id: string; name: string; group?: string; value: number }[] = [];
  for (let i = 0; i < rawNodes.length; i++) {
    const p = `${path}.nodes[${i}]`;
    const item = checkObj(rawNodes[i], NETWORK_NODE_KEYS, 'network node field', p);
    const id = checkString(item['id'], joinPath(p, 'id'));
    if (ids.has(id)) invalidOption(`Duplicate node id '${id}'`, joinPath(p, 'id'));
    ids.set(id, i);
    const name = item['name'] === undefined ? id : checkString(item['name'], joinPath(p, 'name'));
    const group =
      item['group'] === undefined ? undefined : checkString(item['group'], joinPath(p, 'group'));
    const value =
      item['value'] === undefined ? 0 : checkNumber(item['value'], joinPath(p, 'value'), 0);
    baseNodes.push({ id, name, ...(group !== undefined && { group }), value });
  }
  const rawLinks = checkArray(data['links'], joinPath(path, 'links'));
  const degrees = new Uint32Array(baseNodes.length);
  const links: { source: number; target: number; value: number }[] = [];
  for (let i = 0; i < rawLinks.length; i++) {
    const p = `${path}.links[${i}]`;
    const item = checkObj(rawLinks[i], NETWORK_LINK_KEYS, 'network link field', p);
    const srcId = checkString(item['source'], joinPath(p, 'source'));
    const tgtId = checkString(item['target'], joinPath(p, 'target'));
    const si = ids.get(srcId);
    const ti = ids.get(tgtId);
    if (si === undefined) invalidOption(`Unknown source node '${srcId}'`, joinPath(p, 'source'));
    if (ti === undefined) invalidOption(`Unknown target node '${tgtId}'`, joinPath(p, 'target'));
    const value =
      item['value'] === undefined ? 1 : checkPositive(item['value'], joinPath(p, 'value'));
    degrees[si]!++;
    degrees[ti]!++;
    links.push({ source: si, target: ti, value });
  }
  const rows: NetNodeRow[] = baseNodes.map((n, i) => ({
    ...n,
    degree: degrees[i]!,
    links: i === 0 ? links : [],
  }));
  return { rows, rawData: rawNodes };
}

function forceLayout(
  n: number,
  links: readonly { source: number; target: number; value: number }[],
): { xs: Float64Array; ys: Float64Array } {
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  // Deterministic golden-angle spiral initialization (no Math.random).
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt(i + 0.5) * 40;
    const a = i * golden;
    xs[i] = Math.cos(a) * r;
    ys[i] = Math.sin(a) * r;
  }
  if (n <= 1) return { xs, ys };
  const area = 400 * 400;
  const k = Math.sqrt(area / n);
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  const iterations = 120;
  for (let iter = 0; iter < iterations; iter++) {
    dx.fill(0);
    dy.fill(0);
    const temp = 60 * (1 - iter / iterations) + 1;
    // Repulsion between every pair
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let vx = xs[i]! - xs[j]!;
        let vy = ys[i]! - ys[j]!;
        let dist = Math.hypot(vx, vy);
        if (dist < 0.01) {
          vx = (i - j) * 0.01;
          vy = 0.01;
          dist = Math.hypot(vx, vy);
        }
        const f = (k * k) / dist;
        const fx = (vx / dist) * f;
        const fy = (vy / dist) * f;
        dx[i]! += fx;
        dy[i]! += fy;
        dx[j]! -= fx;
        dy[j]! -= fy;
      }
    }
    // Attraction along edges
    for (const link of links) {
      const s = link.source;
      const t = link.target;
      const vx = xs[s]! - xs[t]!;
      const vy = ys[s]! - ys[t]!;
      const dist = Math.max(0.01, Math.hypot(vx, vy));
      const f = ((dist * dist) / k) * (0.7 + Math.min(0.8, Math.sqrt(link.value) * 0.15));
      const fx = (vx / dist) * f;
      const fy = (vy / dist) * f;
      dx[s]! -= fx;
      dy[s]! -= fy;
      dx[t]! += fx;
      dy[t]! += fy;
    }
    // Gentle gravity toward origin keeps disconnected components tidy.
    for (let i = 0; i < n; i++) {
      dx[i]! -= xs[i]! * 0.08 * k;
      dy[i]! -= ys[i]! * 0.08 * k;
      const disp = Math.hypot(dx[i]!, dy[i]!);
      if (disp > 0) {
        const step = Math.min(disp, temp);
        xs[i]! += (dx[i]! / disp) * step;
        ys[i]! += (dy[i]! / disp) * step;
      }
    }
  }
  return { xs, ys };
}

/** Registered Scene IR compiler for deterministic force-directed / circular `network` graphs. */
export const networkSeriesCompiler: SeriesCompiler = {
  type: 'network',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style layout'),
    exclusiveMessage: 'Cannot mix network with other series',
    checkStyle: /* @__PURE__ */ styleValidator(NETWORK_STYLE_SCHEMA),
    checkStateStyle: /* @__PURE__ */ styleValidator(NETWORK_STYLE_SCHEMA),
    traits: {
      valueHeader: 'Degree',
      formatCell: (_spec, table, index) => {
        const row = table.rows[index] as NetNodeRow | undefined;
        return row ? String(row.value || row.degree) : '—';
      },
    },
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'network')) {
        if (input['axes'] !== undefined) {
          invalidOption('Network graph does not support axes', 'axes');
        }
        if (tooltip.trigger === 'axis') {
          invalidOption('Network graph uses item tooltips', 'tooltip.trigger');
        }
      }
      return undefined;
    },
    parseSource({ raw, path }) {
      const layout =
        raw['layout'] === undefined
          ? 'force'
          : checkEnum(raw['layout'], ['force', 'circular'], 'layout', joinPath(path, 'layout'));
      const { rows, rawData } = parseNetworkData(raw['data'], joinPath(path, 'data'));
      return {
        source: { kind: 'records', rows, rawData, dataKey: 'id' },
        encode: { x: 'name', y: 'value' },
        specFields: { layout },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'network' }>;
      return {
        coordinate: { type: 'cartesian' },
        marks: [
          { type: 'line', encode: { ...spec.encode } },
          { type: 'point', encode: { ...spec.encode } },
        ],
      };
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex,
      table,
      baseColor,
      paletteColor,
      states,
      theme,
      plot,
      measurer,
      nodeRef,
      hidden,
    } = ctx;
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    if (hidden?.has(s.id) || !table.rows.length || plot.width <= 0 || plot.height <= 0) {
      return { nodes, anchors };
    }
    const rows = table.rows as readonly NetNodeRow[];
    const links = rows[0]!.links;
    const layout = s.spec.type === 'network' && s.spec.layout === 'circular' ? 'circular' : 'force';
    const userStyle = (s.style ?? {}) as NetworkStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const linkColor =
      userStyle.linkColor !== undefined
        ? (resolveStyleColors(
            { stroke: userStyle.linkColor },
            theme,
            `series[${seriesIndex}].style.linkColor`,
          ).stroke ??
          theme.tokens['border'] ??
          '#cbd5e1')
        : (theme.tokens['border'] ?? '#cbd5e1');
    const linkWidth = userStyle.linkWidth ?? 1.5;

    const groupColors = new Map<string, string>();
    let maxVal = 0;
    let maxDeg = 1;
    rows.forEach((r) => {
      if (r.group !== undefined && !groupColors.has(r.group)) {
        groupColors.set(r.group, paletteColor(groupColors.size));
      }
      if (r.value > maxVal) maxVal = r.value;
      if (r.degree > maxDeg) maxDeg = r.degree;
    });
    const showLegend = groupColors.size > 1;
    const legendH = showLegend ? 24 : 0;
    const padX = 44;
    const padY = 28;
    const innerX = plot.x + padX;
    const innerY = plot.y + padY;
    const innerW = Math.max(1, plot.width - padX * 2);
    const innerH = Math.max(1, plot.height - padY * 2 - legendH);

    const xs = new Float64Array(rows.length);
    const ys = new Float64Array(rows.length);
    if (layout === 'circular') {
      const order = rows
        .map((_, i) => i)
        .sort((a, b) => (rows[a]!.group ?? '').localeCompare(rows[b]!.group ?? ''));
      const cx = innerX + innerW / 2;
      const cy = innerY + innerH / 2;
      const rad = Math.min(innerW, innerH) * 0.44;
      order.forEach((ni, k) => {
        const a = (k / rows.length) * TAU - Math.PI / 2;
        xs[ni] = round(cx + Math.cos(a) * rad);
        ys[ni] = round(cy + Math.sin(a) * rad);
      });
    } else {
      const sim = forceLayout(rows.length, links);
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (let i = 0; i < rows.length; i++) {
        if (sim.xs[i]! < minX) minX = sim.xs[i]!;
        if (sim.xs[i]! > maxX) maxX = sim.xs[i]!;
        if (sim.ys[i]! < minY) minY = sim.ys[i]!;
        if (sim.ys[i]! > maxY) maxY = sim.ys[i]!;
      }
      const spanX = Math.max(1, maxX - minX);
      const spanY = Math.max(1, maxY - minY);
      const cx = innerX + innerW / 2;
      const cy = innerY + innerH / 2;
      const midX = (minX + maxX) / 2;
      const midY = (minY + maxY) / 2;
      const scale = Math.min(innerW / spanX, innerH / spanY);
      for (let i = 0; i < rows.length; i++) {
        xs[i] = round(cx + (sim.xs[i]! - midX) * scale);
        ys[i] = round(cy + (sim.ys[i]! - midY) * scale);
      }
    }

    // Links first so nodes sit cleanly on top.
    let maxLink = 1;
    for (const l of links) if (l.value > maxLink) maxLink = l.value;
    links.forEach((l, li) => {
      const sw = round(linkWidth * (0.65 + (l.value / maxLink) * 1.35));
      nodes.push({
        kind: 'path',
        id: `link-${li}`,
        d: `M ${xs[l.source]!} ${ys[l.source]!} L ${xs[l.target]!} ${ys[l.target]!}`,
        style: { stroke: linkColor, strokeWidth: sw, opacity: 0.72 },
      });
    });

    const baseR = userStyle.nodeRadius ?? 8;
    const labelBox = labelGrid(plot, 4);
    const textColor = theme.tokens['text'] ?? '#0f172a';
    rows.forEach((row, i) => {
      const metric = maxVal > 0 ? row.value / maxVal : row.degree / maxDeg;
      const r = round(baseR * (0.72 + 0.65 * Math.sqrt(Math.max(0, metric))));
      const fill =
        resolved.fill ??
        (row.group !== undefined ? (groupColors.get(row.group) ?? baseColor) : baseColor);
      nodes.push({
        kind: 'circle',
        id: `node-${i}`,
        cx: xs[i]!,
        cy: ys[i]!,
        r,
        style: { fill, stroke: theme.background, strokeWidth: 2 },
        ref: nodeRef(i),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: row.id,
        x: xs[i]!,
        y: ys[i]!,
        color: fill,
        kind: 'circle',
        value: row.value || row.degree,
      });
      const txt = truncateLabel(row.name, 96, LABEL_FONT, measurer);
      const tw = measurer.measure(txt, LABEL_FONT).width + 4;
      const ly = round(ys[i]! + r + 10);
      if (txt && labelBox.reserve(xs[i]!, ly, tw)) {
        nodes.push(middleTextNode(txt, xs[i]!, ly, textColor, 'middle'));
      }
    });

    if (showLegend) {
      const entries = [...groupColors.entries()];
      const widths = entries.map(([label]) => 14 + measurer.measure(label, LABEL_FONT).width);
      const gap = 16;
      const totalW = widths.reduce((a, b) => a + b, 0) + gap * (entries.length - 1);
      let lx = round(plot.x + (plot.width - totalW) / 2);
      const ly = round(plot.y + plot.height - 10);
      entries.forEach(([label, col], idx) => {
        nodes.push(
          {
            kind: 'rect',
            x: lx,
            y: ly - 5,
            width: 10,
            height: 10,
            radius: 2,
            style: { fill: col },
          },
          middleTextNode(label, lx + 14, ly, textColor, 'start'),
        );
        lx += widths[idx]! + gap;
      });
    }

    return { nodes, anchors, meta: { seriesId: s.id, type: 'network', states } };
  },
};
