import { invalidOption } from '../diagnostics/errors.js';
import { isPlainObject } from '../normalize/option-object.js';
import type { AnyRow } from '../normalize/types.js';

/**
 * Returns a detached snapshot of user options: clones plain objects and non-data arrays,
 * while sharing data array and function references (per `docs/design/api-spec.md`).
 */
export function cloneOptionSnapshot<T>(value: T, key?: string): T {
  if (key === 'data') return value;
  if (value instanceof Date) return new Date(value.getTime()) as unknown as T;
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
    if (key !== 'data' && isPlainObject(val) && isPlainObject(out[key])) {
      out[key] = mergeObject(out[key] as AnyRow, val);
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
export function applyChartPatch(current: AnyRow, patch: unknown, alreadyDetached = false): AnyRow {
  if (!isPlainObject(patch)) {
    invalidOption('update() patch must be an object');
  }
  const isShorthand = current['type'] !== undefined;
  const next = alreadyDetached ? current : cloneOptionSnapshot(current);

  const { series: seriesPatches, ...rest } = patch;
  if (isShorthand && rest['type'] !== undefined && rest['type'] !== current['type']) {
    invalidOption("Changing series 'type' requires replace()", 'type');
  }
  let merged = mergeObject(next, rest);

  if (seriesPatches === undefined) return merged;
  if (!Array.isArray(seriesPatches)) {
    invalidOption('Expected an array', 'series');
  }

  const list: AnyRow[] = Array.isArray(merged['series']) ? [...merged['series']] : [];

  for (let i = 0; i < seriesPatches.length; i++) {
    const sp = seriesPatches[i];
    const p = `series[${i}]`;
    if (!isPlainObject(sp) || typeof sp['id'] !== 'string' || !sp['id']) {
      invalidOption('Expected a non-empty string', `${p}.id`);
    }
    const { id, remove, ...fields } = sp;
    if (remove !== undefined && typeof remove !== 'boolean') {
      invalidOption('Expected a boolean', `${p}.remove`);
    }
    const idx = isShorthand ? -1 : list.findIndex((s) => s['id'] === id);
    const existing = isShorthand ? current : list[idx];
    if (isShorthand) {
      if (remove === true) {
        invalidOption('Cannot remove the last series', p);
      }
      if (current['id'] !== id) {
        invalidOption(`Unknown series '${id}'. Use replace()`, `${p}.id`);
      }
    } else if (remove === true) {
      if (idx === -1) {
        invalidOption(`Cannot remove unknown series '${id}'`, `${p}.id`);
      }
      list.splice(idx, 1);
      continue;
    }
    if (existing && fields['type'] !== undefined && fields['type'] !== existing['type']) {
      invalidOption("Changing series 'type' requires replace()", `${p}.type`);
    }
    if (isShorthand) {
      merged = mergeObject(merged, fields);
    } else if (existing) {
      list[idx] = mergeObject(existing, { id, ...fields });
    } else {
      if (fields['type'] === undefined) {
        invalidOption(`New series '${id}' requires 'type'`, `${p}.id`);
      }
      list.push(cloneOptionSnapshot({ id, ...fields }));
    }
  }

  if (isShorthand) return merged;
  if (list.length === 0) {
    invalidOption('Cannot remove the last series', 'series');
  }
  merged['series'] = list;
  return merged;
}
