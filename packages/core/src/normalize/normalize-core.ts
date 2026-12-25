import type {
  AnimationPhase,
  AxisOptions,
  AxisType,
  BarStyle,
  Category,
  DataLabelPosition,
  DataLabelShow,
  Easing,
  Format,
  TextStyle,
} from '../api/ordinate-api.js';
import type { PendingSeries, SeriesNormalizer } from '../compile/series-compiler.js';
import { invalidOption } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';
import type { SeriesSpec } from '../model/from-series.js';
import { BUILTIN_SERIES_TYPES } from '../registry/reserved.js';
import { isPlainObject } from './option-object.js';
import type {
  AnyRow,
  CanonicalOptions,
  NormalizedAnimation,
  NormalizedAnnotation,
  NormalizedAria,
  NormalizedDataLabels,
  NormalizedDataSource,
  NormalizedInit,
  NormalizedInteraction,
  NormalizedLegend,
  NormalizedResponsive,
  NormalizedSeries,
  NormalizedStream,
  NormalizedTitle,
  NormalizedTooltip,
  NormalizedZoom,
} from './types.js';
import {
  checkArray,
  checkString,
  checkCategory,
  isFiniteNum,
  isValidDate,
  checkColor,
  checkLabelCount,
  checkEnum,
  checkGraphicStyle,
  checkNumber,
  checkObj,
  checkPalette,
  checkPositive,
  checkSchema,
  checkStyleOption,
  checkUnknownKeys,
  defined,
  fail,
  joinPath,
  normalizeThemeOptions,
  vBool,
  vEnum,
  vNum0,
  words,
  type ObjectSchema,
  type Validator,
} from './validate.js';

const SERIES_TYPES = BUILTIN_SERIES_TYPES as readonly SeriesSpec['type'][];
const POSITIONS = /* @__PURE__ */ words('left right top bottom');
const EASINGS: readonly Easing[] = /* @__PURE__ */ words(
  'linear quadIn quadOut quadInOut cubicIn cubicOut cubicInOut',
);

const SERIES_EXTRA_KEYS = /* @__PURE__ */ words(
  'axis encode color style orientation stack stackMode smooth step area decimation innerRadius outerRadius bins min max startAngle endAngle projection year layout bandwidth dimensions radius rows columns offset levels',
);
const SERIES_KEYS = /* @__PURE__ */ words(
  'id name type data dataKey states dataLabels drilldown draggable axis encode color style orientation stack stackMode smooth step area decimation innerRadius outerRadius bins min max startAngle endAngle projection year layout bandwidth dimensions radius rows columns offset levels',
);
const COMMON_KEYS = /* @__PURE__ */ words(
  'title subtitle locale axes legend tooltip theme palette animation responsive aria zoom stream axisPointer brush interaction annotations labels radar',
);

const vAnyStr: Validator<string> = (v, p) =>
  typeof v === 'string' ? v : invalidOption('Expected a string', p);

function checkField(field: string, keys: readonly string[], path: string): void {
  if (keys.length > 0 && !keys.includes(field)) {
    fail('unknown-field', unknownMessage('field', field, keys), path);
  }
}

function uniqueId(value: unknown, path: string, kind: string, seen: Set<string>) {
  const id = checkString(value, path);
  if (seen.has(id)) fail('duplicate-id', `Duplicate ${kind} id '${id}'`, path);
  seen.add(id);
  return id;
}

function checkRecordIds(rows: readonly AnyRow[], key: string, path: string): void {
  const seen = new Set<string | number>();
  rows.forEach((row, i) => {
    const v = row[key];
    if (typeof v !== 'string' && !isFiniteNum(v)) {
      invalidOption(`Key '${key}' at row ${i} must be a string or finite number`, path);
    }
    if (seen.has(v)) fail('duplicate-id', `Duplicate dataKey '${String(v)}'`, path);
    seen.add(v);
  });
}

function records(data: unknown, path: string): readonly AnyRow[] {
  if (!Array.isArray(data) || !data.every(isPlainObject)) {
    invalidOption('Expected an array of records', path);
  }
  return data;
}

function normalizeTitle(value: unknown, path: string): NormalizedTitle | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return { text: value, align: 'left' };
  if (!isPlainObject(value) || typeof value['text'] !== 'string') {
    invalidOption('Expected a string or { text, align? }', path);
  }
  checkUnknownKeys(value, ['text', 'align'], 'title option', path);
  const align =
    value['align'] === undefined
      ? 'left'
      : checkEnum(value['align'], words('left center right'), 'align', joinPath(path, 'align'));
  return { text: value['text'], align };
}

const vBound =
  (key: 'min' | 'max'): Validator<number | Date> =>
  (v, p, out) => {
    const isNum = isFiniteNum(v);
    const isDate = isValidDate(v);
    if (!isNum && !isDate) invalidOption('Expected a finite number or valid Date', p);
    const t = out['type'] as AxisType | undefined;
    if (t === 'category') invalidOption(`Category axis does not support '${key}'`, p);
    if ((t === 'linear' || t === 'log') && isDate) {
      invalidOption(`Axis '${t}' requires numeric ${key}`, p);
    }
    if (t === 'log' && isNum && v <= 0) invalidOption(`Log axis ${key} must be > 0`, p);
    return v as number | Date;
  };

function checkFormat(v: unknown, p: string, locale?: string): Format {
  if (typeof v === 'string') {
    fail('unsupported', 'String formatters require a registered formatter', p);
  }
  if (typeof v !== 'function' && !isPlainObject(v)) {
    invalidOption('Expected an Intl options object or callback', p);
  }
  if (isPlainObject(v)) {
    const fmt = v as AnyRow;
    const isDate = 'date' in fmt;
    if (isDate) {
      checkUnknownKeys(fmt, ['date'], 'date format option', p);
      if (!isPlainObject(fmt['date'])) {
        invalidOption('Expected an Intl.DateTimeFormatOptions object', `${p}.date`);
      }
    }
    try {
      if (isDate) new Intl.DateTimeFormat(locale, fmt['date'] as Intl.DateTimeFormatOptions);
      else new Intl.NumberFormat(locale, fmt as Intl.NumberFormatOptions);
    } catch (cause) {
      invalidOption(
        `Invalid Intl.${isDate ? 'DateTimeFormat' : 'NumberFormat'} options`,
        isDate ? `${p}.date` : p,
        cause,
      );
    }
  }
  return v as Format;
}

const TEXT_STYLE_SCHEMA: ObjectSchema = {
  color: checkColor,
  background: checkColor,
  fontSize: checkPositive,
  fontFamily: checkString,
  fontWeight: (v, p) => {
    if (typeof v === 'number') return checkPositive(v, p);
    if (typeof v === 'string' && v.trim().length > 0) return v;
    invalidOption('Expected a positive number or non-empty string', p);
  },
};

const DATA_LABEL_SCHEMA: ObjectSchema = {
  position: /* @__PURE__ */ vEnum(
    /* @__PURE__ */ words('auto top inside outside'),
    'data label position',
  ),
  show: /* @__PURE__ */ vEnum(/* @__PURE__ */ words('value percent both'), 'data label mode'),
  format: (v) => v,
  style: (v, p) => checkSchema(v, TEXT_STYLE_SCHEMA, 'text style option', p),
};

function normalizeDataLabels(
  v: unknown,
  path: string,
  locale?: string,
): NormalizedDataLabels | undefined {
  if (typeof v === 'boolean') return v ? { position: 'auto', show: 'value' } : undefined;
  if (!isPlainObject(v)) invalidOption('Expected a boolean or dataLabels options object', path);
  const out = checkSchema(v, DATA_LABEL_SCHEMA, 'dataLabels option', path) as {
    position?: DataLabelPosition;
    show?: DataLabelShow;
    format?: unknown;
    style?: TextStyle;
  };
  const format =
    out.format !== undefined
      ? checkFormat(out.format, joinPath(path, 'format'), locale)
      : undefined;
  return {
    position: out.position ?? 'auto',
    show: out.show ?? 'value',
    ...(format !== undefined && { format }),
    ...(out.style !== undefined && { style: out.style }),
  };
}

const AXIS_SCHEMA: ObjectSchema = {
  type: /* @__PURE__ */ vEnum(/* @__PURE__ */ words('category linear time log'), 'axis type'),
  position: /* @__PURE__ */ vEnum(POSITIONS, 'axis position'),
  title: vAnyStr,
  min: /* @__PURE__ */ vBound('min'),
  max: /* @__PURE__ */ vBound('max'),
  format: (v) => v,
  grid: (v, p) => checkStyleOption(v, 'grid', p),
};

function normalizeAxis(value: unknown, path: string, locale?: string): AxisOptions {
  const out = checkSchema(value, AXIS_SCHEMA, 'axis option', path) as AxisOptions;
  if (out.min !== undefined && out.max !== undefined) {
    if (out.min instanceof Date !== out.max instanceof Date) {
      invalidOption('Axis bounds must use the same type', path);
    }
    if (+out.min > +out.max) invalidOption('Axis min must be <= max', path);
  }
  if (out.format !== undefined) checkFormat(out.format, joinPath(path, 'format'), locale);
  return out;
}

const INIT_DIM = (v: unknown, p: string): number | 'auto' =>
  v === 'auto' ? 'auto' : checkPositive(v, p);

const INIT_SCHEMA: ObjectSchema = {
  renderer: /* @__PURE__ */ vEnum(['canvas', 'svg', 'webgl'], 'renderer'),
  width: INIT_DIM,
  height: INIT_DIM,
  devicePixelRatio: checkPositive,
};

/** Validates init options before the chart looks up the requested renderer. */
export function normalizeInit(init?: unknown): NormalizedInit {
  return {
    renderer: 'canvas',
    width: 'auto',
    height: 'auto',
    ...(init !== undefined && checkSchema(init, INIT_SCHEMA, 'init option', 'init')),
  } as NormalizedInit;
}

export function normalizeAppearance(input: AnyRow, normalizer?: SeriesNormalizer) {
  const raw = input['theme'];
  const theme =
    raw === undefined
      ? 'light'
      : typeof raw === 'string'
        ? checkString(raw, 'theme')
        : normalizeThemeOptions(raw);
  const palette =
    input['palette'] === undefined ? undefined : checkPalette(input['palette'], 'palette');
  return normalizer?.normalizeAppearance
    ? normalizer.normalizeAppearance(theme, palette)
    : { theme, palette };
}

export function normalizeOptionsCore(
  input: unknown,
  getNormalizer: (type: SeriesSpec['type']) => SeriesNormalizer,
): CanonicalOptions {
  if (!isPlainObject(input)) invalidOption('Options must be an object');
  if (input['grid'] !== undefined) {
    invalidOption("Use 'axes.x.grid' or 'axes.y.grid'", 'grid');
  }

  const hasType = input['type'] !== undefined;
  const hasSeries = input['series'] !== undefined;
  if (hasType && hasSeries) invalidOption("Cannot mix top-level 'type' and 'series'", 'series');
  if (!hasType && !hasSeries) invalidOption("Expected 'type' or 'series'");
  const mode: 'shorthand' | 'canonical' = hasType ? 'shorthand' : 'canonical';
  checkUnknownKeys(
    input,
    hasType ? [...COMMON_KEYS, ...SERIES_KEYS] : [...COMMON_KEYS, 'data', 'dataKey', 'series'],
    'option',
    '',
  );

  const labels =
    input['labels'] === undefined
      ? undefined
      : checkArray(input['labels'], 'labels').map((v, i) => checkCategory(v, `labels[${i}]`));

  const recordKeys = new Map<readonly AnyRow[], string[]>();
  const keysFor = (rows: readonly AnyRow[]): string[] => {
    let keys = recordKeys.get(rows);
    if (!keys) {
      const unique = new Set<string>();
      for (const row of rows) {
        if (!row) continue;
        for (const k in row) {
          if (Object.hasOwn(row, k)) unique.add(k);
        }
      }
      recordKeys.set(rows, (keys = [...unique].sort()));
    }
    return keys;
  };
  const recordKey = (value: unknown, path: string, rows?: readonly AnyRow[]) => {
    const key = checkString(value, path);
    if (rows) {
      checkField(key, keysFor(rows), path);
      checkRecordIds(rows, key, path);
    }
    return key;
  };

  const sharedData =
    !hasType && input['data'] !== undefined ? records(input['data'], 'data') : undefined;
  const sharedKey =
    !hasType && input['dataKey'] !== undefined
      ? recordKey(input['dataKey'], 'dataKey', sharedData)
      : undefined;

  const locale = input['locale'] === undefined ? undefined : checkString(input['locale'], 'locale');
  if (locale !== undefined) {
    try {
      Intl.getCanonicalLocales(locale);
    } catch (cause) {
      invalidOption(`Invalid locale '${locale}'`, 'locale', cause);
    }
  }

  const axes: Record<string, AxisOptions> = {};
  if (input['axes'] !== undefined) {
    if (!isPlainObject(input['axes'])) invalidOption('Expected an object', 'axes');
    for (const [id, raw] of Object.entries(input['axes'])) {
      if (raw !== undefined) axes[id] = normalizeAxis(raw, `axes.${id}`, locale);
    }
  }
  const availableAxes = [...new Set(['x', 'y', ...Object.keys(axes)])];
  const bindAxis = (v: unknown, ap: string) =>
    checkEnum(checkString(v, ap), availableAxes, 'axis', ap, 'invalid-binding');

  const title = normalizeTitle(input['title'], 'title');
  const subtitle = normalizeTitle(input['subtitle'], 'subtitle');

  const comp = <T>(name: string, schema: ObjectSchema, defaults: AnyRow, allowAuto = false): T => {
    const value = input[name];
    if (value === undefined) return defaults as T;
    if (typeof value === 'boolean' || (allowAuto && value === 'auto')) defaults['enabled'] = value;
    else
      Object.assign(
        defaults,
        checkSchema(
          value,
          schema,
          `${name} option`,
          name,
          `Expected boolean${allowAuto ? ', "auto",' : ''} or ${name} object`,
        ),
      );
    return defaults as T;
  };

  const legend = comp<NormalizedLegend>(
    'legend',
    {
      enabled: (v, p) =>
        typeof v === 'boolean' || v === 'auto' ? v : invalidOption('Expected boolean or "auto"', p),
      position: vEnum(POSITIONS, 'legend position'),
      interactive: vBool,
    },
    { enabled: 'auto', position: 'top', interactive: true },
    true,
  );
  const tooltip = comp<NormalizedTooltip>(
    'tooltip',
    {
      enabled: vBool,
      trigger: vEnum(words('auto item axis'), 'tooltip trigger'),
      formatter: (v, p) =>
        typeof v === 'function' ? v : invalidOption('Expected a formatter function', p),
    },
    { enabled: true, trigger: 'auto' },
  );
  const responsive = comp<NormalizedResponsive>(
    'responsive',
    { aspectRatio: checkPositive, minHeight: vNum0 },
    { enabled: true },
  );
  const aria = comp<NormalizedAria>(
    'aria',
    { description: vAnyStr, keyboard: vBool, dataTable: vBool },
    {
      enabled: true,
      keyboard: input['aria'] !== false,
      dataTable: false,
    },
  );

  let zoom: NormalizedZoom = { enabled: false, wheel: false, pan: false };
  if (input['zoom'] !== undefined && input['zoom'] !== false) {
    const vSlider: Validator<{ readonly height: number } | undefined> = (v, p) => {
      if (typeof v === 'boolean') return v ? { height: 28 } : undefined;
      if (!isPlainObject(v)) invalidOption('Expected a boolean or slider options object', p);
      const s = checkSchema(v, { height: checkPositive }, 'zoom slider option', p) as {
        height?: number;
      };
      return { height: s.height ?? 28 };
    };
    const obj = comp<NormalizedZoom>(
      'zoom',
      { axes: checkArray, wheel: vBool, pan: vBool, slider: vSlider },
      { wheel: true, pan: true },
    );
    obj.axes?.forEach((a, i) => bindAxis(a, `zoom.axes[${i}]`));
    const ids = obj.axes ?? ['x'];
    if (!ids.length || new Set(ids).size !== ids.length) {
      invalidOption('Provide one or more distinct axes', 'zoom.axes');
    }
    zoom = {
      enabled: true,
      wheel: obj.wheel,
      pan: obj.pan,
      axes: [...ids],
      ...(obj.slider !== undefined && { slider: obj.slider }),
    };
  }

  const stream =
    input['stream'] === undefined
      ? undefined
      : (checkSchema(
          input['stream'],
          {
            maxPoints: (v, p) =>
              Number.isInteger(v) && (v as number) >= 1
                ? v
                : invalidOption('Expected a positive integer', p),
          },
          'stream option',
          'stream',
        ) as unknown as NormalizedStream);

  const interaction: NormalizedInteraction = {
    hover: true,
    selection: 'none',
    ...(checkSchema(
      input['interaction'] ?? {},
      { hover: vBool, selection: vEnum(words('none single multiple'), 'selection') },
      'interaction option',
      'interaction',
    ) as Partial<NormalizedInteraction>),
  };

  const vEasing = vEnum(EASINGS, 'easing');
  const vPhase: Validator<AnimationPhase> = (v, p) =>
    checkSchema(
      v,
      { duration: vNum0, delay: vNum0, easing: vEasing },
      'animation phase option',
      p,
    ) as AnimationPhase;
  const animEnabled =
    input['animation'] !== undefined ? input['animation'] !== false : stream === undefined;
  const animation = comp<NormalizedAnimation>(
    'animation',
    {
      duration: vNum0,
      easing: vEasing,
      reducedMotion: vEnum(words('system always never'), 'reducedMotion'),
      stagger: vNum0,
      enter: vPhase,
      update: vPhase,
      exit: vPhase,
    },
    {
      enabled: animEnabled,
      duration: animEnabled ? 400 : 0,
      easing: 'cubicOut',
      reducedMotion: 'system',
    },
  );

  const annotations: NormalizedAnnotation[] = [];
  if (input['annotations'] !== undefined) {
    const seen = new Set<string>();
    const schema: ObjectSchema = {
      id: (v, p) => uniqueId(v, p, 'annotation', seen),
      type: vEnum(['line'], 'annotation type', 'unknown-type'),
      axis: bindAxis,
      value: (v, p) => checkNumber(v, p),
      label: checkString,
    };
    const required = words('id type axis value');
    checkArray(input['annotations'], 'annotations').forEach((raw, i) => {
      annotations.push(
        checkSchema(
          raw,
          schema,
          'annotation option',
          `annotations[${i}]`,
          undefined,
          required,
        ) as unknown as NormalizedAnnotation,
      );
    });
  }

  const rawSeries = hasType ? [input] : input['series'];
  if (!Array.isArray(rawSeries) || !rawSeries.length)
    invalidOption("'series' must be a non-empty array", 'series');
  if (hasType && input['data'] === undefined)
    invalidOption('Series requires a data source', 'data');

  // Share the normalizer and its per-chart state across every series of that type.
  const families = new Map<SeriesSpec['type'], { norm: SeriesNormalizer; state?: unknown }>();
  const usedIds = new Set<string>();
  const rawList = rawSeries.map((raw: unknown, i) => {
    const path = hasType ? '' : `series[${i}]`;
    if (!isPlainObject(raw)) invalidOption('Expected an object', path);
    const type = checkEnum(
      raw['type'],
      SERIES_TYPES,
      'series type',
      joinPath(path, 'type'),
      'unknown-type',
    );
    if (!families.has(type)) families.set(type, { norm: getNormalizer(type) });
    if (raw['id'] !== undefined) uniqueId(raw['id'], joinPath(path, 'id'), 'series', usedIds);
    return { raw, path, type };
  });
  if (input['radar'] !== undefined && !families.has('radar'))
    invalidOption('Requires radar series', 'radar');
  const inspect = <T extends string>(key: string, values: T[]) => {
    if (input[key] === undefined) return;
    for (const { norm } of families.values())
      if (!norm.cartesian) invalidOption('Requires Cartesian axes', key);
    return checkEnum(input[key], values, key, key);
  };
  const axisPointer = inspect('axisPointer', ['x', 'y', 'cross']);
  const brush = inspect('brush', ['x', 'y', 'xy']);
  const chartCtx = { input, labels, sharedData, legend, tooltip, types: [...families.keys()] };
  let exclusive: SeriesSpec['type'] | undefined;
  for (const [type, family] of families) {
    family.state = family.norm.initChart?.(chartCtx);
    if (family.norm.exclusiveMessage) exclusive ??= type;
  }

  let anonCounter = 0;
  const nextAnonId = (): string => {
    let id: string;
    do id = `__series_${anonCounter++}`;
    while (usedIds.has(id));
    return id;
  };
  const pending: PendingSeries[] = rawList.map(({ raw, path, type }, index) => {
    const p = (k: string) => joinPath(path, k);
    if (stream && !['line', 'scatter', 'bar'].includes(type)) {
      fail('unsupported', `Streaming is not supported for '${type}' series`, 'stream');
    }
    if (exclusive && exclusive !== type)
      invalidOption(families.get(exclusive)!.norm.exclusiveMessage!, p('type'));
    const { norm, state: chartState } = families.get(type)!;
    for (const bad of SERIES_EXTRA_KEYS) {
      if (!norm.extraKeys.includes(bad) && raw[bad] !== undefined) {
        invalidOption(`'${bad}' is not supported on '${type}' series`, p(bad));
      }
    }
    if (path) checkUnknownKeys(raw, SERIES_KEYS, 'series option', path);

    const explicitId = raw['id'] !== undefined;
    const id = explicitId ? (raw['id'] as string) : nextAnonId();
    const styleChecker = norm.checkStyle ?? checkGraphicStyle;
    const stateChecker = norm.checkStateStyle ?? styleChecker;
    const opt = <T>(key: string, fn: (v: unknown, fp: string) => T) =>
      raw[key] === undefined ? undefined : fn(raw[key], p(key));

    if (raw['dataLabels'] !== undefined && !['line', 'bar', 'pie', 'scatter'].includes(type))
      invalidOption('Data labels require bar, line, scatter or pie', p('dataLabels'));
    const dataLabels = opt('dataLabels', (v, fp) => normalizeDataLabels(v, fp, locale));
    if (raw['drilldown'] !== undefined && type !== 'treemap' && type !== 'sunburst')
      invalidOption('Drilldown requires treemap or sunburst', p('drilldown'));
    const drilldown = opt('drilldown', (v, fp) =>
      typeof v === 'boolean' ? v : invalidOption('Expected a boolean', fp),
    );
    if (raw['draggable'] !== undefined && type !== 'sankey')
      invalidOption('Draggable nodes require sankey', p('draggable'));
    const draggable = opt('draggable', (v, fp) =>
      typeof v === 'boolean' ? v : invalidOption('Expected a boolean', fp),
    );
    const explicitName = opt('name', checkString);
    const color = opt('color', checkColor);
    const style = opt('style', styleChecker) as BarStyle | undefined;

    const states = opt('states', (v, sp) =>
      checkSchema(
        v,
        { hover: stateChecker, selected: stateChecker, dimmed: stateChecker },
        'state name',
        sp,
      ),
    ) as NormalizedSeries['states'];

    const axis = norm.cartesian
      ? ({
          x: 'x',
          y: 'y',
          ...(raw['axis'] !== undefined &&
            checkSchema(raw['axis'], { x: bindAxis, y: bindAxis }, 'axis channel', p('axis'))),
        } as { x: string; y: string })
      : undefined;

    let stack: string | undefined;
    let stackMode: 'normal' | 'percent' | undefined;
    if (norm.stackable) {
      stack = opt('stack', checkString);
      stackMode = opt('stackMode', (v, fp) => checkEnum(v, ['normal', 'percent'], 'stackMode', fp));
      if (stackMode !== undefined && stack === undefined) {
        invalidOption("'stackMode' requires 'stack'", p('stackMode'));
      }
    }

    const parsed =
      norm.parseSeries?.({
        raw,
        path,
        index,
        id,
        explicitId,
        axes,
        axis,
        stack,
        chartState,
      }) ?? {};

    const dataPath = p('data');
    const encodePath = p('encode');
    const localData = raw['data'];
    let source: NormalizedDataSource;
    let encode: Record<string, string>;
    let specFields = parsed.specFields;

    // Share field, key and source validation across built-in and custom encodings.
    const readRecords = (allowed: readonly string[], inheritKey = true) => {
      const encoding = checkObj(raw['encode'], allowed, 'encoding channel', encodePath);
      const rows = localData === undefined ? sharedData : records(localData, dataPath);
      if (!rows) invalidOption('Series requires a data source', dataPath);
      const keys = keysFor(rows);
      let dataKey = inheritKey ? sharedKey : undefined;
      if (raw['dataKey'] !== undefined) {
        dataKey = recordKey(raw['dataKey'], p('dataKey'), rows);
      } else if (localData !== undefined && dataKey !== undefined) {
        if (keys.includes(dataKey)) checkRecordIds(rows, dataKey, 'dataKey');
        else dataKey = undefined;
      }
      const field = (channel: string) => {
        const fp = `${encodePath}.${channel}`;
        const fname = checkString(encoding[channel], fp);
        checkField(fname, keys, fp);
        return fname;
      };
      return {
        rows,
        encoding,
        dataKey,
        field,
        sourcePath: localData === undefined ? 'data' : dataPath,
      };
    };
    const readArray = () => {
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
      return checkArray(localData, dataPath);
    };
    if (norm.parseSource) {
      const custom = norm.parseSource({
        raw,
        path,
        sharedData,
        sharedKey,
        readRecords,
        readArray,
        recordKey,
        keysFor,
        parsed,
        axes,
        axis,
        labels,
      });
      source = custom.source;
      encode = custom.encode;
      if (custom.specFields) specFields = { ...specFields, ...custom.specFields };
    } else if (raw['encode'] !== undefined) {
      const { rows, encoding, dataKey, field, sourcePath } = readRecords(norm.encodeKeys!);
      source = defined({ kind: 'records', rows, dataKey }) as NormalizedDataSource;
      const [k1, k2] = norm.reqChannels ?? (['x', 'y'] as const);
      encode = { [k1]: field(k1), [k2]: field(k2) };
      for (const ch of ['color', 'size']) {
        if (encoding[ch] !== undefined) encode[ch] = field(ch);
      }
      norm.checkEncode?.(encode, encodePath);
      if (norm.validateRow) {
        rows.forEach((row, i) =>
          norm.validateRow!(row, encode, `${sourcePath}[${i}].`, chartState),
        );
      }
    } else {
      const dataArr = readArray();
      const first = dataArr[0];

      if (isPlainObject(first)) {
        if (!norm.parseItems) invalidOption("Record data requires 'encode'", encodePath);
        source = norm.parseItems(dataArr, dataPath);
        encode = { name: 'name', value: 'value' };
      } else if (
        norm.scatterPoints ||
        (norm.allowPoints &&
          (Array.isArray(first) ||
            (stream &&
              !dataArr.length &&
              !labels &&
              axes[axis?.x ?? 'x']?.type !== 'category' &&
              axes[axis?.x ?? 'x']?.type !== undefined)))
      ) {
        const count = dataArr.length;
        const xs = new Float64Array(norm.scatterPoints ? 0 : count);
        const ys = new Float64Array(norm.scatterPoints ? 0 : count);
        let mixed: (readonly [Category, number | null])[] | undefined = norm.scatterPoints
          ? []
          : undefined;
        for (let i = 0; i < count; i++) {
          const el = dataArr[i];
          if (!Array.isArray(el) || el.length !== 2) {
            invalidOption('Expected [x, y] tuple', `${dataPath}[${i}]`);
          }
          const x: unknown = el[0];
          const y: unknown = el[1];
          if (!mixed && isFiniteNum(x) && isFiniteNum(y)) {
            xs[i] = x;
            ys[i] = y;
            continue;
          }
          // A category or gap needs the general representation. Never reread getters.
          mixed ??= Array.from({ length: i }, (_, j) => [xs[j]!, ys[j]!] as const);
          mixed.push([
            (norm.scatterPoints ? checkNumber : checkCategory)(x, `${dataPath}[${i}][0]`),
            y === null && !norm.scatterPoints ? null : checkNumber(y, `${dataPath}[${i}][1]`),
          ]);
        }
        source = mixed
          ? { kind: 'points', points: mixed }
          : {
              kind: 'points',
              points: dataArr as readonly (readonly [number, number])[],
              columns: [xs, ys],
            };
        encode = { x: '__x', y: '__y' };
      } else {
        const values = Array.from(dataArr, (el, i) => {
          if (el === null && norm.allowNullNumeric !== false) return null;
          const v = checkNumber(el, `${dataPath}[${i}]`, norm.numericMin, parsed.numericMax);
          parsed.onNumeric?.(v);
          return v;
        });
        checkLabelCount(labels, values.length);
        source = defined({ kind: 'numeric', values, labels }) as NormalizedDataSource;
        encode = parsed.numericEncode ?? norm.numericEncode ?? { x: '__category', y: '__value' };
      }
    }

    const spec = defined({
      type,
      encode,
      ...specFields,
      stack,
      stackMode,
    }) as unknown as SeriesSpec;

    return {
      base: {
        id,
        explicitId,
        dataLabels,
        drilldown,
        draggable,
        name: explicitName ?? parsed.name,
        type,
        color,
        style,
        states,
        axis,
        area: parsed.area,
        decimation: parsed.decimation,
        source,
      } as PendingSeries['base'],
      spec,
      path,
      normalizer: norm,
    };
  });

  if (
    labels !== undefined &&
    !pending.some((s) => s.base.source.kind === 'numeric' || s.normalizer.traits?.acceptsLabels)
  ) {
    invalidOption("'labels' requires numeric data", 'labels');
  }
  if (annotations.length > 0) {
    const boundAxes = new Set(
      pending.flatMap((s) => (s.base.axis ? [s.base.axis.x, s.base.axis.y] : [])),
    );
    annotations.forEach((ann, i) => {
      if (!boundAxes.has(ann.axis)) {
        fail(
          'invalid-binding',
          `Annotation '${ann.id}' targets axis '${ann.axis}', which has no bound cartesian series`,
          `annotations[${i}].axis`,
        );
      }
      if (axes[ann.axis]?.type === 'log' && ann.value <= 0) {
        invalidOption('Log axis annotation value must be > 0', `annotations[${i}].value`);
      }
    });
  }

  const stacks = new Map<
    string,
    { x: string; y: string; orient: string | undefined; mode: 'normal' | 'percent' }
  >();

  for (const s of pending) {
    if (s.spec.type !== 'bar' && s.spec.type !== 'line') continue;
    const { stack, stackMode } = s.spec;
    if (stack === undefined) continue;
    const orient = s.spec.type === 'bar' ? s.spec.orientation : undefined;
    const base = s.base;
    const m = stackMode ?? 'normal';
    const prev = stacks.get(stack);
    if (prev) {
      if (prev.x !== base.axis?.x || prev.y !== base.axis?.y || prev.orient !== orient) {
        fail(
          'invalid-binding',
          `Stack '${stack}' members must share compatible axes`,
          joinPath(s.path, 'stack'),
        );
      }
      if (prev.mode !== m) {
        invalidOption(`Stack '${stack}' requires one stackMode`, joinPath(s.path, 'stackMode'));
      }
    } else {
      stacks.set(stack, { x: base.axis!.x, y: base.axis!.y, orient, mode: m });
    }

    if (m === 'percent') {
      const src = base.source;
      const vf = orient === 'horizontal' ? s.spec.encode.x : s.spec.encode.y;
      if (src.kind === 'records') {
        src.rows.forEach((r, i) => {
          const v = r[vf];
          if (v != null) checkNumber(v, joinPath(s.path, `data[${i}].${vf}`), 0);
        });
      } else if (src.kind === 'numeric' || src.kind === 'points') {
        const len = src.kind === 'numeric' ? src.values.length : src.points.length;
        for (let i = 0; i < len; i++) {
          const n =
            src.kind === 'numeric' ? src.values[i]! : (src.columns?.[1][i] ?? src.points[i]![1]);
          if (n !== null && n < 0) {
            invalidOption(
              `Percentage stack '${stack}' requires non-negative values`,
              joinPath(s.path, `data[${i}]`),
            );
          }
        }
      }
    }
  }

  const series = pending.map((s): NormalizedSeries => {
    const patch = s.normalizer.finalizeSeries?.(s, families.get(s.base.type)!.state);
    const spec = patch?.spec ?? s.spec;
    return defined({
      ...s.base,
      ...patch,
      spec,
      composition: s.normalizer.compose(spec),
      extraDomainFields: s.normalizer.extraDomainFields,
      traits: s.normalizer.traits,
    }) as NormalizedSeries;
  }) as unknown as readonly [NormalizedSeries, ...NormalizedSeries[]];

  return defined({
    mode,
    axisPointer,
    brush,
    title,
    subtitle,
    locale,
    axes,
    legend,
    tooltip,
    ...normalizeAppearance(input, pending[0]!.normalizer),
    animation,
    responsive,
    aria,
    zoom,
    stream,
    interaction,
    annotations,
    series,
  }) as CanonicalOptions;
}
