import type { Key } from '../api/ordinate-api.js';
import type { Rect } from '../layout/types.js';
import { containsPoint } from '../scene/bounds.js';
import type {
  AnchorChunk,
  AnchorColumns,
  DatumAnchor,
  SeriesAnchorColumns,
} from './series-compiler.js';

const KIND_NAMES = ['rect', 'circle', 'arc'] as const;

export function materializeAnchor(cols: AnchorColumns, i: number): DatumAnchor {
  const si = cols.seriesIndices?.[i] ?? 0;
  const di = cols.dataIndices[i]!;
  const val = cols.values[i]!;
  const pieTotal = cols.pieTotals?.[i];
  const kindCode = cols.kinds ? cols.kinds[i]! : (cols.kindCode ?? (cols.allCircle ? 1 : 0));
  return {
    seriesId: cols.seriesIds[si]!,
    dataIndex: di,
    key: cols.keys?.[i] ?? (cols.keyOffset !== undefined ? cols.keyOffset + di : di),
    x: cols.xs[i]!,
    y: cols.ys[i]!,
    color: cols.colors?.[i] ?? cols.seriesColors[si]!,
    kind: KIND_NAMES[kindCode]!,
    value: Number.isNaN(val) ? null : val,
    ...(pieTotal !== undefined && !Number.isNaN(pieTotal) && { pieTotal }),
  };
}

export function anchorChunkOverflows(chunk: AnchorChunk, plot: Rect): boolean {
  if (!('count' in chunk)) return chunk.some((a) => !containsPoint(plot, a.x, a.y));
  for (let i = 0; i < chunk.count; i++) {
    if (!containsPoint(plot, chunk.xs[i]!, chunk.ys[i]!)) return true;
  }
  return false;
}

function singleSeries(chunk: SeriesAnchorColumns): AnchorColumns {
  return {
    ...chunk,
    allCircle: chunk.kindCode === 1,
    seriesIds: [chunk.seriesId],
    seriesColors: [chunk.color],
  };
}

export function mergeAnchorChunks(chunks: readonly AnchorChunk[], plot?: Rect): AnchorColumns {
  const first = chunks[0];
  const singleChunk = chunks.length === 1 && first && 'count' in first ? first : undefined;
  if (!plot && singleChunk) return singleSeries(singleChunk);

  let count = 0;
  let start = -1;
  let end = 0;
  for (const chunk of chunks) {
    if (!plot) count += 'count' in chunk ? chunk.count : chunk.length;
    else if ('count' in chunk) {
      for (let i = 0; i < chunk.count; i++)
        if (containsPoint(plot, chunk.xs[i]!, chunk.ys[i]!)) {
          if (!count) start = i;
          end = i + 1;
          count++;
        }
    } else for (const a of chunk) if (containsPoint(plot, a.x, a.y)) count++;
  }
  // Zoom commonly clips just the connector at each edge. Share the visible
  // columns only when no interior points or per-row metadata would be lost.
  if (
    plot &&
    singleChunk &&
    count &&
    end - start === count &&
    !singleChunk.keys &&
    !singleChunk.colors &&
    singleChunk.keyOffset === undefined
  ) {
    const { xs, ys, values, dataIndices } = singleChunk;
    return singleSeries({
      ...singleChunk,
      count,
      identity: false,
      xs: xs.subarray(start, end),
      ys: ys.subarray(start, end),
      values: values.subarray(start, end),
      dataIndices: dataIndices.subarray(start, end),
    });
  }
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const values = new Float64Array(count);
  const dataIndices = new Int32Array(count);
  const seriesIndices = singleChunk ? undefined : new Uint32Array(count);
  const kinds = singleChunk ? undefined : new Uint8Array(count);
  const seriesIds: string[] = [];
  const seriesColors: string[] = [];
  const series = new Map<string, number>();
  let keys: (Key | undefined)[] | undefined;
  let colors: (string | undefined)[] | undefined;
  let pieTotals: Float64Array | undefined;
  const register = (id: string, color: string) => {
    let si = series.get(id);
    if (si === undefined) {
      si = seriesIds.length;
      series.set(id, si);
      seriesIds.push(id);
      seriesColors.push(color);
    }
    return si;
  };

  let allCircle = true;
  let offset = 0;
  for (const chunk of chunks) {
    if ('count' in chunk) {
      if (chunk.kindCode !== 1) allCircle = false;
      const si = register(chunk.seriesId, chunk.color);
      if (chunk.keys || chunk.keyOffset !== undefined) keys ??= new Array(count);
      if (chunk.colors) colors ??= new Array(count);
      if (!plot) {
        xs.set(chunk.xs, offset);
        ys.set(chunk.ys, offset);
        values.set(chunk.values, offset);
        dataIndices.set(chunk.dataIndices, offset);
        seriesIndices?.fill(si, offset, offset + chunk.count);
        kinds?.fill(chunk.kindCode, offset, offset + chunk.count);
        if (chunk.keys) for (let i = 0; i < chunk.count; i++) keys![offset + i] = chunk.keys[i];
        else if (chunk.keyOffset !== undefined)
          for (let i = 0; i < chunk.count; i++)
            keys![offset + i] = chunk.keyOffset + chunk.dataIndices[i]!;
        if (chunk.colors)
          for (let i = 0; i < chunk.count; i++) colors![offset + i] = chunk.colors[i];
        offset += chunk.count;
        continue;
      }
      for (let i = 0; i < chunk.count; i++) {
        if (!containsPoint(plot, chunk.xs[i]!, chunk.ys[i]!)) continue;
        xs[offset] = chunk.xs[i]!;
        ys[offset] = chunk.ys[i]!;
        values[offset] = chunk.values[i]!;
        dataIndices[offset] = chunk.dataIndices[i]!;
        if (seriesIndices) seriesIndices[offset] = si;
        if (kinds) kinds[offset] = chunk.kindCode;
        if (chunk.keys) keys![offset] = chunk.keys[i];
        else if (chunk.keyOffset !== undefined)
          keys![offset] = chunk.keyOffset + chunk.dataIndices[i]!;
        if (chunk.colors) colors![offset] = chunk.colors[i];
        offset++;
      }
    } else {
      for (const a of chunk) {
        if (plot && !containsPoint(plot, a.x, a.y)) continue;
        if (a.kind !== 'circle') allCircle = false;
        const si = register(a.seriesId, a.color);
        xs[offset] = a.x;
        ys[offset] = a.y;
        values[offset] = a.value ?? Number.NaN;
        dataIndices[offset] = a.dataIndex;
        seriesIndices![offset] = si;
        kinds![offset] = KIND_NAMES.indexOf(a.kind);
        if (a.color !== seriesColors[si]) (colors ??= new Array(count))[offset] = a.color;
        if (a.key !== a.dataIndex) (keys ??= new Array(count))[offset] = a.key;
        if (a.pieTotal !== undefined)
          (pieTotals ??= new Float64Array(count).fill(Number.NaN))[offset] = a.pieTotal;
        offset++;
      }
    }
  }
  return {
    count,
    allCircle,
    ...(singleChunk?.ordered && { ordered: true }),
    xs,
    ys,
    values,
    dataIndices,
    ...(seriesIndices && { seriesIndices }),
    ...(kinds ? { kinds } : singleChunk && { kindCode: singleChunk.kindCode }),
    seriesIds,
    seriesColors,
    ...(colors && { colors }),
    ...(keys && { keys }),
    ...(pieTotals && { pieTotals }),
  };
}
