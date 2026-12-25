import type { ChordStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import {
  checkArray,
  checkGraphicStyle,
  checkNumber,
  checkObj,
  checkString,
  GRAPHIC_STYLE_SCHEMA,
  joinPath,
  styleValidator,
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
import { LABEL_FONT, middleTextNode, TAU, truncateLabel } from './helpers.js';

const CHORD_DATA_KEYS = /* @__PURE__ */ words('names matrix');
const CHORD_STYLE_SCHEMA: ObjectSchema = {
  ...GRAPHIC_STYLE_SCHEMA,
  padAngle: (v, p) => checkNumber(v, p, 0, 0.4),
  ribbonOpacity: (v, p) => checkNumber(v, p, 0, 1),
};

interface ChordRow extends Record<string, unknown> {
  readonly name: string;
  readonly total: number;
  readonly matrix: readonly (readonly number[])[];
}

function parseChordData(input: unknown, path: string) {
  const data = checkObj(input, CHORD_DATA_KEYS, 'chord data field', path);
  const rawNames = checkArray(data['names'], joinPath(path, 'names'));
  if (rawNames.length < 2)
    invalidOption('Chord diagram requires at least 2 names', joinPath(path, 'names'));
  const names = rawNames.map((n, i) => checkString(n, `${path}.names[${i}]`));
  const rawMatrix = checkArray(data['matrix'], joinPath(path, 'matrix'));
  if (rawMatrix.length !== names.length) {
    invalidOption('Chord matrix row count must match names length', joinPath(path, 'matrix'));
  }
  const n = names.length;
  const matrix: number[][] = [];
  const totals = new Float64Array(n);
  let grandTotal = 0;
  for (let i = 0; i < n; i++) {
    const rowArr = checkArray(rawMatrix[i], `${path}.matrix[${i}]`);
    if (rowArr.length !== n) {
      invalidOption('Chord matrix must be square', `${path}.matrix[${i}]`);
    }
    const row: number[] = [];
    for (let j = 0; j < n; j++) {
      const v = checkNumber(rowArr[j], `${path}.matrix[${i}][${j}]`, 0);
      row.push(v);
      totals[i]! += v;
      totals[j]! += v;
      grandTotal += v;
    }
    matrix.push(row);
  }
  if (!(grandTotal > 0))
    invalidOption('Chord matrix must contain positive flow', joinPath(path, 'matrix'));
  const rows: ChordRow[] = names.map((name, i) => ({
    name,
    total: totals[i]!,
    matrix: i === 0 ? matrix : [],
  }));
  return { rows, rawData: names };
}

/** Registered Scene IR compiler for circular flow `chord` diagrams. */
export const chordSeriesCompiler: SeriesCompiler = {
  type: 'chord',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style'),
    exclusiveMessage: 'Cannot mix chord with other series',
    checkStyle: /* @__PURE__ */ styleValidator(CHORD_STYLE_SCHEMA),
    checkStateStyle: checkGraphicStyle,
    traits: {
      valueHeader: 'Total',
      formatCell: (_spec, table, index, fmt, format) => {
        const row = table.rows[index] as ChordRow | undefined;
        return row ? format(row.total, fmt) : '—';
      },
    },
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === 'chord')) {
        if (input['axes'] !== undefined)
          invalidOption('Chord diagram does not support axes', 'axes');
        if (tooltip.trigger === 'axis')
          invalidOption('Chord diagram uses item tooltips', 'tooltip.trigger');
      }
      return undefined;
    },
    parseSource({ raw, path }) {
      const { rows, rawData } = parseChordData(raw['data'], joinPath(path, 'data'));
      return {
        source: { kind: 'records', rows, rawData },
        encode: { x: 'name', y: 'total' },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'chord' }>;
      return {
        coordinate: { type: 'polar' },
        marks: [
          { type: 'arc', encode: { angle: 'total', group: 'name' } },
          { type: 'area', encode: { ...spec.encode } },
        ],
      };
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex,
      table,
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
    const rows = table.rows as readonly ChordRow[];
    const n = rows.length;
    const matrix = rows[0]!.matrix;
    const userStyle = (s.style ?? {}) as ChordStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const padAngle = Math.min(userStyle.padAngle ?? 0.045, (TAU * 0.5) / Math.max(1, n));
    const ribbonOpacity = userStyle.ribbonOpacity ?? 0.42;

    const cx = plot.x + plot.width / 2;
    const cy = plot.y + plot.height / 2;
    const labelMargin = Math.min(68, plot.width * 0.24);
    const rOuter = Math.max(12, Math.min(plot.width / 2 - labelMargin, plot.height / 2 - 24));
    const thickness = Math.max(8, Math.min(18, rOuter * 0.12));
    const rInner = Math.max(12, rOuter - thickness);

    // Symmetrized arc weight = outgoing + incoming so ribbons fill both ends proportionally.
    const outSum = new Float64Array(n);
    const inSum = new Float64Array(n);
    const arcSum = new Float64Array(n);
    let totalWeight = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const v = matrix[i]![j]!;
        outSum[i]! += v;
        inSum[j]! += v;
      }
    }
    for (let i = 0; i < n; i++) {
      arcSum[i] = outSum[i]! + inSum[i]!;
      totalWeight += arcSum[i]!;
    }
    const availAngle = Math.max(0.2, TAU - n * padAngle);
    const kAngle = totalWeight > 0 ? availAngle / totalWeight : 0;

    // Angles are 0 at 12 o'clock clockwise (library convention).
    const startA = new Float64Array(n);
    const endA = new Float64Array(n);
    const cursorOut = new Float64Array(n);
    const cursorIn = new Float64Array(n);
    let cur = 0;
    for (let i = 0; i < n; i++) {
      startA[i] = cur;
      const span = arcSum[i]! * kAngle;
      endA[i] = cur + span;
      cursorOut[i] = cur;
      cursorIn[i] = cur + outSum[i]! * kAngle;
      cur = endA[i]! + padAngle;
    }

    const pt = (r: number, a: number) =>
      [round(cx + r * Math.sin(a)), round(cy - r * Math.cos(a))] as const;

    // Ribbons drawn first behind outer arcs.
    let ribbonIdx = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const v = matrix[i]![j]!;
        if (!(v > 0)) continue;
        const a0 = cursorOut[i]!;
        const a1 = a0 + v * kAngle;
        cursorOut[i] = a1;
        const b0 = cursorIn[j]!;
        const b1 = b0 + v * kAngle;
        cursorIn[j] = b1;
        const [sx0, sy0] = pt(rInner, a0);
        const [sx1, sy1] = pt(rInner, a1);
        const [tx0, ty0] = pt(rInner, b0);
        const [tx1, ty1] = pt(rInner, b1);
        const largeSrc = a1 - a0 > Math.PI ? 1 : 0;
        const largeTgt = b1 - b0 > Math.PI ? 1 : 0;
        const cRx = round(cx);
        const cRy = round(cy);
        const d =
          `M ${sx0} ${sy0} A ${round(rInner)} ${round(rInner)} 0 ${largeSrc} 1 ${sx1} ${sy1} ` +
          `Q ${cRx} ${cRy} ${tx0} ${ty0} ` +
          `A ${round(rInner)} ${round(rInner)} 0 ${largeTgt} 1 ${tx1} ${ty1} ` +
          `Q ${cRx} ${cRy} ${sx0} ${sy0} Z`;
        nodes.push({
          kind: 'path',
          id: `ribbon-${ribbonIdx++}`,
          d,
          style: { fill: paletteColor(i), opacity: ribbonOpacity },
        });
      }
    }

    // Outer group arcs & rim labels.
    const textColor = theme.tokens['text'] ?? '#0f172a';
    for (let i = 0; i < n; i++) {
      if (!(arcSum[i]! > 0)) continue;
      const col = paletteColor(i);
      const a0 = startA[i]!;
      const a1 = endA[i]!;
      const mid = (a0 + a1) / 2;
      nodes.push({
        kind: 'arc',
        id: `group-${i}`,
        cx: round(cx),
        cy: round(cy),
        innerRadius: round(rInner),
        outerRadius: round(rOuter),
        startAngle: a0,
        endAngle: a1,
        style: {
          stroke: theme.background,
          strokeWidth: 1.5,
          ...resolved,
          fill: resolved.fill ?? col,
        },
        ref: nodeRef(i),
      });
      const [ax, ay] = pt((rInner + rOuter) / 2, mid);
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keys[i]!,
        x: ax,
        y: ay,
        color: resolved.fill ?? col,
        kind: 'arc',
        value: rows[i]!.total,
      });
      const sinM = Math.sin(mid);
      const align: 'start' | 'middle' | 'end' =
        sinM > 0.15 ? 'start' : sinM < -0.15 ? 'end' : 'middle';
      const [lx, ly] = pt(rOuter + 12, mid);
      const txt = truncateLabel(rows[i]!.name, Math.max(24, labelMargin - 6), LABEL_FONT, measurer);
      nodes.push(middleTextNode(txt, lx, ly, textColor, align));
    }

    return { nodes, anchors, meta: { seriesId: s.id, type: 'chord', states } };
  },
};
