import type { GanttStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import {
  checkArray,
  checkColor,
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
import { createTimeScale } from '../../scales/time.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { LABEL_FONT, middleTextNode, truncateLabel } from './helpers.js';

const GANTT_TASK_KEYS = /* @__PURE__ */ words('id name start end progress group dependsOn');
const GANTT_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  borderRadius: (v, p) => checkNumber(v, p, 0),
  barHeight: checkPositive,
  progressColor: checkColor,
  dependencyColor: checkColor,
};

type GanttRow = {
  readonly id: string;
  readonly name: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly start: string | number | Date;
  readonly end: string | number | Date;
  readonly progress?: number;
  readonly group?: string;
  readonly dependsOn: readonly string[];
};

function parseTimestamp(input: unknown, path: string): number {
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

function parseGanttData(input: unknown, path: string) {
  const arr = checkArray(input, path);
  if (!arr.length) invalidOption('Gantt chart requires at least one task', path);
  const rows: GanttRow[] = [];
  const rawData: Record<string, unknown>[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < arr.length; i++) {
    const p = `${path}[${i}]`;
    const item = checkObj(arr[i], GANTT_TASK_KEYS, 'gantt task field', p);
    const id = checkString(item['id'], joinPath(p, 'id'));
    if (ids.has(id)) invalidOption(`Duplicate task id '${id}'`, joinPath(p, 'id'));
    ids.add(id);
    const name = checkString(item['name'], joinPath(p, 'name'));
    const startMs = parseTimestamp(item['start'], joinPath(p, 'start'));
    const endMs = parseTimestamp(item['end'], joinPath(p, 'end'));
    if (startMs > endMs) invalidOption('Task start must be <= end', joinPath(p, 'end'));
    const progress =
      item['progress'] === undefined
        ? undefined
        : checkNumber(item['progress'], joinPath(p, 'progress'), 0, 1);
    const group =
      item['group'] === undefined ? undefined : checkString(item['group'], joinPath(p, 'group'));
    const dependsOn =
      item['dependsOn'] === undefined
        ? []
        : checkArray(item['dependsOn'], joinPath(p, 'dependsOn')).map((d, di) =>
            checkString(d, `${p}.dependsOn[${di}]`),
          );
    rows.push({
      id,
      name,
      startMs,
      endMs,
      start: item['start'] as string | number | Date,
      end: item['end'] as string | number | Date,
      ...(progress !== undefined && { progress }),
      ...(group !== undefined && { group }),
      dependsOn,
    });
    rawData.push(item);
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    for (const dep of row.dependsOn) {
      if (dep === row.id) {
        invalidOption(`Task '${row.id}' cannot depend on itself`, `${path}[${i}].dependsOn`);
      }
      if (!ids.has(dep)) {
        invalidOption(`Unknown dependency task '${dep}'`, `${path}[${i}].dependsOn`);
      }
    }
  }
  return { rows, rawData };
}

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Registered Scene IR compiler for timeline `gantt` charts with progress and dependencies. */
export const ganttSeriesCompiler: SeriesCompiler = {
  type: 'gantt',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style'),
    exclusiveMessage: 'Cannot mix gantt with other series',
    checkStyle: /* @__PURE__ */ styleValidator(GANTT_STYLE_SCHEMA),
    checkStateStyle: /* @__PURE__ */ styleValidator(GANTT_STYLE_SCHEMA),
    traits: {
      valueHeader: 'Progress',
      formatCell: (_spec, table, index) => {
        const row = table.rows[index] as GanttRow | undefined;
        if (!row) return '—';
        const span =
          row.startMs === row.endMs
            ? `${fmtDate(row.startMs)} (milestone)`
            : `${fmtDate(row.startMs)}–${fmtDate(row.endMs)}`;
        return row.progress !== undefined ? `${span} · ${Math.round(row.progress * 100)}%` : span;
      },
    },
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'gantt')) {
        if (input['axes'] !== undefined) invalidOption('Gantt does not support axes', 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption('Gantt uses item tooltips', 'tooltip.trigger');
        }
      }
      return undefined;
    },
    parseSource({ raw, path }) {
      const { rows, rawData } = parseGanttData(raw['data'], joinPath(path, 'data'));
      return {
        source: { kind: 'records', rows, rawData, dataKey: 'id' },
        encode: { x: 'start', y: 'name' },
      };
    },
    compose() {
      return {
        coordinate: { type: 'cartesian', transpose: true },
        marks: [
          { type: 'rect', encode: { x: 'start', y: 'name' } },
          { type: 'point', encode: { x: 'start', y: 'name' } },
          { type: 'line', encode: { x: 'start', y: 'name' } },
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
      states,
      theme,
      plot,
      measurer,
      nodeRef,
      paletteColor,
      hidden,
    } = ctx;
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'gantt' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes, anchors };
    }
    const rows = table.rows as readonly GanttRow[];
    const userStyle = (s.style ?? {}) as GanttStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const radius = userStyle.borderRadius ?? 4;
    const depColor =
      userStyle.dependencyColor !== undefined
        ? (resolveStyleColors(
            { stroke: userStyle.dependencyColor },
            theme,
            `series[${seriesIndex}].style.dependencyColor`,
          ).stroke ?? theme.mutedText)
        : theme.mutedText;
    const progressFill =
      userStyle.progressColor !== undefined
        ? resolveStyleColors(
            { fill: userStyle.progressColor },
            theme,
            `series[${seriesIndex}].style.progressColor`,
          ).fill
        : undefined;

    let minMs = Infinity,
      maxMs = -Infinity,
      maxLabelW = 0;
    const groupColors = new Map<string, string>();
    const rowById = new Map<string, number>();
    rows.forEach((row, i) => {
      if (row.startMs < minMs) minMs = row.startMs;
      if (row.endMs > maxMs) maxMs = row.endMs;
      maxLabelW = Math.max(maxLabelW, measurer.measure(row.name, LABEL_FONT).width);
      const colorKey = row.group ?? row.id;
      if (!groupColors.has(colorKey)) {
        groupColors.set(colorKey, paletteColor(groupColors.size));
      }
      rowById.set(row.id, i);
    });
    const span = Math.max(86_400_000, maxMs - minMs);
    const padMs = span * 0.04;
    const labelW = Math.min(Math.max(72, maxLabelW + 14), plot.width * 0.34);
    const axisH = 22;
    const trackX = plot.x + labelW;
    const trackW = Math.max(1, plot.width - labelW - 10);
    const trackH = Math.max(1, plot.height - axisH - 4);
    const slot = trackH / rows.length;
    const barH = Math.max(8, Math.min(userStyle.barHeight ?? 24, slot * 0.62));
    const scale = createTimeScale(
      [new Date(minMs - padMs), new Date(maxMs + padMs)],
      [trackX, trackX + trackW],
    );
    const ticks = scale.ticks(Math.max(3, Math.min(6, Math.floor(trackW / 80))));

    // Alternating subtle row stripes
    rows.forEach((_, i) => {
      if (i % 2 === 1) {
        nodes.push({
          kind: 'rect',
          x: round(plot.x),
          y: round(plot.y + i * slot),
          width: round(plot.width),
          height: round(slot),
          style: { fill: theme.tokens['border'] ?? '#e2e8f0', opacity: 0.22 },
        });
      }
    });

    // Vertical date gridlines and axis ticks
    const axisY = round(plot.y + trackH);
    ticks.forEach((dt) => {
      const tx = round(scale(dt.getTime()));
      if (tx < trackX - 1 || tx > trackX + trackW + 1) return;
      nodes.push(
        {
          kind: 'path',
          d: `M ${tx} ${round(plot.y)} L ${tx} ${axisY}`,
          style: { stroke: theme.tokens['border'] ?? '#e2e8f0', strokeWidth: 1, opacity: 0.7 },
        },
        middleTextNode(fmtDate(dt.getTime()), tx, axisY + 13, theme.mutedText, 'middle'),
      );
    });
    nodes.push({
      kind: 'path',
      d: `M ${round(trackX)} ${axisY} L ${round(trackX + trackW)} ${axisY}`,
      style: { stroke: theme.tokens['border'] ?? '#cbd5e1', strokeWidth: 1 },
    });

    // Precompute task geometry for dependency arrows
    const boxes = rows.map((row, i) => {
      const cy = plot.y + (i + 0.5) * slot;
      const x0 = scale(row.startMs);
      const x1 = scale(row.endMs);
      return { x0, x1, cy };
    });

    // Draw elbow dependency arrows behind task bars
    rows.forEach((row, i) => {
      const target = boxes[i]!;
      for (const depId of row.dependsOn) {
        const srcIdx = rowById.get(depId);
        if (srcIdx === undefined) continue;
        const src = boxes[srcIdx]!;
        const startX = round(src.x1);
        const startY = round(src.cy);
        const endX = round(target.x0);
        const endY = round(target.cy);
        const midX = round(Math.max(startX + 6, endX - 6));
        const d =
          startX <= endX - 6
            ? `M ${startX} ${startY} L ${midX} ${startY} L ${midX} ${endY} L ${endX} ${endY}`
            : `M ${startX} ${startY} L ${startX + 8} ${startY} L ${startX + 8} ${round(
                (startY + endY) / 2,
              )} L ${endX - 8} ${round((startY + endY) / 2)} L ${endX - 8} ${endY} L ${endX} ${endY}`;
        nodes.push(
          { kind: 'path', d, style: { stroke: depColor, strokeWidth: 1.25 } },
          {
            kind: 'path',
            d: `M ${round(endX - 4)} ${round(endY - 3)} L ${endX} ${endY} L ${round(endX - 4)} ${round(endY + 3)}`,
            style: { stroke: depColor, strokeWidth: 1.25 },
          },
        );
      }
    });

    // Draw labels, bars, progress overlays, and milestones
    rows.forEach((row, i) => {
      const { x0, x1, cy } = boxes[i]!;
      const label = truncateLabel(row.name, labelW - 10, LABEL_FONT, measurer);
      nodes.push(middleTextNode(label, trackX - 10, cy, theme.tokens['text'] ?? '#0f172a', 'end'));
      const fill = resolved.fill ?? groupColors.get(row.group ?? row.id) ?? baseColor;
      if (row.startMs === row.endMs) {
        nodes.push({
          kind: 'circle',
          id: `task-${i}`,
          shape: 'diamond',
          cx: round(x0),
          cy: round(cy),
          r: round(Math.max(6, barH * 0.4)),
          style: { ...resolved, fill },
          ref: nodeRef(i),
        });
      } else {
        const w = Math.max(4, x1 - x0);
        nodes.push({
          kind: 'rect',
          id: `task-${i}`,
          x: round(x0),
          y: round(cy - barH / 2),
          width: round(w),
          height: round(barH),
          radius,
          style: {
            ...resolved,
            fill,
            opacity: row.progress !== undefined ? 0.42 : (resolved.opacity ?? 1),
          },
          ref: nodeRef(i),
        });
        if (row.progress !== undefined && row.progress > 0) {
          nodes.push({
            kind: 'rect',
            x: round(x0),
            y: round(cy - barH / 2),
            width: round(Math.max(2, w * row.progress)),
            height: round(barH),
            radius,
            style: { fill: progressFill ?? fill },
          });
        }
      }
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keyed ? table.keys[i]! : row.id,
        x: round((x0 + x1) / 2),
        y: round(cy),
        color: fill,
        kind: row.startMs === row.endMs ? 'circle' : 'rect',
        value: row.progress !== undefined ? row.progress : (row.endMs - row.startMs) / 86_400_000,
      });
    });

    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'gantt', states },
    };
  },
};
