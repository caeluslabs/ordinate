import type { Registration } from '../api/ordinate-api.js';
import { mapSeriesCompiler } from '../compile/series/map.js';
import { builtin } from '../registry/builtin.js';

export type {
  GeoFeature,
  GeoFeatureCollection,
  GeoGeometry,
  GeoMultiPolygon,
  GeoPolygon,
  GeoPosition,
  GeoProjection,
  MapData,
  MapDatum,
  Registration,
} from '../api/ordinate-api.js';

/** Explicit registration keeps geographic projection and polygon compilation out of core bundles. */
export const map: Registration = /* @__PURE__ */ builtin('series', 'map', mapSeriesCompiler);
