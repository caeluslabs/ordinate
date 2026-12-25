import type { BulletStyle } from '../../api/ordinate-api.js';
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
  isFiniteNum,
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
import {
  checkBarPieStyle,
  isDarkBg,
  LABEL_FONT,
  middleTextNode,
  truncateLabel,
} from './helpers.js';

const BULLET_ITEM_KEYS = /* @__PURE__ */ words('name value target ranges');
const DEFAULT_LIGHT_RANGES = ['#cbd5e1', '#e2e8f0', '#f1f5f9'];
const DEFAULT_DARK_RANGES = ['#475569', '#334155', '#273549'];

const BULLET_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  barWidth: checkPositive,
  targetColor: checkColor,
  targetWidth: checkPositive,
  borderRadius: (v, p) => checkNumber(v, p, 0),
  rangeColors: (v, p) => {
    const arr = checkArray(v, p);
    if (!arr.length) invalidOption('rangeColors must be non-empty', p);
    return arr.map((c, i) => checkColor(c, `${p}[${i}]`));
  },
};

type BulletRow = {
  readonly name: string;
  readonly value: number;
  readonly target?: number;
  readonly ranges: readonly number[];
};

function parseBulletData(input: unknown, path: string) {
  const arr = checkArray(input, path);
  if (!arr.length) invalidOption('Bullet chart requires at least one item', path);
  const rows: BulletRow[] = [];
  const rawData: { name: string; value: number; target?: number; ranges: readonly number[] }[] = [];
  for (let i = 0; i < arr.length; i++) {
    const p = `${path}[${i}]`;
    const item = checkObj(arr[i], BULLET_ITEM_KEYS, 'bullet item field', p);
    const name = checkString(item['name'], joinPath(p, 'name'));
    const value = checkNumber(item['value'], joinPath(p, 'value'), 0);
    const target =
      item['target'] === undefined
        ? undefined
        : checkNumber(item['target'], joinPath(p, 'target'), 0);
    const rawRanges = checkArray(item['ranges'], joinPath(p, 'ranges'));
    if (!rawRanges.length) invalidOption('Bullet ranges must be non-empty', joinPath(p, 'ranges'));
    const ranges = rawRanges
      .map((r, ri) => checkPositive(r, `${p}.ranges[${ri}]`))
      .sort((a, b) => a - b);
    const row: BulletRow = { name, value, ranges, ...(target !== undefined && { target }) };
    rows.push(row);
    rawData.push(row);
  }
  return { rows, rawData };
}

/** Registered Scene IR compiler for qualitative-range KPI `bullet` charts. */
export const bulletSeriesCompiler: SeriesCompiler = {
  type: 'bullet',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style orientation'),
    exclusiveMessage: 'Cannot mix bullet with other series',
    checkStyle: /* @__PURE__ */ styleValidator(BULLET_STYLE_SCHEMA),
    checkStateStyle: checkBarPieStyle,
    traits: {
      valueHeader: 'Value',
      readValue: (_spec, table) => (i) => (table.rows[i] as BulletRow | undefined)?.value ?? null,
      formatCell: (_spec, table, index, fmt, format) => {
        const row = table.rows[index] as BulletRow | undefined;
        if (!row) return '—';
        const val = format(row.value, fmt);
        return row.target !== undefined ? `${val} (target ${format(row.target, fmt)})` : val;
      },
    },
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'bullet')) {
        if (input['axes'] !== undefined) invalidOption('Bullet does not support axes', 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption('Bullet uses item tooltips', 'tooltip.trigger');
        }
      }
      return undefined;
    },
    parseSeries({ raw, path }) {
      const orientation =
        raw['orientation'] === undefined
          ? 'horizontal'
          : checkEnum(
              raw['orientation'],
              ['horizontal', 'vertical'],
              'orientation',
              joinPath(path, 'orientation'),
            );
      return { specFields: { orientation } };
    },
    parseSource({ raw, path }) {
      const { rows, rawData } = parseBulletData(raw['data'], joinPath(path, 'data'));
      return {
        source: { kind: 'records', rows, rawData, dataKey: 'name' },
        encode: { x: 'name', y: 'value' },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'bullet' }>;
      return {
        coordinate:
          spec.orientation === 'vertical'
            ? { type: 'cartesian' }
            : { type: 'cartesian', transpose: true },
        marks: [
          { type: 'rect', encode: { x: 'name', y: 'value' } },
          { type: 'line', encode: { x: 'name', y: 'value' } },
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
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'bullet' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes, anchors };
    }
    const horiz = s.spec.orientation !== 'vertical';
    const rows = table.rows as readonly BulletRow[];
    const userStyle = (s.style ?? {}) as BulletStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const targetColor =
      userStyle.targetColor !== undefined
        ? (resolveStyleColors(
            { stroke: userStyle.targetColor },
            theme,
            `series[${seriesIndex}].style.targetColor`,
          ).stroke ??
          theme.tokens['text'] ??
          '#0f172a')
        : (theme.tokens['text'] ?? '#0f172a');
    const targetWidth = userStyle.targetWidth ?? 2.5;
    const radius = userStyle.borderRadius ?? 2;
    const dark = isDarkBg(theme.background);
    const defaultRanges = dark ? DEFAULT_DARK_RANGES : DEFAULT_LIGHT_RANGES;
    const rangePalette = userStyle.rangeColors?.length
      ? userStyle.rangeColors.map(
          (c, i) =>
            resolveStyleColors({ fill: c }, theme, `series[${seriesIndex}].style.rangeColors[${i}]`)
              .fill ?? c,
        )
      : defaultRanges;

    let maxVal = 0;
    let minRowMax = Infinity;
    const rowMaxes = rows.map((row) => {
      const m = Math.max(1, row.value, row.target ?? 0, ...row.ranges);
      if (m > maxVal) maxVal = m;
      if (m < minRowMax) minRowMax = m;
      return m;
    });
    const perRow = horiz && rows.length > 1 && minRowMax < maxVal * 0.6;
    const ticks = niceTicks(0, Math.max(1, maxVal), 5);
    const scaleMax = ticks.at(-1) ?? Math.max(1, maxVal);
    const tickLabels = ticks.map((t) => String(t));

    if (horiz) {
      let maxLabelW = 0;
      let maxRightW = 0;
      const rightLabels = perRow ? rows.map((row, i) => `${row.value} / ${rowMaxes[i]!}`) : [];
      rows.forEach((row, i) => {
        maxLabelW = Math.max(maxLabelW, measurer.measure(row.name, LABEL_FONT).width);
        if (perRow) {
          maxRightW = Math.max(maxRightW, measurer.measure(rightLabels[i]!, LABEL_FONT).width);
        }
      });
      const labelW = Math.min(Math.max(48, maxLabelW + 14), plot.width * 0.3);
      const rightPad = perRow ? Math.min(Math.max(44, maxRightW + 14), plot.width * 0.25) : 12;
      const axisH = perRow ? 4 : 22;
      const trackX = plot.x + labelW;
      const trackW = Math.max(1, plot.width - labelW - rightPad);
      const trackH = Math.max(1, plot.height - axisH - 4);
      const slot = trackH / rows.length;
      const bandH = Math.max(10, Math.min(34, slot * 0.62));
      const barH = Math.min(bandH, userStyle.barWidth ?? Math.max(6, bandH * 0.44));
      const targetH = Math.min(slot * 0.82, bandH * 0.86);

      if (!perRow) {
        const toAxisX = (v: number) => round(trackX + (v / scaleMax) * trackW);
        const axisY = round(plot.y + trackH + 1);
        nodes.push({
          kind: 'path',
          d: `M ${round(trackX)} ${axisY} L ${round(trackX + trackW)} ${axisY}`,
          style: { stroke: theme.tokens['border'] ?? '#cbd5e1', strokeWidth: 1 },
        });
        ticks.forEach((t, ti) => {
          const tx = toAxisX(t);
          nodes.push(
            {
              kind: 'path',
              d: `M ${tx} ${axisY} L ${tx} ${axisY + 4}`,
              style: { stroke: theme.tokens['border'] ?? '#cbd5e1', strokeWidth: 1 },
            },
            middleTextNode(tickLabels[ti]!, tx, axisY + 13, theme.mutedText, 'middle'),
          );
        });
      }

      rows.forEach((row, i) => {
        const rowScale = perRow ? rowMaxes[i]! : scaleMax;
        const toX = (v: number) => round(trackX + (v / rowScale) * trackW);
        const cy = plot.y + (i + 0.5) * slot;
        const nameText = truncateLabel(row.name, labelW - 10, LABEL_FONT, measurer);
        nodes.push(
          middleTextNode(nameText, trackX - 10, cy, theme.tokens['text'] ?? '#0f172a', 'end'),
        );

        // Paint qualitative ranges largest-to-smallest from 0 so inner bands stay on top.
        for (let ri = row.ranges.length - 1; ri >= 0; ri--) {
          const rw = Math.max(0, toX(row.ranges[ri]!) - trackX);
          const colorIdx = Math.min(rangePalette.length - 1, ri);
          nodes.push({
            kind: 'rect',
            x: round(trackX),
            y: round(cy - bandH / 2),
            width: round(rw),
            height: round(bandH),
            radius,
            style: { fill: rangePalette[colorIdx]! },
          });
        }

        const vw = Math.max(0, toX(row.value) - trackX);
        const rowFill = resolved.fill ?? (s.color !== undefined ? baseColor : paletteColor(i));
        nodes.push({
          kind: 'rect',
          id: `bullet-${i}`,
          x: round(trackX),
          y: round(cy - barH / 2),
          width: round(vw > 0 ? vw : 2),
          height: round(barH),
          radius,
          style: { ...resolved, fill: rowFill, ...(vw === 0 && { opacity: 0 }) },
          ref: nodeRef(i),
        });

        if (row.target !== undefined && isFiniteNum(row.target)) {
          const tx = toX(row.target);
          nodes.push({
            kind: 'path',
            d: `M ${tx} ${round(cy - targetH / 2)} L ${tx} ${round(cy + targetH / 2)}`,
            style: { stroke: targetColor, strokeWidth: targetWidth },
          });
        }

        if (perRow) {
          nodes.push(
            middleTextNode(
              truncateLabel(rightLabels[i]!, Math.max(12, rightPad - 10), LABEL_FONT, measurer),
              round(trackX + trackW + 10),
              cy,
              theme.mutedText,
              'start',
            ),
          );
        }

        anchors.push({
          seriesId: s.id,
          dataIndex: i,
          key: table.keyed ? table.keys[i]! : row.name,
          x: round(trackX + vw),
          y: round(cy),
          color: rowFill,
          kind: 'rect',
          value: row.value,
        });
      });
    } else {
      let maxTickW = 0;
      for (const l of tickLabels) {
        maxTickW = Math.max(maxTickW, measurer.measure(l, LABEL_FONT).width);
      }
      const axisW = Math.min(Math.max(32, maxTickW + 10), plot.width * 0.2);
      const labelH = 22;
      const trackX = plot.x + axisW;
      const trackW = Math.max(1, plot.width - axisW - 8);
      const trackY = plot.y + 8;
      const trackH = Math.max(1, plot.height - labelH - 12);
      const baseY = trackY + trackH;
      const slot = trackW / rows.length;
      const bandW = Math.max(12, Math.min(48, slot * 0.56));
      const barW = Math.min(bandW, userStyle.barWidth ?? Math.max(6, bandW * 0.44));
      const targetW = Math.min(slot * 0.78, bandW * 0.86);
      const toY = (v: number) => round(baseY - (v / scaleMax) * trackH);

      nodes.push({
        kind: 'path',
        d: `M ${round(trackX)} ${round(trackY)} L ${round(trackX)} ${round(baseY)}`,
        style: { stroke: theme.tokens['border'] ?? '#cbd5e1', strokeWidth: 1 },
      });
      ticks.forEach((t, ti) => {
        const ty = toY(t);
        nodes.push(
          {
            kind: 'path',
            d: `M ${round(trackX - 4)} ${ty} L ${round(trackX)} ${ty}`,
            style: { stroke: theme.tokens['border'] ?? '#cbd5e1', strokeWidth: 1 },
          },
          middleTextNode(tickLabels[ti]!, trackX - 7, ty, theme.mutedText, 'end'),
        );
      });

      rows.forEach((row, i) => {
        const cx = trackX + (i + 0.5) * slot;
        const nameText = truncateLabel(row.name, slot - 6, LABEL_FONT, measurer);
        nodes.push(
          middleTextNode(nameText, cx, baseY + 13, theme.tokens['text'] ?? '#0f172a', 'middle'),
        );

        for (let ri = row.ranges.length - 1; ri >= 0; ri--) {
          const yTop = toY(row.ranges[ri]!);
          const colorIdx = Math.min(rangePalette.length - 1, ri);
          nodes.push({
            kind: 'rect',
            x: round(cx - bandW / 2),
            y: yTop,
            width: round(bandW),
            height: round(Math.max(0, baseY - yTop)),
            radius,
            style: { fill: rangePalette[colorIdx]! },
          });
        }

        const yVal = toY(row.value);
        const barH = Math.max(0, baseY - yVal);
        const rowFill = resolved.fill ?? (s.color !== undefined ? baseColor : paletteColor(i));
        nodes.push({
          kind: 'rect',
          id: `bullet-${i}`,
          x: round(cx - barW / 2),
          y: barH > 0 ? yVal : round(baseY - 2),
          width: round(barW),
          height: round(barH > 0 ? barH : 2),
          radius,
          style: { ...resolved, fill: rowFill, ...(barH === 0 && { opacity: 0 }) },
          ref: nodeRef(i),
        });

        if (row.target !== undefined && isFiniteNum(row.target)) {
          const ty = toY(row.target);
          nodes.push({
            kind: 'path',
            d: `M ${round(cx - targetW / 2)} ${ty} L ${round(cx + targetW / 2)} ${ty}`,
            style: { stroke: targetColor, strokeWidth: targetWidth },
          });
        }

        anchors.push({
          seriesId: s.id,
          dataIndex: i,
          key: table.keyed ? table.keys[i]! : row.name,
          x: round(cx),
          y: yVal,
          color: rowFill,
          kind: 'rect',
          value: row.value,
        });
      });
    }

    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'bullet', states },
    };
  },
};
