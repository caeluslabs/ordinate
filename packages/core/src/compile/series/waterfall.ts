import type { Category, WaterfallStyle } from '../../api/ordinate-api.js';
import { categoryKey } from '../../data/category.js';
import { invalidOption } from '../../diagnostics/errors.js';
import { unknownMessage } from '../../diagnostics/suggest.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import type { AnyRow, NormalizedDataSource } from '../../normalize/types.js';
import {
  checkArray,
  checkBool,
  checkColor,
  checkEnum,
  checkGraphicStyle,
  checkNumber,
  checkObj,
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

const ORIENTATIONS = ['vertical', 'horizontal'] as const;
const WATERFALL_ENCODE_KEYS = /* @__PURE__ */ words('x y total');
const WATERFALL_ITEM_KEYS = /* @__PURE__ */ words('name value total');

const WATERFALL_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  borderRadius: vNum0,
  positiveColor: checkColor,
  negativeColor: checkColor,
  totalColor: checkColor,
  connector: (v, p) => (typeof v === 'boolean' ? v : checkGraphicStyle(v, p)),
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

/** Registered Scene IR compiler for cartesian `waterfall` series. */
export const waterfallSeriesCompiler: SeriesCompiler = {
  type: 'waterfall',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis orientation'),
    traits: {
      dodge: true,
      includeZero: true,
      linearValue: true,
      clipBounded: true,
      acceptsLabels: true,
      readValue: (spec, table) => {
        if (spec.type !== 'waterfall') return () => null;
        const val = 'orientation' in spec && spec.orientation === 'horizontal' ? 'x' : 'y';
        const getDelta = table.col(spec.encode.delta);
        const getEnd = table.col(spec.encode[val === 'x' ? 'x2' : 'y2']!);
        const getTotal = table.col(spec.encode.total);
        return (i) => {
          const v = getTotal(i) ? getEnd(i) : getDelta(i);
          return typeof v === 'number' && Number.isFinite(v) ? v : null;
        };
      },
      formatCell: (spec, table, index, fmt, format) => {
        if (spec.type !== 'waterfall') return '—';
        const val = 'orientation' in spec && spec.orientation === 'horizontal' ? 'x' : 'y';
        const delta = table.col(spec.encode.delta)(index);
        const end = table.col(spec.encode[val === 'x' ? 'x2' : 'y2']!)(index);
        const isTotal = Boolean(table.col(spec.encode.total)(index));
        if (end === null || (!isTotal && delta === null)) return '—';
        if (isTotal) return `Total ${format(end, fmt)}`;
        const sign = typeof delta === 'number' && delta > 0 ? '+' : '';
        return `${sign}${format(delta, fmt)} (Total ${format(end, fmt)})`;
      },
    },
    cartesian: true,
    checkStyle: (value, path) =>
      checkSchema(value, WATERFALL_STYLE_SCHEMA, 'style property', path) as WaterfallStyle,
    extraDomainFields: (spec, isValue) =>
      isValue && spec.type === 'waterfall'
        ? [(spec.orientation === 'horizontal' ? spec.encode.x2 : spec.encode.y2)!]
        : [],
    initChart: () => new Map<string, number>(),
    parseSeries({ raw, path, axes, axis, chartState }) {
      const orientation =
        raw['orientation'] === undefined
          ? 'vertical'
          : checkEnum(
              raw['orientation'],
              ORIENTATIONS,
              'orientation',
              joinPath(path, 'orientation'),
            );
      if (axes[orientation === 'horizontal' ? axis!.x : axis!.y]?.type === 'log') {
        fail(
          'unsupported',
          "Log scale is not supported for 'waterfall' series",
          joinPath(path, 'axis'),
        );
      }
      const groups = chartState as Map<string, number>;
      const key = `${orientation}:${axis!.x}:${axis!.y}`;
      groups.set(key, (groups.get(key) ?? 0) + 1);
      return { specFields: { orientation } };
    },
    parseSource(ctx) {
      const { raw, path, sharedData, sharedKey, recordKey, keysFor, parsed, labels } = ctx;
      const horiz = parsed.specFields?.['orientation'] === 'horizontal';
      const p = (k: string) => joinPath(path, k);
      const dataPath = p('data');
      const encodePath = p('encode');
      const localData = raw['data'];
      const makeEncode = () =>
        horiz
          ? { x: '__start', x2: '__end', y: '__cat', delta: '__delta', total: '__total' }
          : { x: '__cat', y: '__start', y2: '__end', delta: '__delta', total: '__total' };

      let running = 0;
      const pushStep = (
        rows: AnyRow[],
        cat: Category,
        rawVal: unknown,
        isTotal: boolean,
        valPath: string,
        extra?: AnyRow,
      ) => {
        if (isTotal) {
          if (rawVal !== undefined && rawVal !== null) checkNumber(rawVal, valPath);
          rows.push({
            __cat: cat,
            __start: 0,
            __end: running,
            __delta: null,
            __total: true,
            ...extra,
          });
          return;
        }
        if (rawVal === null) {
          rows.push({
            __cat: cat,
            __start: null,
            __end: null,
            __delta: null,
            __total: false,
            ...extra,
          });
          return;
        }
        const delta = checkNumber(rawVal, valPath);
        const start = running;
        running = checkNumber(running + delta, valPath);
        rows.push({
          __cat: cat,
          __start: start,
          __end: running,
          __delta: delta,
          __total: false,
          ...extra,
        });
      };

      if (raw['encode'] !== undefined) {
        if (labels !== undefined) invalidOption("'labels' requires numeric data", 'labels');
        const encoding = checkObj(
          raw['encode'],
          WATERFALL_ENCODE_KEYS,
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
        const xField = field('x');
        const yField = field('y');
        const totalField = encoding['total'] !== undefined ? field('total') : undefined;
        const sourcePath = localData === undefined ? 'data' : dataPath;
        const stepRows: AnyRow[] = [];
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i]!;
          const cat = checkCategoryValue(row[xField], `${sourcePath}[${i}].${xField}`);
          const isTotal =
            totalField !== undefined
              ? checkBool(row[totalField], false, `${sourcePath}[${i}].${totalField}`)
              : false;
          pushStep(
            stepRows,
            cat,
            row[yField],
            isTotal,
            `${sourcePath}[${i}].${yField}`,
            dataKey !== undefined ? { [dataKey]: row[dataKey] } : undefined,
          );
        }
        return {
          source: defined({
            kind: 'records',
            rows: stepRows,
            rawData: rows,
            dataKey,
          }) as NormalizedDataSource,
          encode: makeEncode(),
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
      if (labels !== undefined && labels.length !== dataArr.length) {
        invalidOption(
          `labels length (${labels.length}) must match data length (${dataArr.length})`,
          'labels',
        );
      }

      const stepRows: AnyRow[] = [];
      if (dataArr.length > 0 && isPlainObject(dataArr[0])) {
        for (let i = 0; i < dataArr.length; i++) {
          const el = checkObj(
            dataArr[i],
            WATERFALL_ITEM_KEYS,
            'waterfall item',
            `${dataPath}[${i}]`,
          );
          const name = el['name'];
          if (name !== undefined && (typeof name !== 'string' || !name)) {
            invalidOption('Expected a non-empty string', `${dataPath}[${i}].name`);
          }
          const isTotal = checkBool(el['total'], false, `${dataPath}[${i}].total`);
          const cat = name ?? (labels ? labels[i]! : String(i));
          pushStep(stepRows, cat, el['value'], isTotal, `${dataPath}[${i}].value`);
        }
      } else {
        for (let i = 0; i < dataArr.length; i++) {
          const el = dataArr[i];
          if (isPlainObject(el)) {
            invalidOption('Expected a finite number or null', `${dataPath}[${i}]`);
          }
          const cat = labels ? labels[i]! : String(i);
          pushStep(stepRows, cat, el, false, `${dataPath}[${i}]`);
        }
      }

      return {
        source: { kind: 'records', rows: stepRows, rawData: dataArr },
        encode: makeEncode(),
      };
    },
    finalizeSeries(pending, chartState) {
      const spec = pending.spec as Extract<SeriesSpec, { type: 'waterfall' }>;
      if (
        ((chartState as Map<string, number>).get(
          `${spec.orientation}:${pending.base.axis!.x}:${pending.base.axis!.y}`,
        ) ?? 0) > 1
      ) {
        return { spec: { ...spec, grouped: true } as SeriesSpec };
      }
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'waterfall' }>;
      const horiz = spec.orientation === 'horizontal';
      return {
        coordinate: horiz ? { type: 'cartesian', transpose: true } : { type: 'cartesian' },
        transforms: [{ type: 'cumulative', field: spec.encode.delta }],
        ...(spec.grouped && { adjustments: [{ type: 'dodge' }] }),
        marks: [
          {
            type: 'rect',
            encode: horiz
              ? { x: spec.encode.x, x2: spec.encode.x2!, y: spec.encode.y }
              : { x: spec.encode.x, y: spec.encode.y, y2: spec.encode.y2! },
          },
        ],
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
      scales,
      hidden,
      nodeRef,
      adjustments,
    } = ctx;
    if (hidden?.has(s.id) || s.spec.type !== 'waterfall' || !s.axis) {
      return { nodes: [], anchors: [] };
    }

    const wfSpec = s.spec;
    const xBuilt = scales.get(s.axis.x);
    const yBuilt = scales.get(s.axis.y);
    if (!xBuilt || !yBuilt) return { nodes: [], anchors: [] };

    const horiz =
      s.composition.coordinate.type === 'cartesian' && s.composition.coordinate.transpose === true;
    const catBuilt = horiz ? yBuilt : xBuilt;
    const valBuilt = horiz ? xBuilt : yBuilt;
    if (valBuilt.kind !== 'linear') return { nodes: [], anchors: [] };

    const catField = horiz ? wfSpec.encode.y : wfSpec.encode.x;
    const startField = horiz ? wfSpec.encode.x : wfSpec.encode.y;
    const endField = (horiz ? wfSpec.encode.x2 : wfSpec.encode.y2)!;
    const dodge = adjustments.dodgeBySeries.get(s.id) ?? { peers: [s.id], index: 0, count: 1 };
    const slotGap = dodge.count > 1 ? 2 : 0;

    const len = table.rawData.length;
    const getCat = table.col(catField);
    const getStart = table.col(startField);
    const getEnd = table.col(endField);
    const getDelta = table.col(wfSpec.encode.delta);
    const getTotal = table.col(wfSpec.encode.total);
    const keyAt = table.keyed ? (i: number) => table.keys[i]! : (i: number) => i;

    const rawBand =
      catBuilt.kind === 'band'
        ? catBuilt.scale.bandwidth
        : Math.max(4, ((horiz ? plot.height : plot.width) / Math.max(1, len)) * 0.65);
    const barThickness = Math.max(1, (rawBand - slotGap * (dodge.count - 1)) / dodge.count);

    const wfStyle = s.style as WaterfallStyle | undefined;
    const explicitStyle = resolveStyleColors(wfStyle, theme, `series[${idx}].style`);
    const borderRadius = wfStyle?.borderRadius;
    const positiveColor =
      wfStyle?.positiveColor !== undefined
        ? resolveColor(wfStyle.positiveColor, theme.tokens, `series[${idx}].style.positiveColor`)
        : '#16a34a';
    const negativeColor =
      wfStyle?.negativeColor !== undefined
        ? resolveColor(wfStyle.negativeColor, theme.tokens, `series[${idx}].style.negativeColor`)
        : '#dc2626';
    const totalColor =
      wfStyle?.totalColor !== undefined
        ? resolveColor(wfStyle.totalColor, theme.tokens, `series[${idx}].style.totalColor`)
        : baseColor;
    const connectorCfg = wfStyle?.connector;
    const connectorStyle =
      connectorCfg === false
        ? undefined
        : {
            ...(theme.tokens.border !== undefined && { stroke: theme.tokens.border }),
            strokeWidth: 1,
            lineDash: [3, 3] as readonly number[],
            ...(typeof connectorCfg === 'object' && connectorCfg !== null
              ? resolveStyleColors(connectorCfg, theme, `series[${idx}].style.connector`)
              : {}),
          };

    const baseVal = Math.min(Math.max(0, valBuilt.scale.domain[0]), valBuilt.scale.domain[1]);
    const origin = { horiz, basePx: round(valBuilt.scale(baseVal)) };

    const outerBarMasks = new Map<number, BarCornerMask>();
    const connectorNodes: SceneNode[] = [];
    const barNodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    let prev: { readonly pEnd: number; readonly pos: number } | undefined;

    for (let i = 0; i < len; i++) {
      const start = getStart(i);
      const end = getEnd(i);
      if (
        typeof start !== 'number' ||
        !Number.isFinite(start) ||
        typeof end !== 'number' ||
        !Number.isFinite(end)
      ) {
        prev = undefined;
        continue;
      }

      const rawCat = getCat(i);
      const cStart =
        catBuilt.kind === 'band'
          ? catBuilt.scale(categoryKey(rawCat))
          : (() => {
              const center = mapCoord(catBuilt, rawCat);
              return center === undefined ? undefined : center - rawBand / 2;
            })();
      if (cStart === undefined) {
        prev = undefined;
        continue;
      }

      const pos = cStart + dodge.index * (barThickness + slotGap);
      const p0 = valBuilt.scale(start);
      const p1 = valBuilt.scale(end);
      const isTotal = Boolean(getTotal(i));
      const delta = getDelta(i);
      const semanticFill = isTotal
        ? totalColor
        : typeof delta === 'number' && delta < 0
          ? negativeColor
          : positiveColor;

      const rx = round(horiz ? Math.min(p0, p1) : pos);
      const ry = round(horiz ? pos : Math.min(p0, p1));
      const rw = round(horiz ? Math.abs(p1 - p0) : barThickness);
      const rh = round(horiz ? barThickness : Math.abs(p1 - p0));

      let mask: BarCornerMask | undefined;
      if (p0 !== p1) {
        mask = horiz
          ? p1 > p0
            ? [0, 1, 1, 0]
            : [1, 0, 0, 1]
          : p1 < p0
            ? [1, 1, 0, 0]
            : [0, 0, 1, 1];
        outerBarMasks.set(i, mask);
      }
      const radius = barRadii(mask, borderRadius);
      const style = { fill: semanticFill, ...explicitStyle };

      if (connectorStyle && prev) {
        const fromEdge = round(pos >= prev.pos ? prev.pos + barThickness : prev.pos);
        const toEdge = round(pos >= prev.pos ? pos : pos + barThickness);
        const connPos = round(prev.pEnd);
        connectorNodes.push({
          kind: 'path',
          id: `connector-${i}`,
          d: horiz
            ? `M ${connPos} ${fromEdge} L ${connPos} ${toEdge}`
            : `M ${fromEdge} ${connPos} L ${toEdge} ${connPos}`,
          style: connectorStyle,
        });
      }
      prev = { pEnd: p1, pos };

      barNodes.push({
        kind: 'rect',
        x: rx,
        y: ry,
        width: rw,
        height: rh,
        ...(radius !== undefined && { radius }),
        style,
        ref: nodeRef(i),
      });
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: keyAt(i),
        x: round(rx + rw / 2),
        y: round(ry + rh / 2),
        color: style.fill ?? semanticFill,
        kind: 'rect',
        value: isTotal ? end : typeof delta === 'number' ? delta : end,
      });
    }

    return {
      nodes: [...connectorNodes, ...barNodes],
      anchors,
      origin,
      meta: {
        seriesId: s.id,
        type: 'waterfall',
        states,
        ...(borderRadius !== undefined && { borderRadius }),
        ...(outerBarMasks.size > 0 && { outerBarMasks }),
      },
    };
  },
};
