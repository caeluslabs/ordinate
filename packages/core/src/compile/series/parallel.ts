import type { ParallelStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import {
  checkArray,
  checkColor,
  checkGraphicStyle,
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
import { niceTicks } from '../../scales/ticks.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { LABEL_FONT, middleTextNode, pushGroupLegend, truncateLabel } from './helpers.js';

const PARALLEL_DIM_KEYS = /* @__PURE__ */ words('key name min max');
const PARALLEL_ROW_KEYS = /* @__PURE__ */ words('name group values');
const PARALLEL_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  lineWidth: checkPositive,
  axisColor: checkColor,
};

interface ResolvedDim {
  readonly key: string;
  readonly name: string;
  readonly min?: number;
  readonly max?: number;
}

interface ParallelRow extends Record<string, unknown> {
  readonly name: string;
  readonly group?: string;
  readonly values: Readonly<Record<string, number>>;
  readonly dims: readonly ResolvedDim[];
}

function parseDimensions(raw: unknown, path: string): ResolvedDim[] {
  const arr = checkArray(raw, path);
  if (arr.length < 2) invalidOption('Parallel coordinates require at least 2 dimensions', path);
  const seen = new Set<string>();
  return arr.map((el, i) => {
    const p = `${path}[${i}]`;
    let dim: ResolvedDim;
    if (typeof el === 'string') {
      const key = checkString(el, p);
      if (!key.trim()) invalidOption('Dimension key must be non-empty', p);
      dim = { key, name: key };
    } else if (isPlainObject(el)) {
      const obj = checkObj(el, PARALLEL_DIM_KEYS, 'parallel dimension', p);
      const key = checkString(obj['key'], joinPath(p, 'key'));
      if (!key.trim()) invalidOption('Dimension key must be non-empty', joinPath(p, 'key'));
      const name = obj['name'] === undefined ? key : checkString(obj['name'], joinPath(p, 'name'));
      const min =
        obj['min'] === undefined ? undefined : checkNumber(obj['min'], joinPath(p, 'min'));
      const max =
        obj['max'] === undefined ? undefined : checkNumber(obj['max'], joinPath(p, 'max'));
      if (min !== undefined && max !== undefined && min >= max) {
        invalidOption('Dimension min must be less than max', p);
      }
      dim = {
        key,
        name,
        ...(min !== undefined && { min }),
        ...(max !== undefined && { max }),
      };
    } else {
      invalidOption('Expected dimension key string or { key, name?, min?, max? }', p);
    }
    if (seen.has(dim.key)) invalidOption(`Duplicate dimension '${dim.key}'`, p);
    seen.add(dim.key);
    return dim;
  });
}

function formatTick(v: number): string {
  if (v === 0) return '0';
  return Math.abs(v) >= 100 ? String(Math.round(v)) : String(Number(v.toPrecision(3)));
}

/** Registered Scene IR compiler for multi-axis `parallel` coordinates plots. */
export const parallelSeriesCompiler: SeriesCompiler = {
  type: 'parallel',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style dimensions'),
    exclusiveMessage: 'Cannot mix parallel with other series',
    checkStyle: /* @__PURE__ */ styleValidator(PARALLEL_STYLE_SCHEMA),
    checkStateStyle: checkGraphicStyle,
    traits: {
      valueHeader: 'Values',
      readValue: (_spec, table) => (i) => {
        const row = table.rows[i] as ParallelRow | undefined;
        const firstDim = row?.dims[0]?.key;
        return row && firstDim ? (row.values[firstDim] ?? null) : null;
      },
      formatCell: (_spec, table, index) => {
        const row = table.rows[index] as ParallelRow | undefined;
        if (!row) return '—';
        const summary = row.dims
          .slice(0, 3)
          .map((d) => `${d.name}: ${formatTick(row.values[d.key]!)}`)
          .join(', ');
        return row.group ? `${row.group} (${summary})` : summary;
      },
    },
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'parallel')) {
        if (input['axes'] !== undefined) {
          invalidOption('Parallel coordinates do not support axes', 'axes');
        }
        if (tooltip.trigger === 'axis') {
          invalidOption('Parallel coordinates use item tooltips', 'tooltip.trigger');
        }
      }
      return undefined;
    },
    parseSource({ raw, path }) {
      const dims = parseDimensions(raw['dimensions'], joinPath(path, 'dimensions'));
      const dataPath = joinPath(path, 'data');
      const arr = checkArray(raw['data'], dataPath);
      if (!arr.length) invalidOption('Parallel coordinates require at least one datum', dataPath);
      const rows: ParallelRow[] = arr.map((el, i) => {
        const p = `${dataPath}[${i}]`;
        const obj = checkObj(el, PARALLEL_ROW_KEYS, 'parallel datum', p);
        const name =
          obj['name'] === undefined
            ? `Item ${i + 1}`
            : checkString(obj['name'], joinPath(p, 'name'));
        const group =
          obj['group'] === undefined ? undefined : checkString(obj['group'], joinPath(p, 'group'));
        const valuesObj = obj['values'];
        if (!isPlainObject(valuesObj)) {
          invalidOption('Expected values record on parallel datum', joinPath(p, 'values'));
        }
        const values: Record<string, number> = {};
        for (const dim of dims) {
          values[dim.key] = checkNumber(valuesObj[dim.key], joinPath(p, `values.${dim.key}`));
        }
        return {
          name,
          ...(group !== undefined && { group }),
          values,
          dims,
        };
      });
      return {
        source: { kind: 'records', rows, rawData: arr },
        encode: { x: 'name', y: 'group' },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'parallel' }>;
      return {
        coordinate: { type: 'parallel' },
        marks: [{ type: 'line', encode: { ...spec.encode } }],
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
    const rows = table.rows as readonly ParallelRow[];
    const dims = rows[0]!.dims;
    const userStyle = (s.style ?? {}) as ParallelStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const axisColor =
      userStyle.axisColor !== undefined
        ? (resolveStyleColors(
            { stroke: userStyle.axisColor },
            theme,
            `series[${seriesIndex}].style.axisColor`,
          ).stroke ??
          theme.tokens['border'] ??
          '#94a3b8')
        : (theme.tokens['border'] ?? '#94a3b8');
    const lineWidth = userStyle.lineWidth ?? 1.75;
    const opacity = userStyle.opacity ?? 0.72;

    const groupColors = new Map<string, string>();
    for (const row of rows) {
      if (row.group !== undefined && !groupColors.has(row.group)) {
        groupColors.set(row.group, paletteColor(groupColors.size));
      }
    }
    const showLegend = groupColors.size > 1 && ctx.showLegend !== false;
    const headerH = 34;
    const legendH = showLegend ? 24 : 8;
    const sidePad = 36;
    const axisTop = plot.y + headerH;
    const axisBottom = Math.max(axisTop + 1, plot.y + plot.height - legendH - 8);
    const axisH = Math.max(1, axisBottom - axisTop);
    const spanW = Math.max(1, plot.width - sidePad * 2);
    const axisXs = dims.map((_, di) => round(plot.x + sidePad + (di / (dims.length - 1)) * spanW));

    const scales = dims.map((dim) => {
      let min = dim.min ?? Infinity;
      let max = dim.max ?? -Infinity;
      if (dim.min === undefined || dim.max === undefined) {
        for (const row of rows) {
          const v = row.values[dim.key]!;
          if (dim.min === undefined && v < min) min = v;
          if (dim.max === undefined && v > max) max = v;
        }
      }
      if (min >= max) {
        if (dim.min !== undefined) max = min + 1;
        else if (dim.max !== undefined) min = max - 1;
        else {
          min -= 1;
          max += 1;
        }
      }
      const ticks = niceTicks(min, max, 4);
      const lo = dim.min ?? Math.min(min, ticks[0] ?? min);
      const hi = dim.max ?? Math.max(max, ticks.at(-1) ?? max);
      const safeHi = hi > lo ? hi : lo + 1;
      return {
        lo,
        hi: safeHi,
        ticks,
        toY: (v: number) =>
          round(
            Math.max(
              axisTop,
              Math.min(axisBottom, axisBottom - ((v - lo) / (safeHi - lo)) * axisH),
            ),
          ),
      };
    });

    // Data polylines behind axes so ticks stay legible.
    rows.forEach((row, i) => {
      const stroke =
        resolved.stroke ??
        (row.group !== undefined ? (groupColors.get(row.group) ?? baseColor) : baseColor);
      let d = '';
      let midX = axisXs[0]!;
      let midY = axisTop + axisH / 2;
      const midIdx = Math.floor(dims.length / 2);
      const pts: [number, number][] = [];
      dims.forEach((dim, di) => {
        const x = axisXs[di]!;
        const y = scales[di]!.toY(row.values[dim.key]!);
        pts.push([x, y]);
        d += d ? ` L ${x} ${y}` : `M ${x} ${y}`;
        if (di === midIdx) {
          midX = x;
          midY = y;
        }
      });
      // Thin ribbon polygon so hitTest catches pointer anywhere along the polyline.
      const hitRing: number[] = [];
      for (const [px, py] of pts) hitRing.push(px, round(py - 4));
      for (let k = pts.length - 1; k >= 0; k--) hitRing.push(pts[k]![0], round(pts[k]![1] + 4));
      nodes.push({
        kind: 'path',
        id: `parallel-${i}`,
        d,
        hitPolygons: [hitRing],
        style: { stroke, strokeWidth: lineWidth, opacity },
        ref: nodeRef(i),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keys[i]!,
        x: midX,
        y: midY,
        color: stroke,
        kind: 'circle',
        value: row.values[dims[0]!.key] ?? null,
      });
    });

    // Vertical spines, labels, and ticks
    const textColor = theme.tokens['text'] ?? '#0f172a';
    dims.forEach((dim, di) => {
      const ax = axisXs[di]!;
      const sc = scales[di]!;
      nodes.push(
        {
          kind: 'path',
          d: `M ${ax} ${round(axisTop)} L ${ax} ${round(axisBottom)}`,
          style: { stroke: axisColor, strokeWidth: 1.5 },
        },
        middleTextNode(
          truncateLabel(dim.name, Math.max(40, spanW / dims.length), LABEL_FONT, measurer),
          ax,
          round(plot.y + 11),
          textColor,
          'middle',
        ),
      );
      for (const t of sc.ticks) {
        if (t < sc.lo - 1e-6 || t > sc.hi + 1e-6) continue;
        const ty = sc.toY(t);
        const tickTxt = formatTick(t);
        const tw = measurer.measure(tickTxt, LABEL_FONT).width;
        nodes.push(
          {
            kind: 'path',
            d: `M ${round(ax - 3)} ${ty} L ${round(ax + 3)} ${ty}`,
            style: { stroke: axisColor, strokeWidth: 1 },
          },
          {
            kind: 'rect',
            x: round(ax - 6 - tw - 2),
            y: round(ty - 6),
            width: round(tw + 4),
            height: 12,
            radius: 2,
            style: { fill: theme.background, opacity: 0.84 },
          },
          middleTextNode(tickTxt, round(ax - 6), ty, theme.mutedText, 'end'),
        );
      }
    });

    pushGroupLegend(nodes, groupColors, plot, textColor, measurer, showLegend);

    return { nodes, anchors, meta: { seriesId: s.id, type: 'parallel', states } };
  },
};
