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
import {
  checkBarPieStyle,
  contrastText,
  LABEL_FONT,
  middleTextNode,
  pushGroupLegend,
  truncateLabel,
} from './helpers.js';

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

type Pt = readonly [number, number];

function roundedOrthPath(points: readonly Pt[], radius = 4): string {
  if (points.length < 2) return '';
  let d = `M ${round(points[0]![0])} ${round(points[0]![1])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1]!;
    const [cx, cy] = points[i]!;
    const [nx, ny] = points[i + 1]!;
    const l1 = Math.hypot(cx - px, cy - py);
    const l2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    if (r < 0.5) {
      d += ` L ${round(cx)} ${round(cy)}`;
      continue;
    }
    const sx = cx - ((cx - px) / l1) * r;
    const sy = cy - ((cy - py) / l1) * r;
    const ex = cx + ((nx - cx) / l2) * r;
    const ey = cy + ((ny - cy) / l2) * r;
    d += ` L ${round(sx)} ${round(sy)} Q ${round(cx)} ${round(cy)} ${round(ex)} ${round(ey)}`;
  }
  const last = points[points.length - 1]!;
  return `${d} L ${round(last[0])} ${round(last[1])}`;
}

/** Registered Scene IR compiler for timeline `gantt` charts with progress and dependencies. */
export const ganttSeriesCompiler: SeriesCompiler = {
  type: 'gantt',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style'),
    exclusiveMessage: 'Cannot mix gantt with other series',
    checkStyle: /* @__PURE__ */ styleValidator(GANTT_STYLE_SCHEMA),
    checkStateStyle: checkBarPieStyle,
    traits: {
      valueHeader: 'Progress',
      readValue: (_spec, table) => (i) => {
        const row = table.rows[i] as GanttRow | undefined;
        if (!row) return null;
        return row.progress !== undefined ? row.progress : (row.endMs - row.startMs) / 86_400_000;
      },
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
    const colorMap = new Map<string, string>();
    const legendGroups = new Map<string, string>();
    const rowById = new Map<string, number>();
    rows.forEach((row, i) => {
      if (row.startMs < minMs) minMs = row.startMs;
      if (row.endMs > maxMs) maxMs = row.endMs;
      maxLabelW = Math.max(maxLabelW, measurer.measure(row.name, LABEL_FONT).width);
      const colorKey = row.group ?? row.id;
      let col = colorMap.get(colorKey);
      if (col === undefined) {
        col = paletteColor(colorMap.size);
        colorMap.set(colorKey, col);
      }
      if (row.group !== undefined && !legendGroups.has(row.group)) {
        legendGroups.set(row.group, col);
      }
      rowById.set(row.id, i);
    });
    const span = Math.max(86_400_000, maxMs - minMs);
    const padMs = span * 0.04;
    const borderColor = theme.tokens['border'] ?? '#cbd5e1';
    const textColor = theme.tokens['text'] ?? '#0f172a';
    const showLegend = legendGroups.size > 1 && ctx.showLegend !== false;
    const legendH = showLegend ? 24 : 0;
    const headerH = 26;
    const bodyY = plot.y + headerH;
    const bodyH = Math.max(1, plot.height - headerH - legendH - 4);
    const labelW = Math.min(Math.max(82, maxLabelW + 18), plot.width * 0.3);
    const rightPad = Math.min(48, Math.max(36, plot.width * 0.1));
    const trackX = plot.x + labelW;
    const trackW = Math.max(1, plot.width - labelW - rightPad);
    const slot = bodyH / rows.length;
    const barH = Math.max(4, Math.min(userStyle.barHeight ?? 20, slot * 0.54));
    const diamondR = Math.max(6, Math.min(9, barH * 0.44));
    const scale = createTimeScale(
      [new Date(minMs - padMs), new Date(maxMs + padMs)],
      [trackX, trackX + trackW],
    );
    const ticks = scale.ticks(Math.max(3, Math.min(6, Math.floor(trackW / 76))));
    const bodyBottom = round(bodyY + bodyH);
    const rightLimit = plot.x + plot.width - 2;

    // Top timeline header band
    nodes.push(
      {
        kind: 'rect',
        x: round(plot.x),
        y: round(plot.y),
        width: round(plot.width),
        height: headerH,
        radius: 4,
        style: { fill: borderColor, opacity: 0.25 },
      },
      middleTextNode(
        'Task',
        round(plot.x + 10),
        round(plot.y + headerH / 2),
        theme.mutedText,
        'start',
      ),
    );

    // Alternating subtle row stripes & horizontal row dividers
    rows.forEach((_, i) => {
      const ry = round(bodyY + i * slot);
      if (i % 2 === 1) {
        nodes.push({
          kind: 'rect',
          x: round(plot.x),
          y: ry,
          width: round(plot.width),
          height: round(slot),
          style: { fill: borderColor, opacity: 0.14 },
        });
      }
      if (i > 0) {
        nodes.push({
          kind: 'path',
          d: `M ${round(plot.x)} ${ry} L ${round(plot.x + plot.width)} ${ry}`,
          style: { stroke: borderColor, strokeWidth: 1, opacity: 0.45 },
        });
      }
    });

    // Top header date ticks and vertical gridlines
    let lastTickX = -Infinity;
    ticks.forEach((dt) => {
      const tx = round(scale(dt.getTime()));
      if (tx < trackX - 1 || tx > trackX + trackW + 1) return;
      nodes.push({
        kind: 'path',
        d: `M ${tx} ${round(bodyY)} L ${tx} ${bodyBottom}`,
        style: { stroke: borderColor, strokeWidth: 1, opacity: 0.5 },
      });
      if (tx - lastTickX >= 54) {
        nodes.push(
          middleTextNode(
            fmtDate(dt.getTime()),
            tx,
            round(plot.y + headerH / 2),
            theme.mutedText,
            'middle',
          ),
        );
        lastTickX = tx;
      }
    });

    // Crisp header bottom border and left task-column divider
    nodes.push(
      {
        kind: 'path',
        d: `M ${round(plot.x)} ${round(bodyY)} L ${round(plot.x + plot.width)} ${round(bodyY)}`,
        style: { stroke: borderColor, strokeWidth: 1 },
      },
      {
        kind: 'path',
        d: `M ${round(trackX)} ${round(plot.y)} L ${round(trackX)} ${bodyBottom}`,
        style: { stroke: borderColor, strokeWidth: 1 },
      },
    );

    // Precompute task geometry for dependency arrows
    const boxes = rows.map((row, i) => {
      const cy = bodyY + (i + 0.5) * slot;
      const x0 = scale(row.startMs);
      const x1 = scale(row.endMs);
      const isMilestone = row.startMs === row.endMs;
      const exitX = isMilestone ? x0 + diamondR : x1;
      const enterX = isMilestone ? x0 - diamondR - 1 : x0 - 1;
      return { x0, x1, cy, isMilestone, exitX, enterX };
    });

    // Draw rounded orthogonal dependency arrows behind task bars
    const isBlocked = (x: number, fromIdx: number, toIdx: number) => {
      const lo = Math.min(fromIdx, toIdx);
      const hi = Math.max(fromIdx, toIdx);
      for (let k = lo + 1; k < hi; k++) {
        const b = boxes[k]!;
        const pad = b.isMilestone ? diamondR + 4 : 4;
        if (x >= b.x0 - pad && x <= b.x1 + pad) return true;
      }
      return false;
    };

    const stub = 8;
    const lead = 9;
    const outgoing = new Set<number>();
    rows.forEach((row, i) => {
      const target = boxes[i]!;
      for (const depId of row.dependsOn) {
        const srcIdx = rowById.get(depId);
        if (srcIdx === undefined) continue;
        outgoing.add(srcIdx);
        const src = boxes[srcIdx]!;
        const startX = round(src.exitX);
        const startY = round(src.cy);
        const tipX = round(target.enterX);
        const endY = round(target.cy);
        const endX = round(tipX - 5);
        const dir = i > srcIdx ? 1 : -1;
        let pts: Pt[];
        if (tipX >= startX + stub + lead) {
          const candidates = [round(startX + stub), round(tipX - lead), round((startX + endX) / 2)];
          const clearX = candidates.find((cx) => !isBlocked(cx, srcIdx, i));
          if (clearX !== undefined) {
            pts = [
              [startX, startY],
              [clearX, startY],
              [clearX, endY],
              [endX, endY],
            ];
          } else {
            const gutterY = round(target.cy - dir * slot * 0.5);
            const dropX = round(Math.min(startX + stub, tipX - lead));
            pts = [
              [startX, startY],
              [dropX, startY],
              [dropX, gutterY],
              [round(tipX - lead), gutterY],
              [round(tipX - lead), endY],
              [endX, endY],
            ];
          }
        } else {
          const gutterY = round(
            Math.abs(i - srcIdx) === 1 ? (startY + endY) / 2 : target.cy - dir * slot * 0.5,
          );
          const outX = round(startX + stub);
          const inX = round(Math.max(trackX + 2, tipX - lead));
          pts = [
            [startX, startY],
            [outX, startY],
            [outX, gutterY],
            [inX, gutterY],
            [inX, endY],
            [endX, endY],
          ];
        }
        nodes.push(
          {
            kind: 'path',
            d: roundedOrthPath(pts, 4),
            style: { stroke: depColor, strokeWidth: 1.25, opacity: 0.82 },
          },
          {
            kind: 'path',
            d: `M ${round(tipX - 5)} ${round(endY - 3)} L ${tipX} ${endY} L ${round(tipX - 5)} ${round(endY + 3)} Z`,
            style: { fill: depColor, opacity: 0.9 },
          },
        );
      }
    });

    // Draw labels, opaque-backed bars, progress overlays, milestones, and value labels
    rows.forEach((row, i) => {
      const { x0, x1, cy, isMilestone } = boxes[i]!;
      const label = truncateLabel(row.name, labelW - 18, LABEL_FONT, measurer);
      nodes.push(middleTextNode(label, round(trackX - 12), round(cy), textColor, 'end'));
      const fill = resolved.fill ?? colorMap.get(row.group ?? row.id) ?? baseColor;
      if (isMilestone) {
        nodes.push({
          kind: 'circle',
          id: `task-${i}`,
          shape: 'diamond',
          cx: round(x0),
          cy: round(cy),
          r: round(diamondR),
          style: { ...resolved, fill, stroke: theme.background, strokeWidth: 2 },
          ref: nodeRef(i),
        });
        const mLabel = fmtDate(row.startMs);
        const mX = round(x0 + diamondR + 7);
        if (mX + measurer.measure(mLabel, LABEL_FONT).width <= rightLimit) {
          nodes.push(middleTextNode(mLabel, mX, round(cy), theme.mutedText, 'start'));
        }
      } else {
        const w = Math.max(6, x1 - x0);
        const barY = round(cy - barH / 2);
        const r = round(Math.min(radius, barH / 2, w / 2));
        if (row.progress !== undefined) {
          nodes.push(
            {
              kind: 'rect',
              x: round(x0),
              y: barY,
              width: round(w),
              height: round(barH),
              radius: r,
              style: { fill: theme.background },
            },
            {
              kind: 'rect',
              id: `task-${i}`,
              x: round(x0),
              y: barY,
              width: round(w),
              height: round(barH),
              radius: r,
              style: { ...resolved, fill, opacity: 0.22 },
              ref: nodeRef(i),
            },
          );
          if (row.progress > 0) {
            const progW = Math.min(w, Math.max(2, w * row.progress));
            nodes.push({
              kind: 'rect',
              x: round(x0),
              y: barY,
              width: round(progW),
              height: round(barH),
              radius: round(Math.min(r, progW / 2)),
              style: { fill: progressFill ?? fill },
              ref: nodeRef(i),
            });
          }
          nodes.push({
            kind: 'rect',
            x: round(x0),
            y: barY,
            width: round(w),
            height: round(barH),
            radius: r,
            style: { stroke: fill, strokeWidth: 1, opacity: 0.48 },
          });
          const pctLabel = `${Math.round(row.progress * 100)}%`;
          const pctW = measurer.measure(pctLabel, LABEL_FONT).width;
          const progW = row.progress > 0 ? Math.min(w, Math.max(2, w * row.progress)) : 0;
          const progColor = progressFill ?? fill;
          const outX = round(x0 + w + 7);
          if (!outgoing.has(i) && outX + pctW <= rightLimit) {
            nodes.push(middleTextNode(pctLabel, outX, round(cy), theme.mutedText, 'start'));
          } else if (progW >= pctW + 8) {
            nodes.push(
              middleTextNode(
                pctLabel,
                round(x0 + progW - 6),
                round(cy),
                contrastText(progColor),
                'end',
              ),
            );
          } else if (w - progW >= pctW + 8) {
            nodes.push(middleTextNode(pctLabel, round(x0 + w - 6), round(cy), textColor, 'end'));
          } else if (w >= pctW + 6) {
            nodes.push(
              middleTextNode(
                pctLabel,
                round(x0 + w / 2),
                round(cy),
                row.progress >= 0.5 ? contrastText(progColor) : textColor,
                'middle',
              ),
            );
          }
        } else {
          nodes.push({
            kind: 'rect',
            id: `task-${i}`,
            x: round(x0),
            y: barY,
            width: round(w),
            height: round(barH),
            radius: r,
            style: { ...resolved, fill },
            ref: nodeRef(i),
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
        kind: isMilestone ? 'circle' : 'rect',
        value: row.progress !== undefined ? row.progress : (row.endMs - row.startMs) / 86_400_000,
      });
    });

    pushGroupLegend(nodes, legendGroups, plot, textColor, measurer, showLegend);

    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'gantt', states },
    };
  },
};
