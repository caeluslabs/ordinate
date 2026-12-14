import type {
  AnimationPhase,
  AxisOptions,
  AxisType,
  BarStyle,
  Category,
  Color,
  Easing,
  Format,
  GraphicStyle,
  ScatterStyle,
  ThemeOptions,
  TooltipContext,
} from '../api/ordinate-api.js';
import { invalidOption, OrdinateError, type ErrorCode } from '../diagnostics/errors.js';
import { unknownMessage } from '../diagnostics/suggest.js';
import { resolveCurve } from '../model/curve.js';
import { compose, type SeriesSpec } from '../model/from-series.js';
import { isPlainObject } from './option-object.js';
import type {
  AnyRow,
  CanonicalOptions,
  NormalizedAnimation,
  NormalizedAnnotation,
  NormalizedAria,
  NormalizedDataSource,
  NormalizedInit,
  NormalizedInteraction,
  NormalizedLegend,
  NormalizedResponsive,
  NormalizedSeries,
  NormalizedTitle,
  NormalizedTooltip,
  NormalizedZoom,
  ParsedColorToken,
} from './types.js';

type Words<S extends string> = S extends `${infer Head} ${infer Tail}` ? Head | Words<Tail> : S;
const words = <const S extends string>(value: S): readonly Words<S>[] =>
  value.split(' ') as unknown as readonly Words<S>[];

const SERIES_TYPES = words('bar line pie scatter radar heatmap');
const POSITIONS = words('left right top bottom');
const EASINGS: readonly Easing[] = words(
  'linear quadIn quadOut quadInOut cubicIn cubicOut cubicInOut',
);

const FORBIDDEN_KEYS: Record<SeriesSpec['type'], readonly string[]> = {
  bar: words('smooth step area decimation innerRadius outerRadius'),
  line: words('orientation innerRadius outerRadius'),
  heatmap: words(
    'axis encode color style orientation stack stackMode smooth step area decimation innerRadius outerRadius',
  ),
  radar: words(
    'axis encode orientation stack stackMode smooth step decimation innerRadius outerRadius',
  ),
  scatter: words('orientation stack stackMode smooth step area decimation innerRadius outerRadius'),
  pie: words('axis orientation stack stackMode smooth step area decimation'),
};

const SERIES_KEYS = words(
  'id name type color style states data dataKey encode axis orientation stack stackMode smooth step area decimation innerRadius outerRadius',
);
const COMMON_KEYS = words(
  'title subtitle locale axes legend tooltip theme palette animation responsive aria zoom interaction annotations labels radar',
);
const CANONICAL_TOP_KEYS = [...COMMON_KEYS, 'data', 'dataKey', 'series'];
const SHORTHAND_TOP_KEYS = [...COMMON_KEYS, ...SERIES_KEYS];
const AXIS_KEYS = words('type position title min max format grid');
const STATE_KEYS = words('hover selected dimmed');
const AXIS_BIND_KEYS = words('x y');
const CART_ENCODE_KEYS = words('x y color');
const SCATTER_ENCODE_KEYS = [...CART_ENCODE_KEYS, 'size'];
const PIE_ENCODE_KEYS = words('name value color');
const GRAPHIC_STYLE_KEYS = words('fill stroke strokeWidth opacity lineDash');
const SCATTER_STYLE_KEYS = [...GRAPHIC_STYLE_KEYS, 'radius', 'shape'];
const BAR_PIE_STYLE_KEYS = words('fill stroke strokeWidth opacity lineDash borderRadius');
const LINE_STYLE_KEYS = words('stroke strokeWidth opacity lineDash');

const TOKEN_RE = /^\$([A-Za-z][A-Za-z0-9_-]*)(?:\/(\d+(?:\.\d+)?))?$/;
const PERCENT_RE = /^(\d+(?:\.\d+)?)%$/;

const joinPath = (base: string, key: string): string => (base ? `${base}.${key}` : key);

// Only used on newly constructed objects, never on caller-owned options.
function defined<T extends object>(value: T): T {
  for (const key of Object.keys(value) as (keyof T)[]) {
    if (value[key] === undefined) delete value[key];
  }
  return value;
}

function fail(code: ErrorCode, message: string, path?: string): never {
  throw new OrdinateError(code, message, path ? { path } : {});
}

function checkEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  what: string,
  path: string,
  code: ErrorCode = 'invalid-option',
): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    fail(code, unknownMessage(what, String(value), allowed), path);
  }
  return value as T;
}

function checkString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    invalidOption('Expected a non-empty string', path);
  }
  return value;
}

export function checkNumber(value: unknown, path: string, min?: number, max?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    invalidOption('Expected a finite number', path);
  }
  if (min !== undefined && value < min) {
    invalidOption(`Value must be >= ${min}, got ${value}`, path);
  }
  if (max !== undefined && value > max) {
    invalidOption(`Value must be <= ${max}, got ${value}`, path);
  }
  return value;
}

export function checkPositive(value: unknown, path: string): number {
  const n = checkNumber(value, path);
  if (n <= 0) invalidOption(`Value must be > 0, got ${n}`, path);
  return n;
}

export function checkBool(value: unknown, fallback: boolean, path: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') invalidOption('Expected a boolean', path);
  return value;
}

function checkCategory(value: unknown, path: string): Category {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  invalidOption('Expected a string, finite number, or valid Date', path);
}

/**
 * Parses `$token` or `$token/0..100` theme color references.
 * Returns `null` for literal CSS colors; throws `OrdinateError` on malformed `$` tokens.
 */
export function parseColorToken(color: unknown, path?: string): ParsedColorToken | null {
  if (typeof color !== 'string' || color.length === 0) {
    invalidOption('Expected a non-empty color string', path);
  }
  if (!color.startsWith('$')) return null;
  const match = TOKEN_RE.exec(color);
  if (!match?.[1]) invalidOption(`Invalid theme token '${color}'`, path);
  if (match[2] === undefined) return { name: match[1] };
  const opacity = checkNumber(Number(match[2]), path ?? '', 0, 100);
  return { name: match[1], opacity };
}

function checkColor(value: unknown, path: string): Color {
  parseColorToken(value, path);
  return value as Color;
}

function checkPalette(value: unknown, path: string): readonly Color[] {
  if (!Array.isArray(value) || value.length === 0) {
    invalidOption('Expected a non-empty array of colors', path);
  }
  // Visit sparse slots too. Every index in the palette must resolve to a color.
  return Array.from(value, (c, i) => checkColor(c, `${path}[${i}]`));
}

/** Shared validation for inline and registered theme options. */
export function normalizeThemeOptions(rawTheme: unknown): ThemeOptions {
  const theme = checkObj(
    rawTheme,
    words('tokens palette background'),
    'theme option',
    'theme',
    'Expected a theme name or object',
  );
  if (theme['background'] !== undefined) checkColor(theme['background'], 'theme.background');
  if (theme['palette'] !== undefined) checkPalette(theme['palette'], 'theme.palette');
  if (theme['tokens'] !== undefined) {
    if (!isPlainObject(theme['tokens'])) invalidOption('Expected an object', 'theme.tokens');
    for (const [k, v] of Object.entries(theme['tokens'])) {
      if (v !== undefined) checkColor(v, `theme.tokens.${k}`);
    }
  }
  return theme as ThemeOptions;
}

/** Shared by full normalization and appearance-only chart patches. */
export function normalizeAppearance(input: AnyRow, heatmap = false) {
  const raw = input['theme'];
  const theme =
    raw === undefined
      ? 'light'
      : typeof raw === 'string'
        ? checkString(raw, 'theme')
        : normalizeThemeOptions(raw);
  const palette =
    input['palette'] === undefined ? undefined : checkPalette(input['palette'], 'palette');
  if (heatmap) {
    if (palette && palette.length < 2)
      invalidOption('Heatmap needs at least two colors', 'palette');
    return {
      theme,
      palette: palette ?? ['#dbeafe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1e40af'],
    };
  }
  return { theme, palette };
}

function checkAxisRef(value: unknown, availableAxes: readonly string[], path: string): string {
  return checkEnum(checkString(value, path), availableAxes, 'axis', path, 'invalid-binding');
}

function checkField(field: string, keys: readonly string[], path: string): void {
  if (keys.length > 0 && !keys.includes(field)) {
    fail('unknown-field', unknownMessage('field', field, keys), path);
  }
}

function checkRecordIds(rows: readonly AnyRow[], key: string, path: string): void {
  const seen = new Set<string | number>();
  rows.forEach((row, i) => {
    const v = row[key];
    if (typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v))) {
      invalidOption(`Key '${key}' at row ${i} must be a string or finite number`, path);
    }
    if (seen.has(v)) fail('duplicate-id', `Duplicate dataKey '${String(v)}'`, path);
    seen.add(v);
  });
}

function checkUnknownKeys(
  obj: AnyRow,
  allowed: readonly string[],
  what: string,
  path: string,
): void {
  for (const key of Object.keys(obj)) {
    if (obj[key] !== undefined && !allowed.includes(key)) {
      invalidOption(unknownMessage(what, key, allowed), joinPath(path, key));
    }
  }
}

function checkObj(
  value: unknown,
  allowed: readonly string[],
  what: string,
  path: string,
  msg = 'Expected an object',
): AnyRow {
  if (!isPlainObject(value)) invalidOption(msg, path);
  checkUnknownKeys(value, allowed, what, path);
  return value;
}

function checkStyle(
  value: unknown,
  path: string,
  kind: SeriesSpec['type'] | 'graphic' = 'graphic',
): BarStyle & ScatterStyle {
  if (!isPlainObject(value)) invalidOption('Expected an object', path);
  if (kind === 'radar') kind = 'line';
  if (kind === 'line' && value['fill'] !== undefined) {
    invalidOption("Use 'area.style.fill' for lines", joinPath(path, 'fill'));
  }
  const allowed =
    kind === 'line'
      ? LINE_STYLE_KEYS
      : kind === 'graphic'
        ? GRAPHIC_STYLE_KEYS
        : kind === 'scatter'
          ? SCATTER_STYLE_KEYS
          : BAR_PIE_STYLE_KEYS;
  checkUnknownKeys(value, allowed, 'style property', path);
  if (value['radius'] !== undefined) checkPositive(value['radius'], joinPath(path, 'radius'));
  if (value['shape'] !== undefined)
    checkEnum(value['shape'], words('circle square diamond'), 'shape', joinPath(path, 'shape'));
  for (const key of ['fill', 'stroke']) {
    if (value[key] !== undefined) checkColor(value[key], joinPath(path, key));
  }
  for (const key of ['strokeWidth', 'opacity', 'borderRadius']) {
    if (value[key] !== undefined) {
      checkNumber(value[key], joinPath(path, key), 0, key === 'opacity' ? 1 : undefined);
    }
  }
  if (value['lineDash'] !== undefined) {
    if (!Array.isArray(value['lineDash'])) {
      invalidOption('Expected an array of numbers', joinPath(path, 'lineDash'));
    }
    value['lineDash'].forEach((n, i) => checkNumber(n, `${joinPath(path, 'lineDash')}[${i}]`, 0));
  }
  return value;
}

function checkStyleOption(
  value: unknown,
  what: string,
  path: string,
): boolean | { readonly style?: GraphicStyle } {
  if (typeof value === 'boolean') return value;
  const option = checkObj(
    value,
    words('style'),
    `${what} option`,
    path,
    'Expected boolean or { style? }',
  );
  return option['style'] === undefined
    ? {}
    : { style: checkStyle(option['style'], joinPath(path, 'style'), 'graphic') };
}

function componentObject(value: unknown, keys: readonly string[], name: string): AnyRow {
  if (
    value === undefined ||
    typeof value === 'boolean' ||
    (name === 'legend' && value === 'auto')
  ) {
    return { enabled: value };
  }
  return checkObj(
    value,
    keys,
    `${name} option`,
    name,
    name === 'legend'
      ? 'Expected boolean, "auto", or legend object'
      : `Expected boolean or ${name} object`,
  );
}

function normalizeTitle(value: unknown, path: string): NormalizedTitle | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return { text: value, align: 'left' };
  if (!isPlainObject(value) || typeof value['text'] !== 'string') {
    invalidOption('Expected a string or { text, align? }', path);
  }
  checkUnknownKeys(value, words('text align'), 'title option', path);
  const align =
    value['align'] === undefined
      ? 'left'
      : checkEnum(value['align'], words('left center right'), 'align', joinPath(path, 'align'));
  return { text: value['text'], align };
}

function normalizeAxis(value: unknown, path: string, locale?: string): AxisOptions {
  const axis = checkObj(value, AXIS_KEYS, 'axis option', path);
  const out: AxisOptions = {};
  if (axis['type'] !== undefined) {
    out.type = checkEnum(
      axis['type'],
      words('category linear time log'),
      'axis type',
      joinPath(path, 'type'),
    ) as AxisType;
  }
  if (axis['position'] !== undefined) {
    out.position = checkEnum(
      axis['position'],
      POSITIONS,
      'axis position',
      joinPath(path, 'position'),
    );
  }
  if (axis['title'] !== undefined) {
    if (typeof axis['title'] !== 'string') {
      invalidOption('Expected a string', joinPath(path, 'title'));
    }
    out.title = axis['title'];
  }
  for (const key of words('min max')) {
    const bound = axis[key];
    if (bound === undefined) continue;
    const isNum = typeof bound === 'number' && Number.isFinite(bound);
    const isDate = bound instanceof Date && Number.isFinite(bound.getTime());
    if (!isNum && !isDate) {
      invalidOption('Expected a finite number or valid Date', joinPath(path, key));
    }
    if (out.type === 'category') {
      invalidOption(`Category axis does not support '${key}'`, joinPath(path, key));
    }
    if ((out.type === 'linear' || out.type === 'log') && isDate) {
      invalidOption(`Axis '${out.type}' requires numeric ${key}`, joinPath(path, key));
    }
    if (out.type === 'log' && isNum && bound <= 0) {
      invalidOption(`Log axis ${key} must be > 0`, joinPath(path, key));
    }
    out[key] = bound;
  }
  if (out.min !== undefined && out.max !== undefined) {
    if (out.min instanceof Date !== out.max instanceof Date) {
      invalidOption('Axis bounds must use the same type', path);
    }
    if (+out.min > +out.max) {
      invalidOption('Axis min must be <= max', path);
    }
  }
  if (axis['format'] !== undefined) {
    const fmt = axis['format'];
    if (typeof fmt === 'string') {
      fail(
        'unsupported',
        'String formatters require a registered formatter',
        joinPath(path, 'format'),
      );
    }
    if (typeof fmt !== 'function' && !isPlainObject(fmt)) {
      invalidOption('Expected an Intl options object or callback', joinPath(path, 'format'));
    }
    if (isPlainObject(fmt)) {
      const fmtPath = joinPath(path, 'format');
      if ('date' in fmt) {
        checkUnknownKeys(fmt, words('date'), 'date format option', fmtPath);
        if (!isPlainObject(fmt['date'])) {
          invalidOption('Expected an Intl.DateTimeFormatOptions object', `${fmtPath}.date`);
        }
        try {
          new Intl.DateTimeFormat(locale, fmt['date'] as Intl.DateTimeFormatOptions);
        } catch (cause) {
          invalidOption('Invalid Intl.DateTimeFormat options', `${fmtPath}.date`, cause);
        }
      } else {
        try {
          new Intl.NumberFormat(locale, fmt as Intl.NumberFormatOptions);
        } catch (cause) {
          invalidOption('Invalid Intl.NumberFormat options', fmtPath, cause);
        }
      }
    }
    out.format = fmt as Format;
  }
  if (axis['grid'] !== undefined) {
    out.grid = checkStyleOption(axis['grid'], 'grid', joinPath(path, 'grid'));
  }
  return out;
}

function normalizePhase(value: unknown, path: string): AnimationPhase {
  const input = checkObj(value, words('duration delay easing'), 'animation phase option', path);
  const phase: AnimationPhase = {};
  for (const key of words('duration delay')) {
    if (input[key] !== undefined) phase[key] = checkNumber(input[key], joinPath(path, key), 0);
  }
  if (input['easing'] !== undefined) {
    phase.easing = checkEnum(input['easing'], EASINGS, 'easing', joinPath(path, 'easing'));
  }
  return phase;
}

function normalizeAnimation(value: unknown): NormalizedAnimation {
  const enabled = value !== false;
  const animation = componentObject(
    value,
    words('duration easing reducedMotion enter update exit stagger'),
    'animation',
  );
  const { duration = enabled ? 400 : 0, easing = 'cubicOut', reducedMotion = 'system' } = animation;
  const out: Record<string, unknown> = {
    enabled,
    duration: checkNumber(duration, 'animation.duration', 0),
    easing: checkEnum(easing, EASINGS, 'easing', 'animation.easing'),
    reducedMotion: checkEnum(
      reducedMotion,
      words('system always never'),
      'reducedMotion',
      'animation.reducedMotion',
    ),
  };
  if (animation['stagger'] !== undefined) {
    out['stagger'] = checkNumber(animation['stagger'], 'animation.stagger', 0);
  }
  for (const key of words('enter update exit')) {
    if (animation[key] !== undefined) out[key] = normalizePhase(animation[key], `animation.${key}`);
  }
  return out as unknown as NormalizedAnimation;
}

function parseRadius(
  value: unknown,
  path: string,
): { value: number | `${number}%`; unit: 'px' | '%'; num: number } {
  if (typeof value === 'number') {
    return { value: checkNumber(value, path, 0), unit: 'px', num: value };
  }
  if (typeof value === 'string') {
    const match = PERCENT_RE.exec(value);
    if (match?.[1] !== undefined) {
      const pct = Number(match[1]);
      if (pct >= 0 && pct <= 100) return { value: value as `${number}%`, unit: '%', num: pct };
    }
  }
  invalidOption('Expected a non-negative number or percentage (0%-100%)', path);
}

/** Validates `InitOptions`. Rejects live `'svg'` renderer explicitly rather than falling back. */
export function normalizeInit(init?: unknown): NormalizedInit {
  if (init === undefined) return { renderer: 'canvas', width: 'auto', height: 'auto' };
  const options = checkObj(
    init,
    words('renderer width height devicePixelRatio'),
    'init option',
    'init',
  );
  if (options['renderer'] === 'svg') {
    fail('unsupported', "Use 'canvas' with export('svg')", 'init.renderer');
  }
  if (options['renderer'] !== undefined)
    checkEnum(options['renderer'], words('canvas svg'), 'renderer', 'init.renderer');
  const dim = (key: 'width' | 'height'): number | 'auto' =>
    options[key] === undefined || options[key] === 'auto'
      ? 'auto'
      : checkPositive(options[key], `init.${key}`);
  const dpr =
    options['devicePixelRatio'] === undefined
      ? undefined
      : checkPositive(options['devicePixelRatio'], 'init.devicePixelRatio');
  return defined({
    renderer: 'canvas',
    width: dim('width'),
    height: dim('height'),
    devicePixelRatio: dpr,
  }) as NormalizedInit;
}

/** Validates and normalizes shorthand or canonical chart options into one `CanonicalOptions` model. */
export function normalizeOptions(input: unknown): CanonicalOptions {
  if (!isPlainObject(input)) invalidOption('Options must be an object');
  if (input['grid'] !== undefined) {
    invalidOption("Use 'axes.x.grid' or 'axes.y.grid'", 'grid');
  }

  const hasType = input['type'] !== undefined;
  const hasSeries = input['series'] !== undefined;
  if (hasType && hasSeries) invalidOption("Cannot mix top-level 'type' and 'series'", 'series');
  if (!hasType && !hasSeries) {
    invalidOption("Expected 'type' or 'series'");
  }
  const mode: 'shorthand' | 'canonical' = hasType ? 'shorthand' : 'canonical';
  checkUnknownKeys(
    input,
    mode === 'shorthand' ? SHORTHAND_TOP_KEYS : CANONICAL_TOP_KEYS,
    'option',
    '',
  );

  const labels =
    input['labels'] === undefined
      ? undefined
      : Array.isArray(input['labels'])
        ? input['labels'].map((v, i) => checkCategory(v, `labels[${i}]`))
        : invalidOption('Expected an array', 'labels');

  // Cache only within this normalization pass; later calls must rediscover mutated records.
  const recordKeys = new Map<readonly AnyRow[], string[]>();
  const keysFor = (rows: readonly AnyRow[]): string[] => {
    let keys = recordKeys.get(rows);
    if (!keys) {
      const unique = new Set<string>();
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row) continue;
        for (const k in row) {
          if (Object.hasOwn(row, k)) unique.add(k);
        }
      }
      keys = [...unique].sort();
      recordKeys.set(rows, keys);
    }
    return keys;
  };

  function records(data: unknown, path: string): readonly AnyRow[] {
    if (!Array.isArray(data) || !data.every(isPlainObject))
      invalidOption('Expected an array of records', path);
    return data;
  }
  function recordKey(value: unknown, path: string, rows?: readonly AnyRow[]) {
    const key = checkString(value, path);
    if (rows) {
      checkField(key, keysFor(rows), path);
      checkRecordIds(rows, key, path);
    }
    return key;
  }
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
  const availableAxes = [...new Set([...AXIS_BIND_KEYS, ...Object.keys(axes)])];

  const title = normalizeTitle(input['title'], 'title');
  const subtitle = normalizeTitle(input['subtitle'], 'subtitle');

  const legendObj = componentObject(
    input['legend'],
    words('enabled position interactive'),
    'legend',
  );
  const { enabled = 'auto', position = 'top' } = legendObj;
  const legend: NormalizedLegend = {
    enabled:
      typeof enabled === 'boolean' || enabled === 'auto'
        ? enabled
        : invalidOption('Expected boolean or "auto"', 'legend.enabled'),
    position: checkEnum(position, POSITIONS, 'legend position', 'legend.position'),
    interactive: checkBool(legendObj['interactive'], true, 'legend.interactive'),
  };

  const tipObj = componentObject(input['tooltip'], words('enabled trigger formatter'), 'tooltip');
  const { trigger = 'auto' } = tipObj;
  const tooltip: NormalizedTooltip = {
    enabled: checkBool(tipObj['enabled'], true, 'tooltip.enabled'),
    trigger: checkEnum(trigger, words('auto item axis'), 'tooltip trigger', 'tooltip.trigger'),
    ...(tipObj['formatter'] !== undefined && {
      formatter:
        typeof tipObj['formatter'] === 'function'
          ? (tipObj['formatter'] as (items: readonly TooltipContext<AnyRow>[]) => string)
          : invalidOption('Expected a formatter function', 'tooltip.formatter'),
    }),
  };

  const resp = componentObject(input['responsive'], words('aspectRatio minHeight'), 'responsive');
  const responsive: NormalizedResponsive = {
    enabled: input['responsive'] !== false,
    ...(resp['aspectRatio'] !== undefined && {
      aspectRatio: checkPositive(resp['aspectRatio'], 'responsive.aspectRatio'),
    }),
    ...(resp['minHeight'] !== undefined && {
      minHeight: checkNumber(resp['minHeight'], 'responsive.minHeight', 0),
    }),
  };

  const ariaObj = componentObject(input['aria'], words('description keyboard dataTable'), 'aria');
  const aria: NormalizedAria = {
    enabled: input['aria'] !== false,
    ...(ariaObj['description'] !== undefined && {
      description:
        typeof ariaObj['description'] === 'string'
          ? ariaObj['description']
          : invalidOption('Expected a string', 'aria.description'),
    }),
    keyboard: checkBool(ariaObj['keyboard'], input['aria'] !== false, 'aria.keyboard'),
    dataTable: checkBool(ariaObj['dataTable'], false, 'aria.dataTable'),
  };

  let zoom: NormalizedZoom = { enabled: false, wheel: false, pan: false };
  if (input['zoom'] !== undefined && input['zoom'] !== false) {
    const obj = componentObject(input['zoom'], words('axes wheel pan'), 'zoom');
    const axes = obj['axes'];
    if (axes !== undefined) {
      if (!Array.isArray(axes)) invalidOption('Expected an array', 'zoom.axes');
      axes.forEach((a, i) => checkAxisRef(a, availableAxes, `zoom.axes[${i}]`));
    }
    const ids = axes ?? ['x'];
    if (!ids.length || new Set(ids).size !== ids.length)
      invalidOption('Provide one or more distinct axes', 'zoom.axes');
    zoom = {
      enabled: true,
      axes: [...ids],
      wheel: checkBool(obj['wheel'], true, 'zoom.wheel'),
      pan: checkBool(obj['pan'], true, 'zoom.pan'),
    };
  }

  const rawInt = input['interaction'];
  const int = checkObj(
    rawInt === undefined ? {} : rawInt,
    words('hover selection'),
    'interaction option',
    'interaction',
  );
  const { selection = 'none' } = int;
  const interaction: NormalizedInteraction = {
    hover: checkBool(int['hover'], true, 'interaction.hover'),
    selection: checkEnum(
      selection,
      words('none single multiple'),
      'selection',
      'interaction.selection',
    ),
  };

  const annotations: NormalizedAnnotation[] = [];
  if (input['annotations'] !== undefined) {
    if (!Array.isArray(input['annotations'])) invalidOption('Expected an array', 'annotations');
    const seenAnn = new Set<string>();
    input['annotations'].forEach((raw, i) => {
      const p = `annotations[${i}]`;
      const annotation = checkObj(raw, words('id type axis value label'), 'annotation option', p);
      const id = checkString(annotation['id'], `${p}.id`);
      if (seenAnn.has(id)) fail('duplicate-id', `Duplicate annotation id '${id}'`, `${p}.id`);
      seenAnn.add(id);
      checkEnum(annotation['type'], words('line'), 'annotation type', `${p}.type`, 'unknown-type');
      annotations.push({
        id,
        type: 'line',
        axis: checkAxisRef(annotation['axis'], availableAxes, `${p}.axis`),
        value: checkNumber(annotation['value'], `${p}.value`),
        ...(annotation['label'] !== undefined && {
          label: checkString(annotation['label'], `${p}.label`),
        }),
      });
    });
  }

  // Unified series extraction: shorthand and canonical share one validation/normalization path.
  const rawList: [AnyRow, string][] =
    mode === 'shorthand'
      ? input['data'] !== undefined
        ? [[input, '']]
        : invalidOption('Series requires a data source', 'data')
      : Array.isArray(input['series']) && input['series'].length > 0
        ? input['series'].map((item, i) => [
            isPlainObject(item) ? item : invalidOption('Expected an object', `series[${i}]`),
            `series[${i}]`,
          ])
        : invalidOption("'series' must be a non-empty array", 'series');

  const heatmap = rawList.some(([s]) => s['type'] === 'heatmap');
  let low = Infinity,
    high = -Infinity;
  if (heatmap) {
    if (!labels?.length) invalidOption('Heatmap needs column labels', 'labels');
    if (sharedData) invalidOption('Put values on each row', 'data');
    if (input['axes'] !== undefined) invalidOption('Use labels and row names', 'axes');
    if (tooltip.trigger === 'axis') invalidOption('Heatmap uses item tooltips', 'tooltip.trigger');
    if (position === 'left' || position === 'right')
      invalidOption('Use top or bottom', 'legend.position');
    if (legendObj['interactive'] === true)
      invalidOption('Color scale is static', 'legend.interactive');
  }
  const hasRadar = rawList.some(([s]) => s['type'] === 'radar');
  const config = input['radar'];
  let limit: number | undefined;
  let radarMax = 0;
  let grid = true;
  if (hasRadar) {
    if (!labels || labels.length < 3) invalidOption('Radar needs at least three labels', 'labels');
    if (input['axes'] !== undefined) invalidOption('Use radar.max and radar.grid', 'axes');
    if (tooltip.trigger === 'axis') invalidOption('Radar uses item tooltips', 'tooltip.trigger');
    if (sharedData) invalidOption('Put radar scores on each series', 'data');
    if (config !== undefined) {
      const opts = checkObj(config, words('max grid'), 'radar option', 'radar');
      if (opts['max'] !== undefined) limit = checkPositive(opts['max'], 'radar.max');
      grid = checkBool(opts['grid'], true, 'radar.grid');
    }
  } else if (config !== undefined) invalidOption('Requires radar series', 'radar');

  // Enforce unique explicit series IDs and assign deterministic IDs to anonymous series.
  const usedIds = new Set<string>();
  for (const [raw, p] of rawList) {
    if (raw['id'] !== undefined) {
      const id = checkString(raw['id'], joinPath(p, 'id'));
      if (usedIds.has(id)) fail('duplicate-id', `Duplicate series id '${id}'`, joinPath(p, 'id'));
      usedIds.add(id);
    }
  }
  let anonCounter = 0;
  const nextAnonId = (): string => {
    let id: string;
    do {
      id = `__series_${anonCounter++}`;
    } while (usedIds.has(id));
    return id;
  };

  // Include hidden series so legend toggles preserve the area scale.
  let sizeMax = 0;
  const pending = rawList.map(([raw, path], index) => {
    const type = checkEnum(
      raw['type'],
      SERIES_TYPES,
      'series type',
      joinPath(path, 'type'),
      'unknown-type',
    );
    if (heatmap && type !== 'heatmap')
      invalidOption('Cannot mix heatmap with other series', joinPath(path, 'type'));
    if (hasRadar && type !== 'radar')
      invalidOption('Cannot mix radar with other series', joinPath(path, 'type'));
    for (const bad of FORBIDDEN_KEYS[type]) {
      if (raw[bad] !== undefined) {
        invalidOption(`'${bad}' is not supported on '${type}' series`, joinPath(path, bad));
      }
    }
    if (path) checkUnknownKeys(raw, SERIES_KEYS, 'series option', path);

    const explicitId = raw['id'] !== undefined;
    const id = explicitId ? (raw['id'] as string) : nextAnonId();
    function optional<T>(key: string, validate: (value: unknown, path: string) => T) {
      return raw[key] === undefined ? undefined : validate(raw[key], joinPath(path, key));
    }
    const name =
      optional('name', checkString) ??
      (heatmap ? (explicitId ? id : String(index + 1)) : undefined);
    const color = optional('color', checkColor);
    const style = optional('style', (value, stylePath) => checkStyle(value, stylePath, type));

    let states: NormalizedSeries['states'];
    if (raw['states'] !== undefined) {
      const sp = joinPath(path, 'states');
      const rawStates = checkObj(raw['states'], STATE_KEYS, 'state name', sp);
      const checked: Record<string, BarStyle> = {};
      for (const k of STATE_KEYS) {
        if (rawStates[k] !== undefined) {
          checked[k] = checkStyle(
            rawStates[k],
            `${sp}.${k}`,
            type === 'scatter' || heatmap ? 'graphic' : type,
          );
        }
      }
      states = checked as NormalizedSeries['states'];
    }

    let axis: { x: string; y: string } | undefined;
    if (!heatmap && type !== 'pie' && type !== 'radar') {
      const axisPath = joinPath(path, 'axis');
      const rawAxis = checkObj(
        raw['axis'] === undefined ? {} : raw['axis'],
        AXIS_BIND_KEYS,
        'axis channel',
        axisPath,
      );
      const bind = (key: 'x' | 'y') =>
        rawAxis[key] === undefined
          ? key
          : checkAxisRef(rawAxis[key], availableAxes, joinPath(path, `axis.${key}`));
      axis = { x: bind('x'), y: bind('y') };
    }

    // Type-specific fields were checked against FORBIDDEN_KEYS above.
    function optionalEnum<T extends string>(key: string, values: readonly T[]) {
      return optional(key, (value, path) => checkEnum(value, values, key, path));
    }
    const stack = optional('stack', checkString);
    const stackMode = optionalEnum('stackMode', words('normal percent'));
    if (stackMode !== undefined && stack === undefined) {
      invalidOption("'stackMode' requires 'stack'", joinPath(path, 'stackMode'));
    }
    const decimation = optionalEnum('decimation', words('auto off'));
    const orientation =
      type === 'bar'
        ? (optionalEnum('orientation', words('vertical horizontal')) ?? 'vertical')
        : undefined;
    if (type === 'bar' && axes[orientation === 'horizontal' ? axis!.x : axis!.y]?.type === 'log') {
      fail('unsupported', "Log scale is not supported for 'bar' series", joinPath(path, 'axis'));
    }

    let smooth: boolean | number | undefined;
    const step = optionalEnum('step', words('before middle after'));
    let area: { readonly enabled: boolean; readonly style?: GraphicStyle } | undefined;
    if (type === 'line' || type === 'radar') {
      if (raw['smooth'] !== undefined) {
        if (typeof raw['smooth'] !== 'boolean' && typeof raw['smooth'] !== 'number') {
          invalidOption('Expected boolean or number between 0 and 1', joinPath(path, 'smooth'));
        }
        smooth = raw['smooth'];
      }
      try {
        resolveCurve({ smooth, step });
      } catch (err) {
        if (err instanceof OrdinateError) {
          fail(err.code, err.message, joinPath(path, step !== undefined ? 'step' : 'smooth'));
        }
        throw err;
      }
      if (raw['area'] !== undefined) {
        const parsedArea = checkStyleOption(raw['area'], 'area', joinPath(path, 'area'));
        area =
          typeof parsedArea === 'boolean'
            ? { enabled: parsedArea }
            : { enabled: true, ...parsedArea };
      }
    }

    const inner = optional('innerRadius', parseRadius);
    const outer = optional('outerRadius', parseRadius);
    if (inner && outer && inner.unit === outer.unit && inner.num >= outer.num) {
      invalidOption('innerRadius must be less than outerRadius', joinPath(path, 'innerRadius'));
    }

    const dataPath = joinPath(path, 'data');
    const encodePath = joinPath(path, 'encode');
    const localData = raw['data'];
    const rawEnc = raw['encode'];

    const makeSpec = (enc: AnyRow): SeriesSpec =>
      defined({
        type,
        encode: enc,
        innerRadius: inner?.value,
        outerRadius: outer?.value,
        orientation,
        smooth,
        step,
        area: area?.enabled ? true : undefined,
        stack,
        stackMode,
      }) as unknown as SeriesSpec;

    let source: NormalizedDataSource;
    let spec: SeriesSpec;

    if (rawEnc !== undefined) {
      const encoding = checkObj(
        rawEnc,
        type === 'pie'
          ? PIE_ENCODE_KEYS
          : type === 'scatter'
            ? SCATTER_ENCODE_KEYS
            : CART_ENCODE_KEYS,
        'encoding channel',
        encodePath,
      );
      const rows = localData === undefined ? sharedData : records(localData, dataPath);
      if (!rows) invalidOption('Series requires a data source', dataPath);
      const keys = keysFor(rows);
      // Shared keys and data were validated once at chart level.
      let dataKey = sharedKey;
      if (raw['dataKey'] !== undefined) {
        dataKey = recordKey(raw['dataKey'], joinPath(path, 'dataKey'), rows);
      } else if (localData !== undefined && sharedKey !== undefined) {
        if (keys.includes(sharedKey)) checkRecordIds(rows, sharedKey, 'dataKey');
        else dataKey = undefined;
      }
      source = defined({ kind: 'records', rows, dataKey }) as NormalizedDataSource;

      const field = (channel: string) => {
        const path = `${encodePath}.${channel}`;
        const name = checkString(encoding[channel], path);
        checkField(name, keys, path);
        return name;
      };
      const size = encoding['size'] === undefined ? undefined : field('size');
      const colorField = encoding['color'] === undefined ? undefined : field('color');
      if (colorField !== undefined && type === 'line') {
        fail('unsupported', "Lines do not support 'encode.color'", `${encodePath}.color`);
      }
      const [k1, k2] = type === 'pie' ? (['name', 'value'] as const) : (['x', 'y'] as const);
      const f1 = field(k1);
      const f2 = field(k2);
      if (type === 'pie' || type === 'scatter') {
        const sourcePath = localData === undefined ? 'data' : dataPath;
        for (const [i, row] of rows.entries()) {
          const prefix = `${sourcePath}[${i}].`;
          if (type === 'scatter') checkNumber(row?.[f1], prefix + f1);
          checkNumber(row?.[f2], prefix + f2, type === 'pie' ? 0 : undefined);
          if (size) sizeMax = Math.max(sizeMax, checkNumber(row?.[size], prefix + size, 0));
        }
      }
      spec = makeSpec(defined({ [k1]: f1, [k2]: f2, color: colorField, size }));
    } else {
      if (raw['dataKey'] !== undefined) {
        invalidOption("'dataKey' requires 'encode'", joinPath(path, 'dataKey'));
      }
      if (localData === undefined) {
        invalidOption(
          sharedData !== undefined
            ? "Record data requires 'encode'"
            : 'Series requires a data source',
          sharedData !== undefined ? encodePath : dataPath,
        );
      }
      if (!Array.isArray(localData)) invalidOption('Expected an array', dataPath);
      const first = localData[0];

      if (type === 'pie' && isPlainObject(first)) {
        const items = localData.map((el, i) => {
          if (!isPlainObject(el) || typeof el['name'] !== 'string') {
            invalidOption('Expected { name: string, value: number }', `${dataPath}[${i}]`);
          }
          return {
            name: el['name'],
            value: checkNumber(el['value'], `${dataPath}[${i}].value`, 0),
          };
        });
        source = { kind: 'pie', items };
        spec = makeSpec({ name: 'name', value: 'value' });
      } else if (type !== 'pie' && isPlainObject(first)) {
        invalidOption("Record data requires 'encode'", encodePath);
      } else if (
        type === 'scatter' ||
        (!heatmap && type !== 'pie' && type !== 'radar' && Array.isArray(first))
      ) {
        const points = Array.from(localData, (el, i) => {
          if (!Array.isArray(el) || el.length !== 2) {
            invalidOption('Expected [x, y] tuple', `${dataPath}[${i}]`);
          }
          return [
            (type === 'scatter' ? checkNumber : checkCategory)(el[0], `${dataPath}[${i}][0]`),
            el[1] === null && type !== 'scatter'
              ? null
              : checkNumber(el[1], `${dataPath}[${i}][1]`),
          ] as const;
        });
        source = { kind: 'points', points };
        spec = makeSpec({ x: '__x', y: '__y' });
      } else {
        const min = type === 'pie' || hasRadar ? 0 : undefined;
        const values = Array.from(localData, (el, i) => {
          if (el === null && !hasRadar) return null;
          const value = checkNumber(el, `${dataPath}[${i}]`, min, limit);
          if (heatmap) {
            low = Math.min(low, value);
            high = Math.max(high, value);
          }
          if (hasRadar) radarMax = Math.max(value, radarMax);
          return value;
        });
        if (labels !== undefined && labels.length !== values.length) {
          invalidOption(
            `labels length (${labels.length}) must match data length (${values.length})`,
            'labels',
          );
        }
        source = defined({ kind: 'numeric', values, labels }) as NormalizedDataSource;
        spec = makeSpec(
          type === 'pie'
            ? { name: '__name', value: '__value' }
            : heatmap
              ? { x: '__category', y: '__row', color: '__value' }
              : type === 'bar' && orientation === 'horizontal'
                ? { x: '__value', y: '__category' }
                : { x: '__category', y: '__value' },
        );
      }
    }

    return {
      base: {
        id,
        explicitId,
        name,
        type,
        color,
        style,
        states,
        axis,
        area,
        decimation,
        source,
      },
      spec,
      orientation,
      stack,
      stackMode,
      path,
    };
  });

  for (const [id, cfg] of Object.entries(axes)) {
    if (cfg.type === 'log') {
      fail('unsupported', 'Log scale is not yet implemented', `axes.${id}.type`);
    }
  }
  if (labels !== undefined && !pending.some((s) => s.base.source.kind === 'numeric')) {
    invalidOption("'labels' requires numeric data", 'labels');
  }
  if (annotations.length > 0) {
    const boundAxes = new Set<string>();
    for (const s of pending) {
      if (s.base.axis) {
        boundAxes.add(s.base.axis.x);
        boundAxes.add(s.base.axis.y);
      }
    }
    annotations.forEach((ann, i) => {
      if (!boundAxes.has(ann.axis)) {
        fail(
          'invalid-binding',
          `Annotation '${ann.id}' targets axis '${ann.axis}', which has no bound cartesian series`,
          `annotations[${i}].axis`,
        );
      }
    });
  }

  // Cross-series validation: stack compatibility, percent non-negative values, unstacked bar dodging.
  const stacks = new Map<
    string,
    { x: string; y: string; orient: string | undefined; mode: 'normal' | 'percent' }
  >();
  const barGroups = new Map<string, number>();

  for (const s of pending) {
    const base = s.base;
    if (s.stack !== undefined) {
      const m = s.stackMode ?? 'normal';
      const prev = stacks.get(s.stack);
      if (prev) {
        if (prev.x !== base.axis?.x || prev.y !== base.axis?.y || prev.orient !== s.orientation) {
          fail(
            'invalid-binding',
            `Stack '${s.stack}' members must share compatible axes`,
            joinPath(s.path, 'stack'),
          );
        }
        if (prev.mode !== m) {
          invalidOption(`Stack '${s.stack}' requires one stackMode`, joinPath(s.path, 'stackMode'));
        }
      } else {
        stacks.set(s.stack, { x: base.axis!.x, y: base.axis!.y, orient: s.orientation, mode: m });
      }

      if (m === 'percent' && s.spec.type !== 'pie') {
        const vf = s.orientation === 'horizontal' ? s.spec.encode.x : s.spec.encode.y;
        const rejectNegative = (n: number | null, i: number) => {
          if (n !== null && n < 0) {
            invalidOption(
              `Percentage stack '${s.stack}' requires non-negative values`,
              joinPath(s.path, `data[${i}]`),
            );
          }
        };
        if (base.source.kind === 'numeric') base.source.values.forEach(rejectNegative);
        else if (base.source.kind === 'points')
          base.source.points.forEach((pt, i) => rejectNegative(pt[1], i));
        else if (base.source.kind === 'records') {
          base.source.rows.forEach((r, i) => {
            const v = r[vf];
            if (v !== null && v !== undefined) {
              checkNumber(v, joinPath(s.path, `data[${i}].${vf}`), 0);
            }
          });
        }
      }
    } else if (base.type === 'bar') {
      const key = `${s.orientation}:${base.axis!.x}:${base.axis!.y}`;
      barGroups.set(key, (barGroups.get(key) ?? 0) + 1);
    }
  }

  const series = pending.map((s): NormalizedSeries => {
    const spec =
      s.spec.type === 'bar' &&
      s.stack === undefined &&
      (barGroups.get(`${s.orientation}:${s.base.axis!.x}:${s.base.axis!.y}`) ?? 0) > 1
        ? { ...s.spec, grouped: true }
        : s.spec;
    return defined({
      ...s.base,
      heatmap: heatmap
        ? { min: low, max: high, legend: enabled !== false && (legendObj['position'] ?? 'bottom') }
        : undefined,
      radar: hasRadar ? { max: limit ?? (radarMax || 1), grid } : undefined,
      size:
        spec.type === 'scatter' && spec.encode.size
          ? { field: spec.encode.size, max: sizeMax }
          : undefined,
      spec,
      composition: compose(spec),
    }) as NormalizedSeries;
  }) as unknown as readonly [NormalizedSeries, ...NormalizedSeries[]];

  return defined({
    mode,
    title,
    subtitle,
    locale,
    axes,
    legend,
    tooltip,
    ...normalizeAppearance(input, heatmap),
    animation: normalizeAnimation(input['animation']),
    responsive,
    aria,
    zoom,
    interaction,
    annotations,
    series,
  }) as CanonicalOptions;
}
