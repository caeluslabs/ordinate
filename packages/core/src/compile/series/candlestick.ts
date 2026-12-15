import type { CandlestickStyle, Category } from '../../api/ordinate-api.js';
import { categoryKey } from '../../data/category.js';
import { invalidOption } from '../../diagnostics/errors.js';
import { unknownMessage } from '../../diagnostics/suggest.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { AnyRow, NormalizedDataSource } from '../../normalize/types.js';
import {
  checkArray,
  checkColor,
  checkNumber,
  checkObj,
  checkPositive,
  checkSchema,
  defined,
  fail,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  vNum0,
  words,
  type ObjectSchema,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import { resolveColor } from '../../theme/theme.js';
import {
  barRadii,
  mapCoord,
  resolveStyleColors,
  round,
  type BarCornerMask,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { cartesianCompose } from './helpers.js';

const CANDLESTICK_ENCODE_KEYS = /* @__PURE__ */ words('x open high low close');
const ALL_CORNERS: BarCornerMask = [1, 1, 1, 1];

const CANDLESTICK_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  risingColor: checkColor,
  fallingColor: checkColor,
  wickWidth: checkPositive,
  borderRadius: vNum0,
};

function checkCategoryValue(value: unknown, path: string): Category {
  if (
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    (value instanceof Date && Number.isFinite(value.getTime()))
  ) {
    return value;
  }
  invalidOption('Expected a string, finite number, or valid Date', path);
}

function validateOhlc(
  rawOpen: unknown,
  rawHigh: unknown,
  rawLow: unknown,
  rawClose: unknown,
  openPath: string,
  highPath: string,
  lowPath: string,
  closePath: string,
): void {
  const open = checkNumber(rawOpen, openPath);
  const high = checkNumber(rawHigh, highPath);
  const low = checkNumber(rawLow, lowPath);
  const close = checkNumber(rawClose, closePath);
  if (low > Math.min(open, close)) {
    invalidOption('Candlestick low must be <= min(open, close)', lowPath);
  }
  if (high < Math.max(open, close)) {
    invalidOption('Candlestick high must be >= max(open, close)', highPath);
  }
}

/** Registered Scene IR compiler for cartesian `candlestick` series. */
export const candlestickSeriesCompiler: SeriesCompiler = {
  type: 'candlestick',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis'),
    traits: {
      dodge: true,
      clipBounded: true,
      valueHeader: 'OHLC',
      formatCell: (spec, table, index, fmt, format) => {
        if (spec.type !== 'candlestick') return '—';
        const e = spec.encode;
        return `O ${format(table.col(e.open)(index), fmt)} / H ${format(table.col(e.high)(index), fmt)} / L ${format(table.col(e.low)(index), fmt)} / C ${format(table.col(e.close)(index), fmt)}`;
      },
    },
    cartesian: true,
    checkStyle: (value, path) =>
      checkSchema(value, CANDLESTICK_STYLE_SCHEMA, 'style property', path) as CandlestickStyle,
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'candlestick' ? [spec.encode.low, spec.encode.high] : [],
    initChart: () => new Map<string, number>(),
    parseSeries({ axes, axis, chartState }) {
      const yType = axes[axis!.y]?.type;
      if (yType === 'category' || yType === 'time') {
        invalidOption('Candlestick values require linear or log axes', `axes.${axis!.y}.type`);
      }
      const groups = chartState as Map<string, number>;
      const key = `${axis!.x}:${axis!.y}`;
      groups.set(key, (groups.get(key) ?? 0) + 1);
      return {};
    },
    parseSource(ctx) {
      const { raw, path, sharedData, sharedKey, recordKey, keysFor } = ctx;
      const p = (k: string) => joinPath(path, k);
      const dataPath = p('data');
      const encodePath = p('encode');
      const localData = raw['data'];

      if (raw['encode'] !== undefined) {
        const encoding = checkObj(
          raw['encode'],
          CANDLESTICK_ENCODE_KEYS,
          'encoding channel',
          encodePath,
        );
        const rows =
          localData === undefined
            ? sharedData
            : Array.isArray(localData) && localData.every(isPlainObject)
              ? localData
              : invalidOption('Expected an array of records', dataPath);
        if (!rows) invalidOption('Series requires a data source', dataPath);
        const keys = keysFor(rows);
        let dataKey = sharedKey;
        if (raw['dataKey'] !== undefined) {
          dataKey = recordKey(raw['dataKey'], p('dataKey'), rows);
        } else if (localData !== undefined && sharedKey !== undefined) {
          if (keys.includes(sharedKey)) recordKey(sharedKey, 'dataKey', rows);
          else dataKey = undefined;
        }

        const field = (ch: string) => {
          const fp = `${encodePath}.${ch}`;
          const name = encoding[ch];
          if (typeof name !== 'string' || !name) {
            invalidOption('Expected a non-empty string', fp);
          }
          if (keys.length > 0 && !keys.includes(name)) {
            fail('unknown-field', unknownMessage('field', name, keys), fp);
          }
          return name;
        };
        const x = field('x');
        const open = field('open');
        const high = field('high');
        const low = field('low');
        const close = field('close');
        const sourcePath = localData === undefined ? 'data' : dataPath;
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i]!;
          validateOhlc(
            row[open],
            row[high],
            row[low],
            row[close],
            `${sourcePath}[${i}].${open}`,
            `${sourcePath}[${i}].${high}`,
            `${sourcePath}[${i}].${low}`,
            `${sourcePath}[${i}].${close}`,
          );
        }
        return {
          source: defined({ kind: 'records', rows, dataKey }) as NormalizedDataSource,
          encode: { x, y: close, open, high, low, close },
        };
      }

      if (raw['dataKey'] !== undefined) {
        invalidOption("'dataKey' requires 'encode'", p('dataKey'));
      }
      if (localData === undefined) {
        invalidOption(
          sharedData !== undefined
            ? "Record data requires 'encode'"
            : 'Series requires a data source',
          sharedData !== undefined ? encodePath : dataPath,
        );
      }
      const dataArr = checkArray(localData, dataPath);
      if (dataArr.length > 0 && isPlainObject(dataArr[0])) {
        invalidOption("Record data requires 'encode'", encodePath);
      }
      const rows: AnyRow[] = [];
      for (let i = 0; i < dataArr.length; i++) {
        const el = dataArr[i];
        if (!Array.isArray(el) || el.length !== 5) {
          invalidOption('Expected [x, open, high, low, close] tuple', `${dataPath}[${i}]`);
        }
        const x = checkCategoryValue(el[0], `${dataPath}[${i}][0]`);
        validateOhlc(
          el[1],
          el[2],
          el[3],
          el[4],
          `${dataPath}[${i}][1]`,
          `${dataPath}[${i}][2]`,
          `${dataPath}[${i}][3]`,
          `${dataPath}[${i}][4]`,
        );
        rows.push({
          __x: x,
          __open: el[1],
          __high: el[2],
          __low: el[3],
          __close: el[4],
        });
      }
      return {
        source: { kind: 'records', rows, rawData: dataArr },
        encode: {
          x: '__x',
          y: '__close',
          open: '__open',
          high: '__high',
          low: '__low',
          close: '__close',
        },
      };
    },
    finalizeSeries(pending, chartState) {
      const spec = pending.spec as Extract<SeriesSpec, { type: 'candlestick' }>;
      if (
        ((chartState as Map<string, number>).get(
          `${pending.base.axis!.x}:${pending.base.axis!.y}`,
        ) ?? 0) > 1
      ) {
        return { spec: { ...spec, grouped: true } as SeriesSpec };
      }
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'candlestick' }>;
      return cartesianCompose(
        [
          { type: 'line', encode: { x: spec.encode.x, y: spec.encode.high } },
          {
            type: 'rect',
            encode: { x: spec.encode.x, y: spec.encode.open, y2: spec.encode.close },
          },
        ],
        spec.grouped ? [{ type: 'dodge' }] : [],
      );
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
      scales,
      hidden,
      nodeRef,
      adjustments,
    } = ctx;
    if (hidden?.has(s.id) || s.spec.type !== 'candlestick' || !s.axis) {
      return { nodes: [], anchors: [] };
    }

    const csSpec = s.spec;
    const xBuilt = scales.get(s.axis.x);
    const yBuilt = scales.get(s.axis.y);
    if (!xBuilt || !yBuilt || (yBuilt.kind !== 'linear' && yBuilt.kind !== 'log')) {
      return { nodes: [], anchors: [] };
    }

    const len = table.rawData.length;
    const getX = table.col(csSpec.encode.x);
    const getOpen = table.col(csSpec.encode.open);
    const getHigh = table.col(csSpec.encode.high);
    const getLow = table.col(csSpec.encode.low);
    const getClose = table.col(csSpec.encode.close);
    const keyAt = table.keyed ? (i: number) => table.keys[i]! : (i: number) => i;

    let rawBand: number;
    if (xBuilt.kind === 'band') {
      rawBand = xBuilt.scale.bandwidth;
    } else {
      const xs: number[] = [];
      for (let i = 0; i < len; i++) {
        const cx = mapCoord(xBuilt, getX(i));
        if (cx !== undefined) xs.push(cx);
      }
      xs.sort((a, b) => a - b);
      let minGap = Infinity;
      for (let i = 1; i < xs.length; i++) {
        const gap = xs[i]! - xs[i - 1]!;
        if (gap > 0 && gap < minGap) minGap = gap;
      }
      rawBand = Number.isFinite(minGap)
        ? Math.max(2, Math.min(minGap * 0.7, 36))
        : Math.max(4, Math.min(24, plot.width * 0.2));
    }

    const dodge = adjustments.dodgeBySeries.get(s.id) ?? { peers: [s.id], index: 0, count: 1 };
    const slotGap = dodge.count > 1 ? 2 : 0;
    const bodyWidth = Math.max(1, (rawBand - slotGap * (dodge.count - 1)) / dodge.count);

    const rawStyle = s.style as CandlestickStyle | undefined;
    const explicitStyle = resolveStyleColors(rawStyle, theme, `series[${idx}].style`);
    const risingColor =
      rawStyle?.risingColor !== undefined
        ? resolveColor(rawStyle.risingColor, theme.tokens, `series[${idx}].style.risingColor`)
        : '#16a34a';
    const fallingColor =
      rawStyle?.fallingColor !== undefined
        ? resolveColor(rawStyle.fallingColor, theme.tokens, `series[${idx}].style.fallingColor`)
        : '#dc2626';
    const wickWidth = rawStyle?.wickWidth ?? 1.5;
    const borderRadius = rawStyle?.borderRadius;

    const outerBarMasks = new Map<number, BarCornerMask>();
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];

    for (let i = 0; i < len; i++) {
      const rawX = getX(i);
      const open = getOpen(i) as number;
      const high = getHigh(i) as number;
      const low = getLow(i) as number;
      const close = getClose(i) as number;
      const yOpen = mapCoord(yBuilt, open);
      const yHigh = mapCoord(yBuilt, high);
      const yLow = mapCoord(yBuilt, low);
      const yClose = mapCoord(yBuilt, close);
      if (
        yOpen === undefined ||
        yHigh === undefined ||
        yLow === undefined ||
        yClose === undefined
      ) {
        continue;
      }

      const cStart =
        xBuilt.kind === 'band'
          ? xBuilt.scale(categoryKey(rawX))
          : (() => {
              const center = mapCoord(xBuilt, rawX);
              return center === undefined ? undefined : center - rawBand / 2;
            })();
      if (cStart === undefined) continue;

      const rx = cStart + dodge.index * (bodyWidth + slotGap);
      const cx = round(rx + bodyWidth / 2);
      const candleColor = close >= open ? risingColor : fallingColor;

      nodes.push({
        kind: 'path',
        id: `wick-${i}`,
        d: `M ${cx} ${round(yHigh)} L ${cx} ${round(yLow)}`,
        style: {
          stroke: explicitStyle.stroke ?? candleColor,
          strokeWidth: wickWidth,
          ...(explicitStyle.opacity !== undefined && { opacity: explicitStyle.opacity }),
        },
      });

      const top = Math.min(yOpen, yClose);
      const rawH = Math.abs(yClose - yOpen);
      const bh = Math.max(1, rawH);
      const by = rawH < 1 ? round(top - (1 - rawH) / 2) : round(top);
      const rxR = round(rx);
      const rwR = round(bodyWidth);
      const bhR = round(bh);
      outerBarMasks.set(i, ALL_CORNERS);
      const radius = barRadii(ALL_CORNERS, borderRadius);
      const bodyStyle = { fill: candleColor, ...explicitStyle };

      nodes.push({
        kind: 'rect',
        x: rxR,
        y: by,
        width: rwR,
        height: bhR,
        ...(radius !== undefined && { radius }),
        style: bodyStyle,
        ref: nodeRef(i),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: keyAt(i),
        x: cx,
        y: round(by + bhR / 2),
        color: bodyStyle.fill ?? candleColor,
        kind: 'rect',
        value: close,
      });
    }

    return {
      nodes,
      anchors,
      origin: { horiz: false, basePx: round(plot.y + plot.height) },
      meta: {
        seriesId: s.id,
        type: 'candlestick',
        states,
        ...(borderRadius !== undefined && { borderRadius }),
        ...(outerBarMasks.size > 0 && { outerBarMasks }),
      },
    };
  },
};
