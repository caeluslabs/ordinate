import type { TimelineStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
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
import { createTimeScale } from '../../scales/time.js';
import type { SceneNode } from '../../scene/types.js';
import { labelGrid } from '../label-grid.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { LABEL_FONT, middleTextNode, pushGroupLegend, truncateLabel } from './helpers.js';

const TIMELINE_KEYS = /* @__PURE__ */ words('id date title description group');
const TIMELINE_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  lineColor: checkColor,
  dotRadius: checkPositive,
};

interface TimelineRow extends Record<string, unknown> {
  readonly id: string;
  readonly ms: number;
  readonly title: string;
  readonly description?: string;
  readonly group?: string;
}

function parseMs(input: unknown, path: string): number {
  if (input instanceof Date) {
    const ms = input.getTime();
    if (!Number.isFinite(ms)) invalidOption('Invalid Date', path);
    return ms;
  }
  if (typeof input === 'number') return checkNumber(input, path);
  if (typeof input === 'string') {
    const ms = Date.parse(input);
    if (!Number.isFinite(ms)) invalidOption('Invalid date string', path);
    return ms;
  }
  invalidOption('Expected date string, timestamp, or Date', path);
}

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Registered Scene IR compiler for chronological milestone `timeline` charts. */
export const timelineSeriesCompiler: SeriesCompiler = {
  type: 'timeline',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style'),
    exclusiveMessage: 'Cannot mix timeline with other series',
    checkStyle: /* @__PURE__ */ styleValidator(TIMELINE_STYLE_SCHEMA),
    checkStateStyle: checkGraphicStyle,
    traits: {
      valueHeader: 'Date',
      readValue: (_spec, table) => (i) => (table.rows[i] as TimelineRow | undefined)?.ms ?? null,
      formatCell: (_spec, table, index) => {
        const row = table.rows[index] as TimelineRow | undefined;
        return row ? fmtDate(row.ms) : '—';
      },
    },
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'timeline')) {
        if (input['axes'] !== undefined)
          invalidOption('Timeline chart does not support axes', 'axes');
        if (tooltip.trigger === 'axis')
          invalidOption('Timeline chart uses item tooltips', 'tooltip.trigger');
      }
      return undefined;
    },
    parseSource({ raw, path }) {
      const dataPath = joinPath(path, 'data');
      const arr = checkArray(raw['data'], dataPath);
      if (!arr.length) invalidOption('Timeline chart requires at least one event', dataPath);
      const ids = new Set<string>();
      const rows: TimelineRow[] = arr.map((el, i) => {
        const p = `${dataPath}[${i}]`;
        const item = checkObj(el, TIMELINE_KEYS, 'timeline event field', p);
        const id =
          item['id'] === undefined ? `event-${i}` : checkString(item['id'], joinPath(p, 'id'));
        if (ids.has(id)) invalidOption(`Duplicate event id '${id}'`, joinPath(p, 'id'));
        ids.add(id);
        const ms = parseMs(item['date'], joinPath(p, 'date'));
        const title = checkString(item['title'], joinPath(p, 'title'));
        if (!title.trim()) invalidOption('Event title must be non-empty', joinPath(p, 'title'));
        const description =
          item['description'] === undefined
            ? undefined
            : checkString(item['description'], joinPath(p, 'description'));
        const group =
          item['group'] === undefined
            ? undefined
            : checkString(item['group'], joinPath(p, 'group'));
        return {
          id,
          ms,
          title,
          ...(description !== undefined && { description }),
          ...(group !== undefined && { group }),
        };
      });
      return {
        source: { kind: 'records', rows, rawData: arr, dataKey: 'id' },
        encode: { x: 'ms', y: 'title' },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'timeline' }>;
      return {
        coordinate: { type: 'cartesian' },
        marks: [
          { type: 'line', encode: { ...spec.encode } },
          { type: 'point', encode: { ...spec.encode } },
          { type: 'text', encode: { ...spec.encode, text: 'title' } },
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
    const rows = table.rows as readonly TimelineRow[];
    const userStyle = (s.style ?? {}) as TimelineStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const lineColor =
      userStyle.lineColor !== undefined
        ? (resolveStyleColors(
            { stroke: userStyle.lineColor },
            theme,
            `series[${seriesIndex}].style.lineColor`,
          ).stroke ??
          theme.tokens['border'] ??
          '#cbd5e1')
        : (theme.tokens['border'] ?? '#cbd5e1');
    const dotR = userStyle.dotRadius ?? 6.5;

    const groupColors = new Map<string, string>();
    let minMs = Infinity;
    let maxMs = -Infinity;
    rows.forEach((r) => {
      if (r.group !== undefined && !groupColors.has(r.group)) {
        groupColors.set(r.group, paletteColor(groupColors.size));
      }
      if (r.ms < minMs) minMs = r.ms;
      if (r.ms > maxMs) maxMs = r.ms;
    });
    const showLegend = groupColors.size > 1 && ctx.showLegend !== false;
    const legendH = showLegend ? 24 : 0;
    const sidePad = Math.min(48, Math.max(24, plot.width * 0.14));
    const trackX0 = plot.x + sidePad;
    const trackX1 = Math.max(trackX0 + 1, plot.x + plot.width - sidePad);
    const spineY = round(plot.y + (plot.height - legendH) / 2);
    const spanMs = Math.max(86_400_000, maxMs - minMs);
    const padMs = spanMs * 0.08;
    const scale = createTimeScale(
      [new Date(minMs - padMs), new Date(maxMs + padMs)],
      [trackX0, trackX1],
    );

    // Central horizontal timeline spine
    nodes.push({
      kind: 'path',
      id: 'spine',
      d: `M ${round(trackX0 - 16)} ${spineY} L ${round(trackX1 + 16)} ${spineY}`,
      style: { stroke: lineColor, strokeWidth: 2 },
    });

    // Subtle UTC axis ticks directly on the spine
    const tickCount = Math.max(3, Math.min(6, Math.floor((trackX1 - trackX0) / 90)));
    for (const dt of scale.ticks(tickCount)) {
      const tx = round(scale(dt.getTime()));
      if (tx < trackX0 - 8 || tx > trackX1 + 8) continue;
      nodes.push({
        kind: 'path',
        d: `M ${tx} ${spineY - 4} L ${tx} ${spineY + 4}`,
        style: { stroke: lineColor, strokeWidth: 1.5 },
      });
    }

    const order = rows.map((_, i) => i).sort((a, b) => rows[a]!.ms - rows[b]!.ms);
    const maxStem = Math.max(18, Math.min(82, (plot.height - legendH) * 0.34 - 16));
    const textColor = theme.tokens['text'] ?? '#0f172a';
    const labelBox = labelGrid(plot, 4);
    const seenDates = new Map<number, number>();

    order.forEach((origIdx, rank) => {
      const row = rows[origIdx]!;
      const dup = seenDates.get(row.ms) ?? 0;
      seenDates.set(row.ms, dup + 1);
      const x = round(
        Math.max(
          plot.x + dotR + 2,
          Math.min(plot.x + plot.width - dotR - 2, scale(row.ms) + dup * (dotR * 2 + 2)),
        ),
      );
      const above = rank % 2 === 0;
      const tier = Math.floor(rank / 2) % 2;
      const stemLen = round(maxStem * (tier === 0 ? 0.56 : 0.96));
      const dir = above ? -1 : 1;
      const endY = round(spineY + dir * stemLen);
      const fill =
        resolved.fill ??
        (row.group !== undefined ? (groupColors.get(row.group) ?? baseColor) : baseColor);

      nodes.push(
        {
          kind: 'path',
          d: `M ${x} ${spineY} L ${x} ${endY}`,
          style: { stroke: fill, strokeWidth: 1.5, opacity: 0.75 },
        },
        {
          kind: 'circle',
          id: `event-${origIdx}`,
          cx: x,
          cy: spineY,
          r: dotR,
          style: { stroke: theme.background, strokeWidth: 2, ...resolved, fill },
          ref: nodeRef(origIdx),
        },
      );
      anchors.push({
        seriesId: s.id,
        dataIndex: origIdx,
        key: row.id,
        x,
        y: spineY,
        color: fill,
        kind: 'circle',
        value: row.ms,
      });

      const title = truncateLabel(row.title, 110, LABEL_FONT, measurer);
      const dateStr = fmtDate(row.ms);
      const titleY = round(endY + dir * (above ? 18 : 10));
      const dateY = round(endY + dir * (above ? 6 : 23));
      const boxW = Math.max(
        measurer.measure(title, LABEL_FONT).width,
        measurer.measure(dateStr, LABEL_FONT).width,
      );
      const lx = round(
        Math.max(plot.x + boxW / 2 + 2, Math.min(plot.x + plot.width - boxW / 2 - 2, x)),
      );
      if (labelBox.reserve(lx, (titleY + dateY) / 2, boxW + 6)) {
        nodes.push(
          middleTextNode(title, lx, titleY, textColor, 'middle'),
          middleTextNode(dateStr, lx, dateY, theme.mutedText, 'middle'),
        );
      }
    });

    pushGroupLegend(nodes, groupColors, plot, textColor, measurer, showLegend);

    return { nodes, anchors, meta: { seriesId: s.id, type: 'timeline', states } };
  },
};
