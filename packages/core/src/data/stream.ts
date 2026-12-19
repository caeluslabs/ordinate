import type { Category, Key } from '../api/ordinate-api.js';
import { invalidOption, OrdinateError } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';
import { isPlainObject } from '../normalize/option-object.js';
import type { CanonicalOptions, NormalizedSeries } from '../normalize/types.js';
import { isFiniteNum, isValidDate } from '../normalize/validate.js';
import { toTimestamp } from './time.js';
import type { DataRow, InferredAxis, SeriesTable } from './types.js';

export interface StreamComponentDefinition {
  readonly createStreamStore: typeof createStreamStore;
}

export interface StreamStore {
  tables(): ReadonlyMap<string, SeriesTable>;
  append(
    seriesId: string,
    payload: unknown,
    options: CanonicalOptions,
    axes: ReadonlyMap<string, InferredAxis>,
  ): boolean;
  appendArgs(
    args: readonly unknown[],
    options: CanonicalOptions,
    axes: ReadonlyMap<string, InferredAxis>,
  ): boolean;
  sync(nextOptions: CanonicalOptions, patchObj?: Record<string, unknown>): StreamStore;
}

// xMode: 0=none, 1=num, 2=date, 3=cat
interface Ring {
  readonly id: string;
  readonly sig: string;
  readonly cap: number;
  head: number;
  len: number;
  seq: number;
  xMode: number;
  readonly yBuf: Float64Array;
  xBuf: Float64Array | null;
  cat: (Category | undefined)[] | null;
  readonly raw: unknown[];
  readonly extra: Record<string, unknown[]> | null;
  append(
    payload: unknown,
    series: NormalizedSeries,
    options: CanonicalOptions,
    axes: ReadonlyMap<string, InferredAxis>,
  ): boolean;
  snapshot(): SeriesTable;
}

const encOf = (s: NormalizedSeries) =>
  s.spec.encode as { x: string; y: string; color?: string; size?: string };

const horizOf = (s: NormalizedSeries) =>
  'orientation' in s.spec && s.spec.orientation === 'horizontal';

const ringSig = (s: NormalizedSeries, options: CanonicalOptions) => {
  const enc = encOf(s);
  const isH = horizOf(s);
  const cId = isH ? (s.axis?.y ?? 'y') : (s.axis?.x ?? 'x');
  const kF = s.source.kind === 'records' ? s.source.dataKey : undefined;
  return `${s.source.kind}\0${isH ? 'h' : 'v'}\0${options.axes[cId]?.type === 'time' ? 't' : ''}\0${isH ? enc.y : enc.x}\0${isH ? enc.x : enc.y}\0${enc.color ?? ''}\0${enc.size ?? ''}\0${kF ?? ''}`;
};

const unwrap = (src: Float64Array, dst: Float64Array, head: number, len: number, cap: number) => {
  const first = Math.min(len, cap - head);
  dst.set(src.subarray(head, head + first), 0);
  if (len > first) dst.set(src.subarray(0, len - first), first);
  return dst.subarray(0, len);
};

function createRing(
  series: NormalizedSeries,
  cap: number,
  options: CanonicalOptions,
  prev?: Ring,
): Ring {
  const src = series.source;
  const enc = encOf(series);
  const isH = horizOf(series);
  const catF = isH ? enc.y : enc.x;
  const valF = isH ? enc.x : enc.y;
  const catAxisId = isH ? (series.axis?.y ?? 'y') : (series.axis?.x ?? 'x');
  const catIsTime = options.axes[catAxisId]?.type === 'time';
  const { color: cF, size: sF } = enc;
  const kF = src.kind === 'records' ? src.dataKey : undefined;
  const extraFields = [cF, sF, kF].filter((f): f is string => f !== undefined);
  const sig = ringSig(series, options);

  const yBuf = new Float64Array(cap);
  const raw = new Array<unknown>(cap);
  const winY = [new Float64Array(cap), new Float64Array(cap)];
  let winX: Float64Array[] | null = null;
  const extra: Record<string, unknown[]> | null = extraFields.length
    ? Object.fromEntries(extraFields.map((f) => [f, new Array<unknown>(cap)]))
    : null;

  let head = 0;
  let len = 0;
  let seq = 0;
  let nullY = 0;
  let xMode = 0;
  let xBuf: Float64Array | null = null;
  let cat: (Category | undefined)[] | null = null;
  let wi = 0;
  let dirty = true;
  let cached: SeriesTable | null = null;

  const slot = (i: number) => (head + i) % cap;

  const push = (
    item: unknown,
    xn: number,
    xc: Category | undefined,
    yn: number,
    rec?: Record<string, unknown>,
  ) => {
    let w: number;
    if (len < cap) w = (head + len++) % cap;
    else {
      w = head;
      if (Number.isNaN(yBuf[w]!)) nullY--;
      head = (head + 1) % cap;
      seq++;
    }
    raw[w] = item;
    yBuf[w] = yn;
    if (Number.isNaN(yn)) nullY++;
    if (xMode === 1 || xMode === 2) (xBuf ??= new Float64Array(cap))[w] = xn;
    else if (xMode === 3) (cat ??= new Array<Category | undefined>(cap))[w] = xc;
    if (extra && rec) for (const f of extraFields) extra[f]![w] = rec[f];
    dirty = true;
  };

  const toCat = () => {
    if (xMode === 3) return;
    const dst = (cat ??= new Array<Category | undefined>(cap));
    for (let i = 0; i < len; i++) {
      const s = slot(i);
      dst[s] =
        xBuf && (xMode === 1 || xMode === 2)
          ? xMode === 2
            ? new Date(xBuf[s]!)
            : xBuf[s]!
          : String(seq + i);
    }
    xBuf = null;
    xMode = 3;
  };

  const pushVal = (item: unknown, xv: unknown, yv: unknown, rec?: Record<string, unknown>) => {
    const yn = yv == null ? Number.NaN : (yv as number);
    if (catIsTime) {
      const ms = toTimestamp(xv, true, `axes.${catAxisId}`);
      if (!xMode) xMode = xv instanceof Date || typeof xv === 'string' ? 2 : 1;
      push(item, ms, undefined, yn, rec);
      return;
    }
    if (!xMode) xMode = xv instanceof Date ? 2 : typeof xv === 'number' ? 1 : 3;
    if (xMode === 3 || typeof xv === 'string') {
      toCat();
      push(item, Number.NaN, xv as Category, yn, rec);
    } else {
      push(item, xv instanceof Date ? +xv : (xv as number), undefined, yn, rec);
    }
  };

  if (prev) {
    const start = Math.max(0, prev.len - cap);
    xMode = prev.xMode;
    for (let i = start; i < prev.len; i++) {
      const s = (prev.head + i) % prev.cap;
      let rec: Record<string, unknown> | undefined;
      if (extra && prev.extra) {
        rec = {};
        for (const f of extraFields) rec[f] = prev.extra[f]?.[s];
      }
      push(prev.raw[s], prev.xBuf ? prev.xBuf[s]! : Number.NaN, prev.cat?.[s], prev.yBuf[s]!, rec);
    }
    seq = prev.seq + start;
  } else if (src.kind === 'numeric') {
    if (src.labels) xMode = 3;
    const start = Math.max(0, src.values.length - cap);
    for (let i = start; i < src.values.length; i++) {
      const v = src.values[i];
      push(v, Number.NaN, src.labels?.[i], v === null ? Number.NaN : v!);
    }
    seq = start;
  } else if (src.kind === 'points') {
    const start = Math.max(0, src.points.length - cap);
    if (src.columns && src.points.length > 0) {
      xMode = 1;
      const cCol = isH ? src.columns[1] : src.columns[0];
      const vCol = isH ? src.columns[0] : src.columns[1];
      for (let i = start; i < src.points.length; i++) {
        push(src.points[i], cCol[i]!, undefined, vCol[i]!);
      }
    } else {
      for (let i = start; i < src.points.length; i++) {
        const pt = src.points[i]!;
        pushVal(pt, isH ? pt[1] : pt[0], isH ? pt[0] : pt[1]);
      }
    }
    seq = start;
  } else if (src.kind === 'records') {
    const start = Math.max(0, src.rows.length - cap);
    for (let i = start; i < src.rows.length; i++) {
      const row = src.rows[i]!;
      pushVal(row, row[catF], row[valF], row);
    }
    seq = start;
  }

  const ring: Ring = {
    id: series.id,
    sig,
    cap,
    get head() {
      return head;
    },
    get len() {
      return len;
    },
    get seq() {
      return seq;
    },
    get xMode() {
      return xMode;
    },
    yBuf,
    get xBuf() {
      return xBuf;
    },
    get cat() {
      return cat;
    },
    raw,
    extra,
    append(payload, s, options, axes) {
      const isPts = src.kind === 'points';
      if (isPts && !Array.isArray(payload)) {
        invalidOption('Expected [x, y] tuple or array of tuples', 'append');
      }
      const items: unknown[] = isPts
        ? (payload as unknown[]).length === 0
          ? []
          : Array.isArray((payload as unknown[])[0])
            ? (payload as unknown[])
            : [payload]
        : Array.isArray(payload)
          ? payload
          : [payload];
      if (!items.length) return false;

      const cId = isH ? (s.axis?.y ?? 'y') : (s.axis?.x ?? 'x');
      const vId = isH ? (s.axis?.x ?? 'x') : (s.axis?.y ?? 'y');
      const catType = axes.get(cId)?.type ?? options.axes[cId]?.type;
      const valType = axes.get(vId)?.type ?? options.axes[vId]?.type;
      const isScat = s.spec.type === 'scatter';
      const isPct = s.spec.type !== 'pie' && s.spec.stackMode === 'percent';
      const seen = kF ? new Set<Key>() : null;
      if (seen && kF) {
        const col = extra![kF]!;
        for (let i = Math.max(0, len + items.length - cap); i < len; i++) {
          seen.add(col[slot(i)] as Key);
        }
      }

      let nextMode = xMode;
      const batch: [
        unknown,
        number,
        Category | undefined,
        number,
        Record<string, unknown> | undefined,
      ][] = [];
      const at = (i: number, suffix = '') =>
        (items.length > 1 ? `append[${i}]` : 'append') + suffix;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        let xv: unknown;
        let yv: unknown;
        let xS = '';
        let yS = '';
        let rec: Record<string, unknown> | undefined;

        if (src.kind === 'numeric') {
          yv = it;
        } else if (isPts) {
          if (!Array.isArray(it) || it.length !== 2) invalidOption('Expected [x, y] tuple', at(i));
          xv = isH ? it[1] : it[0];
          yv = isH ? it[0] : it[1];
          xS = `[${isH ? 1 : 0}]`;
          yS = `[${isH ? 0 : 1}]`;
        } else {
          if (!isPlainObject(it)) invalidOption('Expected a record object', at(i));
          if (!(catF in it)) invalidOption(`Missing field '${catF}'`, at(i, `.${catF}`));
          if (!(valF in it)) invalidOption(`Missing field '${valF}'`, at(i, `.${valF}`));
          xv = it[catF];
          yv = it[valF];
          xS = `.${catF}`;
          yS = `.${valF}`;
          rec = it;
        }

        let xn = Number.NaN;
        let xc: Category | undefined;
        if (src.kind !== 'numeric') {
          if (catType === 'time') {
            xn = toTimestamp(xv, options.axes[cId]?.type === 'time', at(i, xS));
            if (!nextMode) nextMode = xv instanceof Date || typeof xv === 'string' ? 2 : 1;
            if (nextMode === 3) xc = xv instanceof Date ? xv : new Date(xn);
          } else if (catType === 'log') {
            if (!isFiniteNum(xv) || xv <= 0) invalidOption('Expected positive number', at(i, xS));
            if (!nextMode) nextMode = 1;
            xn = xv;
          } else if (isScat || catType === 'linear') {
            if (!isFiniteNum(xv)) invalidOption('Expected a finite number', at(i, xS));
            if (!nextMode) nextMode = 1;
            if (nextMode === 3) xc = xv;
            else xn = xv;
          } else if (
            typeof xv === 'string' ||
            isFiniteNum(xv) ||
            (xv instanceof Date && isValidDate(xv))
          ) {
            nextMode = 3;
            xc = xv;
          } else invalidOption('Expected string, finite number, or Date', at(i, xS));
        }

        let yn: number;
        if (yv === null) {
          if (isScat) invalidOption('Expected a finite number', at(i, yS));
          yn = Number.NaN;
        } else if (valType === 'time') {
          yn = toTimestamp(yv, options.axes[vId]?.type === 'time', at(i, yS));
        } else {
          if (!isFiniteNum(yv)) invalidOption('Expected a finite number', at(i, yS));
          if (valType === 'log' && yv <= 0) invalidOption('Expected positive number', at(i, yS));
          if (isPct && yv < 0) invalidOption('Expected non-negative value', at(i, yS));
          yn = yv;
        }

        if (rec && sF && (!isFiniteNum(rec[sF]) || rec[sF] < 0)) {
          invalidOption('Expected non-negative number', at(i, `.${sF}`));
        }
        if (rec && kF) {
          const k = rec[kF];
          if (typeof k !== 'string' && !isFiniteNum(k)) {
            invalidOption(`Invalid key '${kF}'`, at(i, `.${kF}`));
          }
          if (seen!.has(k)) {
            throw new OrdinateError('duplicate-id', `Duplicate dataKey '${String(k)}'`, {
              path: at(i, `.${kF}`),
            });
          }
          seen!.add(k);
        }
        batch.push([it, xn, xc, yn, rec]);
      }

      if (nextMode === 3 && xMode !== 3) toCat();
      else if (!xMode) xMode = nextMode;
      for (const b of batch) push(b[0], b[1], b[2], b[3], b[4]);
      return true;
    },
    snapshot() {
      if (!dirty && cached) return cached;
      dirty = false;
      wi ^= 1;
      const yV = unwrap(yBuf, winY[wi]!, head, len, cap);
      const xV = xBuf
        ? unwrap(
            xBuf,
            (winX ??= [new Float64Array(cap), new Float64Array(cap)])[wi]!,
            head,
            len,
            cap,
          )
        : undefined;
      const rawData = new Array<unknown>(len);
      const cats = cat ? new Array<Category | undefined>(len) : undefined;
      const exCopy: Record<string, unknown[]> | null = extra
        ? Object.fromEntries(extraFields.map((f) => [f, new Array<unknown>(len)]))
        : null;
      let sizeMax = sF ? 0 : undefined;
      for (let i = 0; i < len; i++) {
        const s = (head + i) % cap;
        rawData[i] = raw[s];
        if (cats && cat) cats[i] = cat[s];
        if (exCopy && extra) {
          for (const f of extraFields) {
            const v = extra[f]![s];
            exCopy[f]![i] = v;
            if (f === sF && typeof v === 'number' && v > sizeMax!) sizeMax = v;
          }
        }
      }
      const seq0 = seq;
      const mode = xMode;
      const hasNull = nullY > 0;
      const numericColumn: SeriesTable['numericColumn'] = (f) =>
        f === valF && !hasNull ? yV : f === catF && mode === 1 && xV ? xV : undefined;
      const timeColumn: SeriesTable['timeColumn'] = (f) =>
        f === catF && catIsTime && xV ? xV : undefined;
      const col: SeriesTable['col'] = (f) =>
        f === valF
          ? hasNull
            ? (i) => (Number.isNaN(yV[i]!) ? null : yV[i]!)
            : (i) => yV[i]!
          : f === catF
            ? mode === 1 && xV
              ? (i) => xV[i]!
              : mode === 2 && xV
                ? (i) => new Date(xV[i]!)
                : cats
                  ? (i) => cats[i] ?? String(seq0 + i)
                  : (i) => String(seq0 + i)
            : exCopy && f in exCopy
              ? (i) => exCopy[f]![i]
              : (i) => (rawData[i] as DataRow | undefined)?.[f];
      const keyCol = kF ? exCopy?.[kF] : undefined;
      let rows: readonly DataRow[] | undefined;
      let keys: readonly Key[] | undefined;
      return (cached = {
        seriesId: series.id,
        col,
        numericColumn,
        timeColumn,
        keyed: true,
        ...(!keyCol && { keyOffset: seq0 }),
        rawData,
        ...(sizeMax !== undefined && { sizeMax }),
        get rows() {
          if (!rows) {
            const gx = col(catF);
            const gy = col(valF);
            rows = Array.from({ length: len }, (_, i) =>
              isPlainObject(rawData[i])
                ? (rawData[i] as DataRow)
                : { [catF]: gx(i), [valF]: gy(i) },
            );
          }
          return rows;
        },
        get keys() {
          return (keys ??= keyCol
            ? (keyCol as Key[])
            : Array.from({ length: len }, (_, i) => seq0 + i));
        },
      });
    },
  };
  return ring;
}

function buildStore(rings: Map<string, Ring>): StreamStore {
  const append: StreamStore['append'] = (id, payload, options, axes) => {
    const r = rings.get(id);
    const s = options.series.find((x) => x.id === id);
    return r && s ? r.append(payload, s, options, axes) : false;
  };
  return {
    tables: () => new Map([...rings].map(([id, r]) => [id, r.snapshot()])),
    append,
    appendArgs(args, options, axes) {
      const [a, b] = args;
      if (args.length >= 2 || typeof a === 'string') {
        if (typeof a !== 'string') invalidOption('Expected a series id string', 'series');
        if (args.length < 2) invalidOption('Expected data to append', 'append');
        const ids = options.series.map((s) => s.id);
        if (!ids.includes(a)) {
          throw new OrdinateError('invalid-binding', unknownMessage('series', a, ids), {
            path: 'series',
          });
        }
        return append(a, b, options, axes);
      }
      if (options.series.length !== 1) {
        throw new OrdinateError(
          'invalid-binding',
          'Specify a series id when appending to a multi-series chart',
          { path: 'series' },
        );
      }
      return append(options.series[0]!.id, a, options, axes);
    },
    sync(nextOptions, patchObj) {
      const replaced = new Set<string>();
      if (patchObj?.['data'] !== undefined || patchObj?.['labels'] !== undefined) {
        for (const s of nextOptions.series) replaced.add(s.id);
      }
      if (Array.isArray(patchObj?.['series'])) {
        for (const sp of patchObj['series']) {
          if (sp && typeof sp === 'object' && 'data' in sp && sp.data !== undefined) {
            replaced.add((sp as { id: string }).id);
          }
        }
      }
      const cap = nextOptions.stream!.maxPoints;
      const next = new Map<string, Ring>();
      for (const s of nextOptions.series) {
        const p = rings.get(s.id);
        next.set(
          s.id,
          p && !replaced.has(s.id) && p.sig === ringSig(s, nextOptions)
            ? p.cap === cap
              ? p
              : createRing(s, cap, nextOptions, p)
            : createRing(s, cap, nextOptions),
        );
      }
      return buildStore(next);
    },
  };
}

/** Creates a bounded columnar ring-buffer store backing `stream: { maxPoints }` and `chart.append()`. */
export function createStreamStore(options: CanonicalOptions): StreamStore {
  return buildStore(
    new Map(options.series.map((s) => [s.id, createRing(s, options.stream!.maxPoints, options)])),
  );
}
