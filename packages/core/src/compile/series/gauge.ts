import type { GaugeStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import {
  isFiniteNum,
  checkArray,
  checkColor,
  checkString,
  checkNumber,
  styleValidator,
  checkUnknownKeys,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  vBool,
  vNum0,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import { styleColor } from './style-color.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { checkBarPieStyle, middleTextNode, polarRadii, polarGeometry } from './helpers.js';

const GAUGE_ITEM_KEYS = /* @__PURE__ */ words('name value');

const GAUGE_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  borderRadius: vNum0,
  trackColor: checkColor,
  pointer: vBool,
  valueText: vBool,
};

function gaugeRatio(value: number, min: number, max: number): number {
  if (value <= min) return 0;
  if (value >= max) return 1;
  const span = max - min;
  return Number.isFinite(span) ? (value - min) / span : (value / 2 - min / 2) / (max / 2 - min / 2);
}

/** Registered Scene IR compiler for polar `gauge` KPI series. */
export const gaugeSeriesCompiler: SeriesCompiler = {
  type: 'gauge',
  normalizer: {
    extraKeys: /* @__PURE__ */ words(
      'color style min max startAngle endAngle innerRadius outerRadius',
    ),
    exclusiveMessage: 'Cannot mix gauge with other series',
    traits: {
      valueHeader: 'Value',
      formatCell: (spec, table, index, fmt, format) => {
        if (spec.type !== 'gauge') return '—';
        const v = table.col(spec.encode.y)(index);
        if (!isFiniteNum(v)) return '—';
        const ratio = gaugeRatio(v, spec.min, spec.max);
        const pct = Number((ratio * 100).toFixed(1));
        return `${format(v, fmt)} (${pct}%)`;
      },
    },
    checkStyle: /* @__PURE__ */ styleValidator(GAUGE_STYLE_SCHEMA),
    checkStateStyle: checkBarPieStyle,
    initChart({ input, sharedData, tooltip }) {
      if (input['axes'] !== undefined) invalidOption('Gauge does not support axes', 'axes');
      if (tooltip.trigger === 'axis') invalidOption('Gauge uses item tooltips', 'tooltip.trigger');
      if (sharedData) invalidOption('Put gauge data on the series', 'data');
      return undefined;
    },
    parseSeries({ raw, path }) {
      const p = (k: string) => joinPath(path, k);
      const number = (key: string, fallback: number) =>
        raw[key] === undefined ? fallback : checkNumber(raw[key], p(key));
      const min = number('min', 0),
        max = number('max', 100);
      if (min >= max) invalidOption('Gauge min must be less than max', p('min'));
      const startAngle = number('startAngle', -135),
        endAngle = number('endAngle', 135);
      if (startAngle >= endAngle) {
        invalidOption('Gauge startAngle must be less than endAngle', p('startAngle'));
      }
      if (endAngle - startAngle > 360) {
        invalidOption('Gauge angle span must be <= 360 degrees', p('endAngle'));
      }

      return { specFields: { min, max, startAngle, endAngle, ...polarRadii(raw, path, true) } };
    },
    parseSource({ raw, path }) {
      const p = (k: string) => joinPath(path, k);
      if (raw['dataKey'] !== undefined) {
        invalidOption("'dataKey' is not supported on 'gauge' series", p('dataKey'));
      }
      const dataPath = p('data');
      const dataArr = checkArray(raw['data'], dataPath);
      if (dataArr.length !== 1) {
        invalidOption('Gauge data must contain exactly 1 item', dataPath);
      }

      const first = dataArr[0];
      let value: number;
      let itemName: string | undefined;
      if (typeof first === 'number') {
        value = checkNumber(first, `${dataPath}[0]`);
      } else if (isPlainObject(first)) {
        checkUnknownKeys(first, GAUGE_ITEM_KEYS, 'gauge item', `${dataPath}[0]`);
        if (first['name'] !== undefined) {
          itemName = checkString(first['name'], `${dataPath}[0].name`);
        }
        value = checkNumber(first['value'], `${dataPath}[0].value`);
      } else {
        invalidOption('Expected a number or { name?, value }', `${dataPath}[0]`);
      }

      const label =
        itemName ?? (typeof raw['name'] === 'string' && raw['name'] ? raw['name'] : 'Value');
      return {
        source: {
          kind: 'records',
          rows: [{ __name: label, __value: value }],
          rawData: dataArr,
        },
        encode: { x: '__name', y: '__value' },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'gauge' }>;
      return {
        coordinate: {
          type: 'polar',
          innerRadius: spec.innerRadius,
          outerRadius: spec.outerRadius,
          startAngle: (spec.startAngle * Math.PI) / 180,
          endAngle: (spec.endAngle * Math.PI) / 180,
        },
        marks: [{ type: 'arc', encode: { angle: spec.encode.y, group: spec.encode.x } }],
      };
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      baseColor,
      states,
      theme,
      plot,
      hidden,
      nodeRef,
      stackContext,
    } = ctx;
    if (hidden?.has(s.id) || s.spec.type !== 'gauge' || s.composition.coordinate.type !== 'polar') {
      return { nodes: [], anchors: [] };
    }

    // Gauge charts are exclusive. Hidden gauges retain their slot.
    const { geometry, midR, maxR } = polarGeometry(
      ctx,
      s.composition.coordinate,
      plot.width / stackContext.series.length,
      idx,
    );
    const { cx: rCx, cy: rCy, innerRadius: rInner, outerRadius: rOuter } = geometry;
    if (maxR <= 0 || table.rawData.length === 0) return { nodes: [], anchors: [] };

    const rawValue = table.col(s.spec.encode.y)(0);
    if (!isFiniteNum(rawValue)) {
      return { nodes: [], anchors: [] };
    }

    const { min, max } = s.spec;
    const ratio = gaugeRatio(rawValue, min, max);
    const coord = s.composition.coordinate;
    const startRad = coord.startAngle ?? (-135 * Math.PI) / 180;
    const endRad = coord.endAngle ?? (135 * Math.PI) / 180;
    const valueAngle = startRad + ratio * (endRad - startRad);

    const rawStyle = s.style as GaugeStyle | undefined;
    const explicitStyle = resolveStyleColors(rawStyle, theme, `series[${idx}].style`);
    const cornerRadius = rawStyle?.borderRadius;
    const trackColor = styleColor(ctx, 'trackColor', theme.tokens['border'] ?? '#e2e8f0');
    const textColor = theme.tokens['text'] ?? '#0f172a';
    const fill = explicitStyle.fill ?? baseColor;

    const nodes: SceneNode[] = [
      {
        kind: 'arc',
        id: 'track',
        ...geometry,
        ...(cornerRadius && { cornerRadius }),
        startAngle: startRad,
        endAngle: endRad,
        style: { fill: trackColor },
      },
      {
        kind: 'arc',
        ...geometry,
        ...(cornerRadius && valueAngle > startRad && { cornerRadius }),
        startAngle: startRad,
        endAngle: valueAngle,
        style: { fill: baseColor, ...explicitStyle },
        ref: nodeRef(0),
      },
    ];

    const showPointer = rawStyle?.pointer === true;
    if (showPointer) {
      const sinA = Math.sin(valueAngle);
      const cosA = Math.cos(valueAngle);
      const needleLen = Math.max(4, rInner * 0.88);
      const baseHalf = Math.max(2, Math.min(4.5, rOuter * 0.04));
      const tipX = round(rCx + needleLen * sinA);
      const tipY = round(rCy - needleLen * cosA);
      const leftX = round(rCx - baseHalf * cosA);
      const leftY = round(rCy - baseHalf * sinA);
      const rightX = round(rCx + baseHalf * cosA);
      const rightY = round(rCy + baseHalf * sinA);
      nodes.push(
        {
          kind: 'path',
          id: 'pointer',
          d: `M ${leftX} ${leftY} L ${tipX} ${tipY} L ${rightX} ${rightY} Z`,
          style: { fill: textColor },
        },
        {
          kind: 'circle',
          id: 'pivot',
          cx: rCx,
          cy: rCy,
          r: round(baseHalf * 1.3),
          style: { fill: textColor },
        },
      );
    }

    if (rawStyle?.valueText !== false) {
      const formatted = Number.isInteger(rawValue)
        ? String(rawValue)
        : String(Number(rawValue.toPrecision(4)));
      let fontSize = Math.max(12, Math.min(36, Math.round(rInner * 0.42)));
      const maxTextW = Math.max(24, rInner * 1.6);
      const tw = ctx.measurer.measure(formatted, {
        family: 'Inter, system-ui, sans-serif',
        size: fontSize,
        weight: 600,
      }).width;
      if (tw > maxTextW) fontSize = Math.max(10, Math.floor((fontSize * maxTextW) / tw));
      nodes.push({
        ...middleTextNode(
          formatted,
          rCx,
          showPointer ? round(rCy + rInner * 0.42) : rCy,
          textColor,
          'middle',
          fontSize,
        ),
        id: 'value-text',
        fontWeight: 600,
      });
    }

    const midAngle = (startRad + valueAngle) / 2;
    const anchors: DatumAnchor[] = [
      {
        seriesId: s.id,
        dataIndex: 0,
        key: table.keys[0] ?? 0,
        x: round(rCx + midR * Math.sin(midAngle)),
        y: round(rCy - midR * Math.cos(midAngle)),
        color: fill,
        kind: 'arc',
        value: rawValue,
      },
    ];

    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'gauge', states },
    };
  },
};
