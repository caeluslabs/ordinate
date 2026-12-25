import type { MarimekkoStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import {
  checkArray,
  checkGraphicStyle,
  checkNumber,
  checkObj,
  checkString,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  styleValidator,
  vNum0,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import {
  contrastText,
  LABEL_FONT,
  middleTextNode,
  pushGroupLegend,
  truncateLabel,
} from './helpers.js';

const COL_KEYS = /* @__PURE__ */ words('name segments');
const SEG_KEYS = /* @__PURE__ */ words('name value');
const MK_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  gap: (v, p) => checkNumber(v, p, 0),
  borderRadius: vNum0,
};

type MekkoRow = {
  readonly column: string;
  readonly segment: string;
  readonly value: number;
  readonly colIndex: number;
  readonly colTotal: number;
};

/** Registered Scene IR compiler for variable-width proportional `marimekko` mosaic charts. */
export const marimekkoSeriesCompiler: SeriesCompiler = {
  type: 'marimekko',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style'),
    exclusiveMessage: 'Cannot mix marimekko with other series',
    checkStyle: /* @__PURE__ */ styleValidator(MK_STYLE_SCHEMA),
    checkStateStyle: checkGraphicStyle,
    traits: {
      valueHeader: 'Value',
      formatCell: (_spec, table, index, fmt, format) => {
        const row = table.rows[index] as MekkoRow | undefined;
        if (!row) return '—';
        const pct = row.colTotal > 0 ? Math.round((row.value / row.colTotal) * 100) : 0;
        return `${row.segment}: ${format(row.value, fmt)} (${pct}%)`;
      },
    },
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'marimekko')) {
        if (input['axes'] !== undefined) invalidOption('marimekko does not support axes', 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption('marimekko uses item tooltips', 'tooltip.trigger');
        }
      }
      return undefined;
    },
    parseSource({ raw, path }) {
      const dp = joinPath(path, 'data');
      const cols = checkArray(raw['data'], dp);
      if (!cols.length) invalidOption('Marimekko requires at least one column', dp);
      const rows: MekkoRow[] = [];
      const rawData: Record<string, unknown>[] = [];
      for (let ci = 0; ci < cols.length; ci++) {
        const cp = `${dp}[${ci}]`;
        const col = checkObj(cols[ci], COL_KEYS, 'marimekko column field', cp);
        const colName = checkString(col['name'], joinPath(cp, 'name'));
        const segs = checkArray(col['segments'], joinPath(cp, 'segments'));
        if (!segs.length) {
          invalidOption('Marimekko column requires at least one segment', joinPath(cp, 'segments'));
        }
        const parsedSegs: { name: string; value: number }[] = [];
        let colTotal = 0;
        for (let si = 0; si < segs.length; si++) {
          const sp = `${cp}.segments[${si}]`;
          const seg = checkObj(segs[si], SEG_KEYS, 'marimekko segment field', sp);
          const name = checkString(seg['name'], joinPath(sp, 'name'));
          const value = checkNumber(seg['value'], joinPath(sp, 'value'), 0);
          parsedSegs.push({ name, value });
          colTotal += value;
        }
        if (colTotal <= 0) {
          invalidOption(
            `Marimekko column '${colName}' total must be > 0`,
            joinPath(cp, 'segments'),
          );
        }
        for (const seg of parsedSegs) {
          rows.push({
            column: colName,
            segment: seg.name,
            value: seg.value,
            colIndex: ci,
            colTotal,
          });
          rawData.push({ column: colName, segment: seg.name, value: seg.value });
        }
      }
      return {
        source: { kind: 'records', rows, rawData },
        encode: { x: 'column', y: 'value', color: 'segment' },
      };
    },
    compose() {
      return {
        coordinate: { type: 'cartesian' },
        marks: [{ type: 'rect', encode: { x: 'column', y: 'value', color: 'segment' } }],
      };
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      states,
      theme,
      plot,
      measurer,
      paletteColor,
      nodeRef,
      hidden,
    } = ctx;
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'marimekko' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes: [], anchors: [] };
    }
    const rows = table.rows as readonly MekkoRow[];
    const userStyle = (s.style ?? {}) as MarimekkoStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${idx}].style`);
    const gap = userStyle.gap ?? 2;
    const radius = userStyle.borderRadius ?? 2;

    const colGroups = new Map<
      number,
      { name: string; total: number; items: { row: MekkoRow; i: number }[] }
    >();
    const segColors = new Map<string, string>();
    rows.forEach((row, i) => {
      if (!segColors.has(row.segment)) segColors.set(row.segment, paletteColor(segColors.size));
      let g = colGroups.get(row.colIndex);
      if (!g) {
        g = { name: row.column, total: row.colTotal, items: [] };
        colGroups.set(row.colIndex, g);
      }
      g.items.push({ row, i });
    });

    const cols = [...colGroups.values()];
    const grandTotal = cols.reduce((a, c) => a + c.total, 0);
    if (grandTotal <= 0) return { nodes: [], anchors: [] };

    const showLegend = segColors.size > 1 && ctx.showLegend !== false;
    const leftAxisW = 38;
    const topH = 30;
    const legendH = showLegend ? 24 : 0;
    const innerX = plot.x + leftAxisW;
    const innerY = plot.y + topH;
    const innerW = Math.max(1, plot.width - leftAxisW - 8);
    const innerH = Math.max(1, plot.height - topH - legendH - 6);
    const colGap = cols.length > 1 ? Math.min(gap, (innerW * 0.2) / (cols.length - 1)) : 0;
    const usableW = Math.max(1, innerW - colGap * (cols.length - 1));
    const borderColor = theme.tokens['border'] ?? '#cbd5e1';
    const textColor = theme.tokens['text'] ?? '#0f172a';

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];

    // Left Y-axis percentage ticks and horizontal gridlines
    for (const pct of [0, 25, 50, 75, 100]) {
      const py = round(innerY + innerH - (pct / 100) * innerH);
      nodes.push(
        {
          kind: 'path',
          d: `M ${round(innerX)} ${py} L ${round(innerX + innerW)} ${py}`,
          style: {
            stroke: borderColor,
            strokeWidth: 1,
            opacity: pct === 0 || pct === 100 ? 0.8 : 0.4,
          },
        },
        middleTextNode(`${pct}%`, round(innerX - 8), py, theme.mutedText, 'end'),
      );
    }

    let cx = innerX;
    for (const col of cols) {
      const colW = (col.total / grandTotal) * usableW;
      const colShare = Math.round((col.total / grandTotal) * 100);
      const headerX = round(cx + colW / 2);
      if (colW >= 28) {
        nodes.push(
          middleTextNode(
            truncateLabel(col.name, colW - 4, LABEL_FONT, measurer),
            headerX,
            round(plot.y + 10),
            textColor,
            'middle',
          ),
          middleTextNode(`${colShare}%`, headerX, round(plot.y + 22), theme.mutedText, 'middle'),
        );
      }

      const nonZeroCount = col.items.filter(({ row }) => row.value > 0).length;
      const segGap = nonZeroCount > 1 ? Math.min(gap, (innerH * 0.2) / (nonZeroCount - 1)) : 0;
      const usableH = Math.max(1, innerH - segGap * Math.max(0, nonZeroCount - 1));
      let curBottom = innerY + innerH;
      for (const { row, i } of col.items) {
        if (!(row.value > 0)) continue;
        const frac = row.value / col.total;
        const h = Math.max(0, frac * usableH);
        const y = round(curBottom - h);
        const fill = resolved.fill ?? segColors.get(row.segment) ?? paletteColor(0);
        if (h >= 0.5 && colW >= 0.5) {
          nodes.push({
            kind: 'rect',
            id: `mk-${i}`,
            x: round(cx),
            y,
            width: round(colW),
            height: round(h),
            radius: round(Math.min(radius, colW / 2, h / 2)),
            style: { ...resolved, fill },
            ref: nodeRef(i),
          });
        }
        anchors.push({
          seriesId: s.id,
          dataIndex: i,
          key: table.keyed ? table.keys[i]! : i,
          x: round(cx + colW / 2),
          y: round(y + h / 2),
          color: fill,
          kind: 'rect',
          value: row.value,
        });
        if (colW >= 34 && h >= 18) {
          nodes.push(
            middleTextNode(
              `${Math.round(frac * 100)}%`,
              headerX,
              round(y + h / 2),
              contrastText(fill),
              'middle',
            ),
          );
        }
        curBottom -= h + segGap;
      }
      cx += colW + colGap;
    }

    if (segColors.size > 1)
      pushGroupLegend(nodes, segColors, plot, textColor, measurer, showLegend);
    return { nodes, anchors, meta: { seriesId: s.id, type: 'marimekko', states } };
  },
};
