import type { GeoProjection } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import type { SeriesSpec } from '../../model/from-series.js';
import { isPlainObject } from '../../normalize/option-object.js';
import {
  checkArray,
  checkNumber,
  checkObj,
  checkString,
  isFiniteNum,
  joinPath,
  words,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import { labelGrid } from '../label-grid.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { isDarkBg, LABEL_FONT, middleTextNode, truncateLabel } from './helpers.js';

const DEFAULT_MAP_PALETTE = ['#dbeafe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1e40af'];
const DARK_MAP_PALETTE = ['#1e3a5f', '#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa', '#93c5fd'];
const MAX_MERCATOR_LAT = 85.051129;
const DEG_TO_RAD = Math.PI / 180;
const EXTRA_KEYS = /* @__PURE__ */ words('color style projection');
const FEATURE_KEYS = /* @__PURE__ */ words('type id properties geometry');
const GEOMETRY_KEYS = /* @__PURE__ */ words('type coordinates');
const DATA_KEYS = /* @__PURE__ */ words('geo values');
const VALUE_KEYS = /* @__PURE__ */ words('id value name');

type Ring = readonly (readonly [number, number])[];
type MapRow = {
  readonly id: string;
  readonly name: string;
  readonly value: number | null;
  readonly rings: readonly Ring[];
};
type MapChartState = {
  readonly legend: false | 'top' | 'bottom';
};
type MapSpec = Extract<SeriesSpec, { type: 'map' }> & {
  readonly legend?: false | 'top' | 'bottom';
};

function parseRing(input: unknown, path: string): Ring {
  const arr = checkArray(input, path);
  if (arr.length < 3) invalidOption('Polygon ring requires at least 3 positions', path);
  return arr.map((pos, i) => {
    const p = `${path}[${i}]`;
    const tuple = checkArray(pos, p);
    if (tuple.length < 2) invalidOption('Expected [lon, lat] position', p);
    const lon = checkNumber(tuple[0], `${p}[0]`);
    const lat = checkNumber(tuple[1], `${p}[1]`);
    return [lon, lat] as const;
  });
}

function parsePolygonRings(coords: unknown, path: string): Ring[] {
  const rings = checkArray(coords, path);
  if (!rings.length) invalidOption('Polygon requires at least one ring', path);
  return rings.map((ring, i) => parseRing(ring, `${path}[${i}]`));
}

function parseFeatureId(
  feature: Record<string, unknown>,
  props: Record<string, unknown> | null,
  index: number,
): string {
  const rawId = feature['id'];
  if (typeof rawId === 'string' && rawId.length > 0) return rawId;
  if (isFiniteNum(rawId)) return String(rawId);
  if (props) {
    for (const key of ['id', 'iso_a3', 'code', 'name']) {
      const candidate = props[key];
      if (typeof candidate === 'string' && candidate.length > 0) return candidate;
      if (isFiniteNum(candidate)) return String(candidate);
    }
  }
  return String(index);
}

function parseMapData(input: unknown, path: string) {
  const data = checkObj(input, DATA_KEYS, 'map data field', path);
  const geoPath = joinPath(path, 'geo');
  const geo = checkObj(data['geo'], ['type', 'features'], 'GeoJSON field', geoPath);
  if (geo['type'] !== 'FeatureCollection') {
    invalidOption("Expected GeoJSON type 'FeatureCollection'", joinPath(geoPath, 'type'));
  }
  const features = checkArray(geo['features'], joinPath(geoPath, 'features'));
  if (!features.length)
    invalidOption(
      'FeatureCollection must contain at least one feature',
      joinPath(geoPath, 'features'),
    );

  const valueById = new Map<string, { value: number | null; name?: string }>();
  if (data['values'] !== undefined) {
    const valuesPath = joinPath(path, 'values');
    const list = checkArray(data['values'], valuesPath);
    for (let i = 0; i < list.length; i++) {
      const p = `${valuesPath}[${i}]`;
      const item = checkObj(list[i], VALUE_KEYS, 'map value field', p);
      const id = checkString(item['id'], joinPath(p, 'id'));
      if (valueById.has(id)) invalidOption(`Duplicate map value id '${id}'`, joinPath(p, 'id'));
      const rawVal = item['value'];
      const value = rawVal === null ? null : checkNumber(rawVal, joinPath(p, 'value'));
      const name =
        item['name'] === undefined ? undefined : checkString(item['name'], joinPath(p, 'name'));
      valueById.set(id, name !== undefined ? { value, name } : { value });
    }
  }

  const seenIds = new Set<string>();
  const rows: MapRow[] = [];
  const rawData: { id: string; name: string; value: number | null }[] = [];

  for (let i = 0; i < features.length; i++) {
    const fp = `${geoPath}.features[${i}]`;
    const feat = checkObj(features[i], FEATURE_KEYS, 'GeoJSON feature field', fp);
    if (feat['type'] !== 'Feature') {
      invalidOption("Expected GeoJSON feature type 'Feature'", joinPath(fp, 'type'));
    }
    const rawProps = feat['properties'];
    if (rawProps !== undefined && rawProps !== null && !isPlainObject(rawProps)) {
      invalidOption('Expected properties object or null', joinPath(fp, 'properties'));
    }
    const props = isPlainObject(rawProps) ? rawProps : null;
    const id = parseFeatureId(feat, props, i);
    if (seenIds.has(id)) invalidOption(`Duplicate feature id '${id}'`, joinPath(fp, 'id'));
    seenIds.add(id);

    const geomPath = joinPath(fp, 'geometry');
    const geom = checkObj(feat['geometry'], GEOMETRY_KEYS, 'GeoJSON geometry field', geomPath);
    const coordsPath = joinPath(geomPath, 'coordinates');
    let rings: Ring[];
    if (geom['type'] === 'Polygon') {
      rings = parsePolygonRings(geom['coordinates'], coordsPath);
    } else if (geom['type'] === 'MultiPolygon') {
      const polys = checkArray(geom['coordinates'], coordsPath);
      if (!polys.length) invalidOption('MultiPolygon requires at least one polygon', coordsPath);
      rings = polys.flatMap((poly, pi) => parsePolygonRings(poly, `${coordsPath}[${pi}]`));
    } else {
      invalidOption("Expected 'Polygon' or 'MultiPolygon' geometry", joinPath(geomPath, 'type'));
    }

    const entry = valueById.get(id);
    const propName =
      props && typeof props['name'] === 'string' && props['name'].length > 0 ? props['name'] : id;
    const name = entry?.name ?? propName;
    const value = entry ? entry.value : null;

    rows.push({ id, name, value, rings });
    rawData.push({ id, name, value });
  }

  return { rows, rawData };
}

function projectPoint(
  lon: number,
  lat: number,
  projection: GeoProjection,
): readonly [number, number] {
  if (projection === 'mercator') {
    const clamped = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
    const phi = clamped * DEG_TO_RAD;
    return [lon * DEG_TO_RAD, -Math.log(Math.tan(Math.PI / 4 + phi / 2))];
  }
  return [lon, -lat];
}

function ringCentroidAndBox(ring: readonly number[]) {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  let twiceArea = 0,
    cx = 0,
    cy = 0;
  const len = ring.length;
  for (let i = 0; i < len; i += 2) {
    const x0 = ring[i]!,
      y0 = ring[i + 1]!;
    const next = i + 2 < len ? i + 2 : 0;
    const x1 = ring[next]!,
      y1 = ring[next + 1]!;
    if (x0 < minX) minX = x0;
    if (x0 > maxX) maxX = x0;
    if (y0 < minY) minY = y0;
    if (y0 > maxY) maxY = y0;
    const cross = x0 * y1 - x1 * y0;
    twiceArea += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  const area = Math.abs(twiceArea) / 2;
  if (area > 1e-6) {
    return {
      area,
      cx: cx / (3 * twiceArea),
      cy: cy / (3 * twiceArea),
      minX,
      maxX,
      minY,
      maxY,
    };
  }
  return {
    area,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    minX,
    maxX,
    minY,
    maxY,
  };
}

function mapColor(
  value: number | null,
  min: number,
  max: number,
  colors: readonly string[],
  missing: string,
): string {
  if (value === null || !isFiniteNum(value) || min > max) return missing;
  if (min === max) return colors[colors.length - 1]!;
  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const idx = Math.min(colors.length - 1, Math.floor(ratio * colors.length));
  return colors[idx]!;
}

/** Modular Scene IR compiler for choropleth GeoJSON `map` series (`@caelushq/ordinate/geo`). */
export const mapSeriesCompiler: SeriesCompiler = {
  type: 'map',
  normalizer: {
    traits: { hideChartLegend: true },
    extraKeys: EXTRA_KEYS,
    exclusiveMessage: 'Cannot mix map with other series',
    normalizeAppearance(theme, palette) {
      if (palette && palette.length < 2) {
        invalidOption('Map needs at least two colors', 'palette');
      }
      if (isPlainObject(theme) && Array.isArray(theme['palette']) && theme['palette'].length < 2) {
        invalidOption('Map needs at least two colors', 'theme.palette');
      }
      return { theme, palette };
    },
    initChart({ input, legend, tooltip }): MapChartState {
      if (input['axes'] !== undefined) invalidOption('Map does not support axes', 'axes');
      if (tooltip.trigger === 'axis') invalidOption('Map uses item tooltips', 'tooltip.trigger');
      if (legend.position === 'left' || legend.position === 'right') {
        invalidOption('Use top or bottom', 'legend.position');
      }
      const rawLeg = isPlainObject(input['legend']) ? input['legend'] : {};
      if (rawLeg['interactive'] === true) {
        invalidOption('Color scale is static', 'legend.interactive');
      }
      return {
        legend:
          legend.enabled !== false &&
          ((rawLeg['position'] as 'top' | 'bottom' | undefined) ?? 'bottom'),
      };
    },
    parseSeries({ raw, path, chartState }) {
      const projection = raw['projection'];
      if (
        projection !== undefined &&
        projection !== 'equirectangular' &&
        projection !== 'mercator'
      ) {
        invalidOption("Expected 'equirectangular' or 'mercator'", joinPath(path, 'projection'));
      }
      const state = chartState as MapChartState;
      return {
        specFields: {
          legend: state.legend,
          ...(projection !== undefined && { projection }),
        },
      };
    },
    parseSource({ raw, path }) {
      const { rows, rawData } = parseMapData(raw['data'], joinPath(path, 'data'));
      return {
        source: { kind: 'records', rows, rawData, dataKey: 'id' },
        encode: { x: 'name', y: 'value', color: 'value' },
      };
    },
    compose(rawSpec) {
      const spec = rawSpec as Extract<SeriesSpec, { type: 'map' }>;
      return {
        coordinate: {
          type: 'geo',
          ...(spec.projection !== undefined && { projection: spec.projection }),
        },
        marks: [{ type: 'area', encode: { ...spec.encode } }],
      };
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const { series: s, seriesIndex, table, theme, plot, measurer, nodeRef, states, hidden } = ctx;
    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'map' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes, anchors };
    }
    const spec = s.spec as MapSpec;
    const projection: GeoProjection = spec.projection ?? 'equirectangular';
    const legend = spec.legend ?? 'bottom';
    const rows = table.rows as readonly MapRow[];
    const colors = theme.hasPalette
      ? theme.palette
      : isDarkBg(theme.background)
        ? DARK_MAP_PALETTE
        : DEFAULT_MAP_PALETTE;
    if (colors.length < 2) invalidOption('Map needs at least two colors', 'theme.palette');
    const missing = theme.tokens['border'] ?? '#e2e8f0';
    const userStyle = resolveStyleColors(s.style, theme, `series[${seriesIndex}].style`);

    const keyHeight = legend && plot.height > 75 ? 26 : 0;
    const inset = 6;
    const mapX = plot.x + inset;
    const mapY = plot.y + (legend === 'top' ? keyHeight : 0) + inset;
    const mapW = Math.max(1, plot.width - inset * 2);
    const mapH = Math.max(1, plot.height - keyHeight - inset * 2);

    let minPX = Infinity,
      maxPX = -Infinity,
      minPY = Infinity,
      maxPY = -Infinity;
    let minVal = Infinity,
      maxVal = -Infinity;

    const projected = rows.map((row) => {
      if (row.value !== null && isFiniteNum(row.value)) {
        if (row.value < minVal) minVal = row.value;
        if (row.value > maxVal) maxVal = row.value;
      }
      return row.rings.map((ring) =>
        ring.map(([lon, lat]) => {
          const [px, py] = projectPoint(lon, lat, projection);
          if (px < minPX) minPX = px;
          if (px > maxPX) maxPX = px;
          if (py < minPY) minPY = py;
          if (py > maxPY) maxPY = py;
          return [px, py] as const;
        }),
      );
    });

    const spanX = Math.max(1e-6, maxPX - minPX);
    const spanY = Math.max(1e-6, maxPY - minPY);
    const scale = Math.min(mapW / spanX, mapH / spanY);
    const offsetX = mapX + (mapW - spanX * scale) / 2;
    const offsetY = mapY + (mapH - spanY * scale) / 2;

    const occupied = labelGrid({ x: mapX, y: mapY, width: mapW, height: mapH }, 4);
    const labels: SceneNode[] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const pRings = projected[i]!;
      const fill = mapColor(row.value, minVal, maxVal, colors, missing);
      const hitPolygons: number[][] = [];
      let d = '';
      let best = {
        area: -1,
        cx: mapX + mapW / 2,
        cy: mapY + mapH / 2,
        minX: 0,
        maxX: 0,
        minY: 0,
        maxY: 0,
      };

      for (const ring of pRings) {
        const flat: number[] = [];
        for (let k = 0; k < ring.length; k++) {
          const [px, py] = ring[k]!;
          const sx = round(offsetX + (px - minPX) * scale);
          const sy = round(offsetY + (py - minPY) * scale);
          flat.push(sx, sy);
          d += (k === 0 ? 'M' : 'L') + sx + ' ' + sy;
        }
        if (flat.length >= 6) {
          d += 'Z';
          hitPolygons.push(flat);
          const stats = ringCentroidAndBox(flat);
          if (stats.area > best.area) best = stats;
        }
      }

      if (!hitPolygons.length) continue;

      const featFill = userStyle.fill ?? fill;
      nodes.push({
        kind: 'path',
        id: `feature-${i}`,
        d,
        hitPolygons,
        style: {
          ...userStyle,
          fill: featFill,
          stroke: userStyle.stroke ?? theme.background,
          strokeWidth: userStyle.strokeWidth ?? 1,
        },
        ref: nodeRef(i),
      });

      const cx = round(best.cx);
      const cy = round(best.cy);
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keyed ? table.keys[i]! : row.id,
        x: cx,
        y: cy,
        color: featFill,
        kind: 'rect',
        value: row.value,
      });

      const boxW = best.maxX - best.minX;
      const boxH = best.maxY - best.minY;
      if (boxW >= 24 && boxH >= 16) {
        const fullW = measurer.measure(row.name, LABEL_FONT).width + 6;
        const text =
          fullW <= boxW + 18
            ? row.name
            : boxW >= 54
              ? truncateLabel(row.name, boxW - 8, LABEL_FONT, measurer)
              : '';
        const tw = text ? measurer.measure(text, LABEL_FONT).width + 6 : 0;
        if (text && occupied.reserve(cx, cy, tw)) {
          labels.push(
            {
              kind: 'rect',
              x: round(cx - tw / 2),
              y: round(cy - 8),
              width: round(tw),
              height: 16,
              radius: 3,
              style: { fill: theme.background, opacity: 0.78 },
            },
            middleTextNode(text, cx, cy, theme.tokens['text'] ?? '#0f172a'),
          );
        }
      }
    }

    nodes.push(...labels);

    if (seriesIndex === 0 && keyHeight) {
      const y = legend === 'top' ? plot.y + 11 : plot.y + plot.height - 10;
      const center = plot.x + plot.width / 2;
      const label = (text: string, x: number, anchor: 'middle' | 'end' | 'start' = 'middle') =>
        nodes.push(middleTextNode(text, x, y, theme.mutedText, anchor));
      if (minVal > maxVal) {
        label('No data', center);
      } else {
        const ramp = minVal === maxVal ? [colors[colors.length - 1]!] : colors;
        const lo = String(minVal);
        const hi = minVal === maxVal ? '' : String(maxVal);
        const width = (t: string) => measurer.measure(t, LABEL_FONT).width;
        const space = plot.width - width(lo) - width(hi) - 16;
        const step = Math.min(22, space / ramp.length);
        if (step > 0) {
          const start = center - (step * ramp.length + width(hi) - width(lo)) / 2;
          label(lo, start - 6, 'end');
          ramp.forEach((fill, i) =>
            nodes.push({
              kind: 'rect',
              x: round(start + i * step),
              y: round(y - 5),
              width: round(step),
              height: 10,
              style: { fill },
            }),
          );
          if (hi) label(hi, start + step * ramp.length + 6, 'start');
        }
      }
    }

    return {
      nodes,
      anchors,
      meta: { seriesId: s.id, type: 'map', states },
    };
  },
};
