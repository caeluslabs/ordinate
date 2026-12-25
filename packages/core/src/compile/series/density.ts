import type { LineStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { checkGraphicStyle, checkPositive, joinPath, words } from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
} from '../series-compiler.js';
import {
  cartesianCompiler,
  cartesianCompose,
  checkLineStyle,
  linearBaseline,
  normalizeArea,
} from './helpers.js';
import { gaussianKde, sortedFinite } from './kde.js';

const DENSITY_ENCODE_KEYS = /* @__PURE__ */ words('value');

/** Registered Scene IR compiler for Cartesian Gaussian KDE `density` curves. */
export const densitySeriesCompiler: SeriesCompiler = {
  type: 'density',
  normalizer: {
    extraKeys: /* @__PURE__ */ words('color style encode axis bandwidth area'),
    cartesian: true,
    encodeKeys: DENSITY_ENCODE_KEYS,
    checkStyle: checkLineStyle,
    checkStateStyle: checkGraphicStyle,
    traits: {
      includeZero: true,
      linearValue: true,
      clipBounded: true,
      valueHeader: 'Density',
    },
    parseSeries({ raw, path }) {
      const area = normalizeArea(raw, path);
      return {
        area,
        specFields: { area: area ? area.enabled : true },
      };
    },
    parseSource(ctx) {
      const { raw, path, readArray, readRecords, axes, axis } = ctx;
      const bandwidth =
        raw['bandwidth'] === undefined
          ? undefined
          : checkPositive(raw['bandwidth'], joinPath(path, 'bandwidth'));
      const positiveOnly = axis?.x !== undefined && axes[axis.x]?.type === 'log';
      let values: readonly unknown[];
      let sourcePath: string;
      if (raw['encode'] !== undefined) {
        const rec = readRecords(DENSITY_ENCODE_KEYS, false);
        const field = rec.field('value');
        sourcePath = rec.sourcePath;
        values = rec.rows.map((r) => r[field]);
      } else {
        sourcePath = joinPath(path, 'data');
        values = readArray();
      }
      if (values.length < 2) {
        invalidOption('Density chart requires at least 2 observations', sourcePath);
      }
      const sorted = sortedFinite(values, sourcePath);
      const kde = gaussianKde(sorted, bandwidth, 72, 2.2, positiveOnly);
      const rows = kde.xs.map((x, i) => ({ __x: x, __density: kde.ys[i]! }));
      return {
        source: { kind: 'records', rows, rawData: rows },
        encode: { x: '__x', y: '__density' },
        ...(bandwidth !== undefined && { specFields: { bandwidth } }),
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'density' }>;
      return cartesianCompose(
        spec.area === false
          ? [{ type: 'line', encode: { ...spec.encode } }]
          : [
              { type: 'area', encode: { ...spec.encode } },
              { type: 'line', encode: { ...spec.encode } },
            ],
      );
    },
  },
  compile: /* @__PURE__ */ cartesianCompiler('density', (ctx, spec, xBuilt, yBuilt) => {
    const { series: s, seriesIndex, table, baseColor, states, theme, nodeRef } = ctx;
    if (
      (xBuilt.kind !== 'linear' && xBuilt.kind !== 'log') ||
      yBuilt.kind !== 'linear' ||
      table.rows.length < 2
    ) {
      return;
    }
    const userStyle = (s.style ?? {}) as LineStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${seriesIndex}].style`);
    const stroke = resolved.stroke ?? resolved.fill ?? baseColor;
    const strokeWidth = resolved.strokeWidth ?? 2;
    const areaEnabled = spec.area !== false;
    const areaStyle = s.area?.style
      ? resolveStyleColors(s.area.style, theme, `series[${seriesIndex}].area.style`)
      : undefined;
    const basePx = round(linearBaseline(yBuilt.scale));

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    let lineD = '';
    let firstX = 0;
    let lastX = 0;
    let drawn = 0;
    for (let i = 0; i < table.rows.length; i++) {
      const row = table.rows[i]!;
      const xv = row['__x'] as number;
      const yv = row['__density'] as number;
      const px = round(xBuilt.scale(xv));
      const py = round(yBuilt.scale(yv));
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      if (!drawn) firstX = px;
      lastX = px;
      lineD += lineD ? ` L ${px} ${py}` : `M ${px} ${py}`;
      if (i % 3 === 0 || i === table.rows.length - 1) {
        anchors.push({
          seriesId: s.id,
          dataIndex: i,
          key: table.keys[i]!,
          x: px,
          y: py,
          color: stroke,
          kind: 'circle',
          value: yv,
        });
      }
      drawn++;
    }
    if (!lineD) return;
    if (areaEnabled) {
      nodes.push({
        kind: 'path',
        id: 'area-0',
        d: `${lineD} L ${lastX} ${basePx} L ${firstX} ${basePx} Z`,
        style: {
          fill: areaStyle?.fill ?? stroke,
          opacity: areaStyle?.opacity ?? 0.22,
        },
      });
    }
    nodes.push({
      kind: 'path',
      id: 'line-0',
      d: lineD,
      style: {
        stroke,
        strokeWidth,
        ...(resolved.opacity !== undefined && { opacity: resolved.opacity }),
        ...(resolved.lineDash && { lineDash: resolved.lineDash }),
      },
      ref: nodeRef(0),
    });
    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'density', states },
    };
  }),
};
