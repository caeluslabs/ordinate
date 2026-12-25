import type { WaffleStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import {
  checkColor,
  checkNumber,
  GRAPHIC_STYLE_SCHEMA,
  isFiniteNum,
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
import { checkBarPieStyle, pushGroupLegend } from './helpers.js';

const ENCODE_KEYS = ['name', 'value', 'color'] as const;
const WAFFLE_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  gap: (v, p) => checkNumber(v, p, 0),
  borderRadius: vNum0,
  emptyColor: checkColor,
};

function checkGridDim(val: unknown, path: string): number {
  const n = checkNumber(val, path, 1, 40);
  if (!Number.isInteger(n)) invalidOption('Grid dimension must be an integer', path);
  return n;
}

/** Hamilton largest-remainder apportionment so integer counts sum exactly to `total`. */
function apportion(values: readonly number[], total: number): number[] {
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum <= 0) return values.map(() => 0);
  const raw = values.map((v) => (v / sum) * total);
  const counts = raw.map((r) => Math.floor(r));
  const rem = total - counts.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - counts[i]! }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < rem && k < order.length; k++) {
    counts[order[k]!.i]! += 1;
  }
  return counts;
}

/** Registered Scene IR compiler for proportional unit-grid `waffle` charts. */
export const waffleSeriesCompiler: SeriesCompiler = {
  type: 'waffle',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode rows columns'),
    exclusiveMessage: 'Cannot mix waffle with other series',
    encodeKeys: ENCODE_KEYS,
    reqChannels: ['name', 'value'],
    numericMin: 0,
    numericEncode: { name: '__name', value: '__value' },
    traits: { acceptsLabels: true },
    checkStyle: /* @__PURE__ */ styleValidator(WAFFLE_STYLE_SCHEMA),
    checkStateStyle: checkBarPieStyle,
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'waffle')) {
        if (input['axes'] !== undefined) invalidOption('waffle does not support axes', 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption('waffle uses item tooltips', 'tooltip.trigger');
        }
      }
      return undefined;
    },
    validateRow(row, enc, prefix) {
      const name = row[enc['name']!];
      if (typeof name !== 'string' && !isFiniteNum(name)) {
        invalidOption('Expected a string or finite number', prefix + enc['name']!);
      }
      checkNumber(row[enc['value']!], prefix + enc['value']!, 0);
    },
    parseItems(localData, dataPath) {
      return {
        kind: 'pie',
        items: localData.map((el, i) => {
          if (!isPlainObject(el) || typeof el['name'] !== 'string') {
            invalidOption('Expected { name: string, value: number }', `${dataPath}[${i}]`);
          }
          return {
            name: el['name'],
            value: checkNumber(el['value'], `${dataPath}[${i}].value`, 0),
          };
        }),
      };
    },
    parseSeries({ raw, path }) {
      const rows =
        raw['rows'] === undefined ? 10 : checkGridDim(raw['rows'], joinPath(path, 'rows'));
      const columns =
        raw['columns'] === undefined ? 10 : checkGridDim(raw['columns'], joinPath(path, 'columns'));
      return { specFields: { rows, columns } };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'waffle' }>;
      return {
        coordinate: { type: 'cartesian' },
        marks: [
          {
            type: 'rect',
            encode: {
              x: spec.encode.name,
              y: spec.encode.value,
              color: spec.encode.color ?? spec.encode.name,
            },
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
      measurer,
      hidden,
      nodeRef,
      encodeColor,
      paletteColor,
    } = ctx;
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'waffle' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes: [], anchors: [] };
    }
    const { name: nameField, value: valField, color: colorField } = s.spec.encode;
    const gridRows = s.spec.rows ?? 10;
    const gridCols = s.spec.columns ?? 10;
    const totalCells = gridRows * gridCols;
    const values = table.rows.map((r) => {
      const v = r[valField];
      return isFiniteNum(v) && v > 0 ? v : 0;
    });
    const sum = values.reduce((a, b) => a + b, 0);
    const counts = apportion(values, totalCells);
    const userStyle = (s.style ?? {}) as WaffleStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${idx}].style`);
    const rawGap = userStyle.gap ?? 3;
    const radius = userStyle.borderRadius ?? 3;
    const emptyColor =
      userStyle.emptyColor !== undefined
        ? (resolveStyleColors(
            { fill: userStyle.emptyColor },
            theme,
            `series[${idx}].style.emptyColor`,
          ).fill ??
          theme.tokens['border'] ??
          '#e2e8f0')
        : (theme.tokens['border'] ?? '#e2e8f0');

    const showLegend = table.rows.length > 1 && ctx.showLegend !== false;
    const legendH = showLegend ? 26 : 0;
    const availW = Math.max(1, plot.width - 16);
    const availH = Math.max(1, plot.height - legendH - 8);
    const gap = Math.min(rawGap, Math.floor(Math.min(availW / gridCols, availH / gridRows) * 0.25));
    const cellW = (availW - gap * (gridCols - 1)) / gridCols;
    const cellH = (availH - gap * (gridRows - 1)) / gridRows;
    const cell = Math.max(0.5, Math.min(cellW, cellH));
    const totalW = cell * gridCols + gap * (gridCols - 1);
    const totalH = cell * gridRows + gap * (gridRows - 1);
    const startX = plot.x + (plot.width - totalW) / 2;
    const startY = plot.y + (plot.height - legendH - totalH) / 2;

    const owner = new Int32Array(totalCells).fill(-1);
    let cursor = 0;
    for (let i = 0; i < counts.length; i++) {
      for (let k = 0; k < counts[i]! && cursor < totalCells; k++) {
        owner[cursor++] = i;
      }
    }

    const catColors = table.rows.map((row, i) => {
      const c = colorField
        ? encodeColor(row, colorField, paletteColor(i))
        : s.color
          ? baseColor
          : paletteColor(i);
      return colorField ? c : (resolved.fill ?? c);
    });

    const nodes: SceneNode[] = [];
    const sumX = new Float64Array(table.rows.length);
    const sumY = new Float64Array(table.rows.length);
    const seen = new Int32Array(table.rows.length);

    // Fill bottom-to-top, left-to-right so shares read naturally like a stacked unit matrix.
    for (let cellIdx = 0; cellIdx < totalCells; cellIdx++) {
      const rFromBottom = Math.floor(cellIdx / gridCols);
      const col = cellIdx % gridCols;
      const r = gridRows - 1 - rFromBottom;
      const x = round(startX + col * (cell + gap));
      const y = round(startY + r * (cell + gap));
      const cat = owner[cellIdx]!;
      if (cat >= 0) {
        sumX[cat]! += x + cell / 2;
        sumY[cat]! += y + cell / 2;
        seen[cat]! += 1;
        nodes.push({
          kind: 'rect',
          x,
          y,
          width: round(cell),
          height: round(cell),
          radius: round(Math.min(radius, cell / 2)),
          style: { ...resolved, fill: catColors[cat]! },
          ref: nodeRef(cat),
        });
      } else {
        nodes.push({
          kind: 'rect',
          x,
          y,
          width: round(cell),
          height: round(cell),
          radius: round(Math.min(radius, cell / 2)),
          style: { fill: emptyColor, opacity: 0.35 },
        });
      }
    }

    const anchors: DatumAnchor[] = [];
    const legendMap = new Map<string, string>();
    for (let i = 0; i < table.rows.length; i++) {
      const row = table.rows[i]!;
      const name = String(row[nameField] ?? '');
      const v = values[i]!;
      const pct = sum > 0 ? Math.round((v / sum) * 100) : 0;
      const legendLabel = `${name} ${pct}%`;
      if (!legendMap.has(legendLabel)) legendMap.set(legendLabel, catColors[i]!);
      if (seen[i]! > 0) {
        anchors.push({
          seriesId: s.id,
          dataIndex: i,
          key: table.keyed ? table.keys[i]! : name,
          x: round(sumX[i]! / seen[i]!),
          y: round(sumY[i]! / seen[i]!),
          color: catColors[i]!,
          kind: 'rect',
          value: v,
        });
      }
    }
    pushGroupLegend(
      nodes,
      legendMap,
      plot,
      theme.tokens['text'] ?? '#0f172a',
      measurer,
      showLegend,
    );
    return { nodes, anchors, meta: { seriesId: s.id, type: 'waffle', states } };
  },
};
