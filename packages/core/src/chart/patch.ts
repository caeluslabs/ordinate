import { OrdinateError } from '../diagnostics/errors.js';
import type { AnyRow } from '../normalize/types.js';

const isPlainObject = (v: unknown): v is AnyRow =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);

/**
 * Returns a detached snapshot of user options: clones plain objects and non-data arrays,
 * while sharing data array and function references (per `docs/design/api-spec.md`).
 */
export function cloneOptionSnapshot<T>(value: T, key?: string): T {
  if (key === 'data' || typeof value === 'function' || value instanceof Date) return value;
  if (Array.isArray(value)) {
    return value.map((item) => cloneOptionSnapshot(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: AnyRow = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = cloneOptionSnapshot(v, k);
    }
    return out as T;
  }
  return value;
}

/**
 * Deep-merges plain objects; replaces primitives, functions, Dates, and arrays atomically.
 * `undefined` leaves unchanged; `null` resets optional settings (`delete key`).
 * `null` inside data arrays stays data.
 */
function mergeObject(base: AnyRow, patch: AnyRow): AnyRow {
  const out: AnyRow = { ...base };
  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) continue;
    if (val === null) {
      delete out[key];
      continue;
    }
    if (isPlainObject(val) && isPlainObject(out[key])) {
      out[key] = mergeObject(out[key] as AnyRow, val);
    } else if (key === 'data' || typeof val === 'function' || val instanceof Date) {
      out[key] = val;
    } else {
      out[key] = cloneOptionSnapshot(val, key);
    }
  }
  return out;
}

/**
 * Applies a `ChartPatch` to a raw public-shape options object without mutating `current`.
 * Implements the patch semantics of `docs/design/api-spec.md` §3.
 */
export function applyChartPatch(current: AnyRow, patch: unknown): AnyRow {
  if (!isPlainObject(patch)) {
    throw new OrdinateError('invalid-option', 'update() patch must be an object');
  }
  const isShorthand = current['type'] !== undefined;
  const next = cloneOptionSnapshot(current);

  const { series: seriesPatches, ...rest } = patch;
  const merged = mergeObject(next, rest);

  if (seriesPatches === undefined) return merged;
  if (!Array.isArray(seriesPatches)) {
    throw new OrdinateError('invalid-option', "'series' patch must be an array", {
      path: 'series',
    });
  }

  if (isShorthand) {
    // Shorthand may patch its existing named series; structural changes require replace().
    for (let i = 0; i < seriesPatches.length; i++) {
      const sp = seriesPatches[i];
      if (!isPlainObject(sp) || typeof sp['id'] !== 'string' || !sp['id']) {
        throw new OrdinateError('invalid-option', 'Series patch requires an explicit string id', {
          path: `series[${i}].id`,
        });
      }
      if (sp['remove'] === true) {
        throw new OrdinateError(
          'invalid-option',
          'Cannot remove the sole series in shorthand mode; use replace()',
          { path: `series[${i}]` },
        );
      }
      if (current['id'] !== sp['id']) {
        throw new OrdinateError(
          'invalid-option',
          `Cannot add or patch unknown series '${sp['id']}' in shorthand mode; use replace()`,
          { path: `series[${i}].id` },
        );
      }
      if (sp['type'] !== undefined && sp['type'] !== current['type']) {
        throw new OrdinateError('invalid-option', "Changing series 'type' requires replace()", {
          path: `series[${i}].type`,
        });
      }
      const { id: _id, remove: _rm, ...fields } = sp;
      void _id;
      void _rm;
      Object.assign(merged, mergeObject(merged, fields));
    }
    return merged;
  }

  // Canonical series array patch: match by explicit id, preserve order, append full defs, remove via { id, remove: true }.
  const list = Array.isArray(merged['series'])
    ? (merged['series'] as AnyRow[]).map((s) => ({ ...s }))
    : [];

  for (let i = 0; i < seriesPatches.length; i++) {
    const sp = seriesPatches[i];
    const p = `series[${i}]`;
    if (!isPlainObject(sp) || typeof sp['id'] !== 'string' || !sp['id']) {
      throw new OrdinateError('invalid-option', 'Series patch requires an explicit string id', {
        path: `${p}.id`,
      });
    }
    const id = sp['id'];
    const idx = list.findIndex((s) => s['id'] === id);

    if (sp['remove'] === true) {
      if (idx === -1) {
        throw new OrdinateError('invalid-option', `Cannot remove unknown series '${id}'`, {
          path: `${p}.id`,
        });
      }
      list.splice(idx, 1);
      continue;
    }

    if (idx === -1) {
      if (sp['type'] === undefined) {
        throw new OrdinateError(
          'invalid-option',
          `Unknown series '${id}'; include a full series definition with 'type' to append`,
          { path: `${p}.id` },
        );
      }
      const { remove: _rm, ...newSeries } = sp;
      void _rm;
      list.push(cloneOptionSnapshot(newSeries));
    } else {
      const existing = list[idx]!;
      if (sp['type'] !== undefined && sp['type'] !== existing['type']) {
        throw new OrdinateError('invalid-option', "Changing series 'type' requires replace()", {
          path: `${p}.type`,
        });
      }
      const { remove: _rm, ...fields } = sp;
      void _rm;
      list[idx] = mergeObject(existing, fields);
    }
  }

  if (list.length === 0) {
    throw new OrdinateError('invalid-option', 'Cannot remove the last series', { path: 'series' });
  }
  merged['series'] = list;
  return merged;
}
