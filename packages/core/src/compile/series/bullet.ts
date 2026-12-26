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
  isFiniteNum,
  joinPath,
  vNum0,
  words,
  graphicStyleValidator,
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
import { exclusiveInitChart } from './exclusive.js';
import { checkColorList, styleColor, styleColorList } from './style-color.js';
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

type BulletRow = {
  readonly name: string;
  readonly value: number;
  readonly target?: number;
  readonly ranges: readonly number[];
};

function parseBulletData(input: unknown, path: string) {
  const arr = checkArray(input, path);
  if (!arr.length) invalidOption('Bullet chart requires at least one item', path);
  const seen = new Set<string>();
  const rows: BulletRow[] = [];
  const rawData: { name: string; value: number; target?: number; ranges: readonly number[] }[] = [];
  for (let i = 0; i < arr.length; i++) {
    const p = `${path}[${i}]`;
    const item = checkObj(arr[i], BULLET_ITEM_KEYS, 'bullet item field', p);
    const name = checkString(item['name'], joinPath(p, 'name'));
    if (seen.has(name)) invalidOption(`Duplicate bullet name '${name}'`, joinPath(p, 'name'));
    seen.add(name);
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
    checkStyle: /* @__PURE__ */ graphicStyleValidator({
      barWidth: checkPositive,
      targetColor: checkColor,
      targetWidth: checkPositive,
      borderRadius: vNum0,
      rangeColors: /* @__PURE__ */ checkColorList('rangeColors must be non-empty'),
    }),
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
    initChart: /* @__PURE__ */ exclusiveInitChart('bullet', 'Bullet'),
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
    const textColor = theme.tokens['text'] ?? '#0f172a';
    const targetColor = styleColor(ctx, 'targetColor', textColor);
    const targetWidth = userStyle.targetWidth ?? 2.5;
    const radius = userStyle.borderRadius ?? 2;
    const dark = isDarkBg(theme.background);
    const defaultRanges = dark ? DEFAULT_DARK_RANGES : DEFAULT_LIGHT_RANGES;
    const rangePalette = styleColorList(ctx, 'rangeColors', defaultRanges);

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

    const borderStyle = { stroke: theme.tokens['border'] ?? '#cbd5e1', strokeWidth: 1 };
    const trackY = plot.y + 8;
    let labelW = 0,
      rightPad = 12,
      rightLabels: string[] = [],
      trackX = plot.x,
      trackW: number,
      trackH: number,
      baseY = 0,
      slot: number,
      bandSize: number,
      targetSize: number;

    if (horiz) {
      let maxLabelW = 0;
      let maxRightW = 0;
      rightLabels = perRow ? rows.map((row, i) => `${row.value} / ${rowMaxes[i]!}`) : [];
      rows.forEach((row, i) => {
        maxLabelW = Math.max(maxLabelW, measurer.measure(row.name, LABEL_FONT).width);
        if (perRow) {
          maxRightW = Math.max(maxRightW, measurer.measure(rightLabels[i]!, LABEL_FONT).width);
        }
      });
      labelW = Math.min(Math.max(48, maxLabelW + 14), plot.width * 0.3);
      rightPad = perRow ? Math.min(Math.max(44, maxRightW + 14), plot.width * 0.25) : 12;
      const axisH = perRow ? 4 : 22;
      trackX = plot.x + labelW;
      trackW = Math.max(1, plot.width - labelW - rightPad);
      trackH = Math.max(1, plot.height - axisH - 4);
      slot = trackH / rows.length;
      bandSize = Math.max(10, Math.min(34, slot * 0.62));
      targetSize = Math.min(slot * 0.82, bandSize * 0.86);
    } else {
      let maxTickW = 0;
      for (const l of tickLabels) {
        maxTickW = Math.max(maxTickW, measurer.measure(l, LABEL_FONT).width);
      }
      const axisW = Math.min(Math.max(32, maxTickW + 10), plot.width * 0.2);
      trackX = plot.x + axisW;
      trackW = Math.max(1, plot.width - axisW - 8);
      trackH = Math.max(1, plot.height - 34);
      baseY = trackY + trackH;
      slot = trackW / rows.length;
      bandSize = Math.max(12, Math.min(48, slot * 0.56));
      targetSize = Math.min(slot * 0.78, bandSize * 0.86);
    }
    const barSize = Math.min(bandSize, userStyle.barWidth ?? Math.max(6, bandSize * 0.44));
    const rTrackX = round(trackX);

    if (horiz && !perRow) {
      const axisY = round(plot.y + trackH + 1);
      nodes.push({
        kind: 'path',
        d: `M ${rTrackX} ${axisY} L ${round(trackX + trackW)} ${axisY}`,
        style: borderStyle,
      });
      ticks.forEach((t, ti) => {
        const tx = round(trackX + (t / scaleMax) * trackW);
        nodes.push(
          { kind: 'path', d: `M ${tx} ${axisY} L ${tx} ${axisY + 4}`, style: borderStyle },
          middleTextNode(tickLabels[ti]!, tx, axisY + 13, theme.mutedText, 'middle'),
        );
      });
    } else if (!horiz) {
      nodes.push({
        kind: 'path',
        d: `M ${rTrackX} ${round(trackY)} L ${rTrackX} ${round(baseY)}`,
        style: borderStyle,
      });
      ticks.forEach((t, ti) => {
        const ty = round(baseY - (t / scaleMax) * trackH);
        nodes.push(
          {
            kind: 'path',
            d: `M ${round(trackX - 4)} ${ty} L ${rTrackX} ${ty}`,
            style: borderStyle,
          },
          middleTextNode(tickLabels[ti]!, trackX - 7, ty, theme.mutedText, 'end'),
        );
      });
    }

    rows.forEach((row, i) => {
      const rowScale = perRow ? rowMaxes[i]! : scaleMax;
      const toVal = (v: number) =>
        horiz ? round(trackX + (v / rowScale) * trackW) : round(baseY - (v / scaleMax) * trackH);
      const c = horiz ? plot.y + (i + 0.5) * slot : trackX + (i + 0.5) * slot;
      const barRect = (p: number, len: number, size: number) =>
        horiz
          ? { x: rTrackX, y: round(c - size / 2), width: round(len), height: round(size) }
          : { x: round(c - size / 2), y: p, width: round(size), height: round(len) };

      nodes.push(
        middleTextNode(
          truncateLabel(row.name, horiz ? labelW - 10 : slot - 6, LABEL_FONT, measurer),
          horiz ? trackX - 10 : c,
          horiz ? c : baseY + 13,
          textColor,
          horiz ? 'end' : 'middle',
        ),
      );

      // Paint qualitative ranges largest-to-smallest from 0 so inner bands stay on top.
      for (let ri = row.ranges.length - 1; ri >= 0; ri--) {
        const rp = toVal(row.ranges[ri]!);
        const rLen = Math.max(0, horiz ? rp - trackX : baseY - rp);
        nodes.push({
          kind: 'rect',
          ...barRect(rp, rLen, bandSize),
          radius,
          style: { fill: rangePalette[Math.min(rangePalette.length - 1, ri)]! },
        });
      }

      const vp = toVal(row.value);
      const vLen = Math.max(0, horiz ? vp - trackX : baseY - vp);
      const rowFill = resolved.fill ?? (s.color !== undefined ? baseColor : paletteColor(i));
      nodes.push({
        kind: 'rect',
        id: `bullet-${i}`,
        ...barRect(vLen > 0 ? vp : round(baseY - 2), vLen > 0 ? vLen : 2, barSize),
        radius,
        style: { ...resolved, fill: rowFill, ...(vLen === 0 && { opacity: 0 }) },
        ref: nodeRef(i),
      });

      if (row.target !== undefined && isFiniteNum(row.target)) {
        const tp = toVal(row.target);
        const t0 = round(c - targetSize / 2);
        const t1 = round(c + targetSize / 2);
        nodes.push({
          kind: 'path',
          d: horiz ? `M ${tp} ${t0} L ${tp} ${t1}` : `M ${t0} ${tp} L ${t1} ${tp}`,
          style: { stroke: targetColor, strokeWidth: targetWidth },
        });
      }

      if (perRow) {
        nodes.push(
          middleTextNode(
            truncateLabel(rightLabels[i]!, Math.max(12, rightPad - 10), LABEL_FONT, measurer),
            round(trackX + trackW + 10),
            c,
            theme.mutedText,
            'start',
          ),
        );
      }

      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keyed ? table.keys[i]! : row.name,
        x: horiz ? round(trackX + vLen) : round(c),
        y: horiz ? round(c) : vp,
        color: rowFill,
        kind: 'rect',
        value: row.value,
      });
    });

    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'bullet', states },
    };
  },
};
