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
  LineStyle,
  PieStyle,
  StepPosition,
  ThemeOptions,
  TooltipContext,
} from '../api/ordinate-api.js';
import { OrdinateError, type ErrorCode } from '../diagnostics/errors.js';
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

const SERIES_TYPES = words('bar line pie');
const AXIS_TYPES = words('category linear time log');
const POSITIONS = words('left right top bottom');
const ALIGNS = words('left center right');
const ORIENTATIONS = words('vertical horizontal');
const STACK_MODES = words('normal percent');
const STEP_POSITIONS = words('before middle after');
const EASINGS: readonly Easing[] = words(
  'linear quadIn quadOut quadInOut cubicIn cubicOut cubicInOut',
);
const REDUCED_MOTIONS = words('system always never');
const TOOLTIP_TRIGGERS = words('auto item axis');
const SELECTIONS = words('none single multiple');
const DECIMATIONS = words('auto off');

const FORBIDDEN_KEYS: Record<'bar' | 'line' | 'pie', readonly string[]> = {
  bar: words('smooth step area decimation innerRadius outerRadius'),
  line: words('orientation innerRadius outerRadius'),
  pie: words('axis orientation stack stackMode smooth step area decimation'),
};

const SHORTHAND_SERIES_KEYS = words(
  'id name type color style states data dataKey encode axis orientation stack stackMode smooth step area decimation innerRadius outerRadius',
);
const CANONICAL_TOP_KEYS = words(
  'title subtitle locale axes legend tooltip theme palette animation responsive aria zoom interaction annotations labels data dataKey series',
);
const SHORTHAND_TOP_KEYS = words(
  'title subtitle locale axes legend tooltip theme palette animation responsive aria zoom interaction annotations labels id name type color style states data dataKey encode axis orientation stack stackMode smooth step area decimation innerRadius outerRadius',
);
const INIT_KEYS = words('renderer width height devicePixelRatio');
const AXIS_KEYS = words('type position title min max format grid');
const TITLE_KEYS = words('text align');
const LEGEND_KEYS = words('enabled position interactive');
const TOOLTIP_KEYS = words('enabled trigger formatter');
const THEME_KEYS = words('tokens palette background');
const ANIM_KEYS = words('duration easing reducedMotion enter update exit stagger');
const PHASE_KEYS = words('duration delay easing');
const RESP_KEYS = words('aspectRatio minHeight');
const ARIA_KEYS = words('description keyboard dataTable');
const ZOOM_KEYS = words('axes wheel pan');
const INT_KEYS = words('hover selection');
const ANN_KEYS = words('id type axis value label');
const STATE_KEYS = words('hover selected dimmed');
const AXIS_BIND_KEYS = words('x y');
const CART_ENCODE_KEYS = words('x y color');
const PIE_ENCODE_KEYS = words('name value color');
const GRAPHIC_STYLE_KEYS = words('fill stroke strokeWidth opacity lineDash');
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

function fail(code: ErrorCode, message: string, path?: string, cause?: unknown): never {
  throw new OrdinateError(code, message, {
    ...(path !== undefined && path.length > 0 && { path }),
    ...(cause !== undefined && { cause }),
  });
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
    fail('invalid-option', 'Expected a non-empty string', path);
  }
  return value;
}

function checkNumber(value: unknown, path: string, min?: number, max?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail('invalid-option', 'Expected a finite number', path);
  }
  if (min !== undefined && value < min) {
    fail('invalid-option', `Value must be >= ${min}, got ${value}`, path);
  }
  if (max !== undefined && value > max) {
    fail('invalid-option', `Value must be <= ${max}, got ${value}`, path);
  }
  return value;
}

function checkPositive(value: unknown, path: string): number {
  const n = checkNumber(value, path);
  if (n <= 0) fail('invalid-option', `Value must be > 0, got ${n}`, path);
  return n;
}

function checkBool(value: unknown, fallback: boolean, path: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') fail('invalid-option', 'Expected a boolean', path);
  return value;
}

function checkCategory(value: unknown, path: string): Category {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  fail('invalid-option', 'Expected a string, finite number, or valid Date', path);
}

/**
 * Parses `$token` or `$token/0..100` theme color references.
 * Returns `null` for literal CSS colors; throws `OrdinateError` on malformed `$` tokens.
 */
export function parseColorToken(color: unknown, path?: string): ParsedColorToken | null {
  if (typeof color !== 'string' || color.length === 0) {
    fail('invalid-option', 'Expected a non-empty color string', path);
  }
  if (!color.startsWith('$')) return null;
  const match = TOKEN_RE.exec(color);
  if (!match?.[1]) fail('invalid-option', `Invalid theme token '${color}'`, path);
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
    fail('invalid-option', 'Expected a non-empty array of colors', path);
  }
  return value.map((c, i) => checkColor(c, `${path}[${i}]`));
}

/** Shared validation for inline and registered theme options. */
export function normalizeThemeOptions(rawTheme: unknown): ThemeOptions {
  const theme = checkObj(
    rawTheme,
    THEME_KEYS,
    'theme option',
    'theme',
    'Expected a theme name or object',
  );
  if (theme['background'] !== undefined) checkColor(theme['background'], 'theme.background');
  if (theme['palette'] !== undefined) checkPalette(theme['palette'], 'theme.palette');
  if (theme['tokens'] !== undefined) {
    if (!isPlainObject(theme['tokens']))
      fail('invalid-option', 'Expected an object', 'theme.tokens');
    for (const [k, v] of Object.entries(theme['tokens'])) {
      if (v !== undefined) checkColor(v, `theme.tokens.${k}`);
    }
  }
  return theme as ThemeOptions;
}

/** Shared by full normalization and appearance-only chart patches. */
export function normalizeAppearance(input: AnyRow) {
  const raw = input['theme'];
  const theme =
    raw === undefined
      ? 'light'
      : typeof raw === 'string'
        ? checkString(raw, 'theme')
        : normalizeThemeOptions(raw);
  const palette =
    input['palette'] === undefined ? undefined : checkPalette(input['palette'], 'palette');
  return { theme, palette };
}

function checkAxisRef(value: unknown, availableAxes: readonly string[], path: string): string {
  const id = checkString(value, path);
  if (!availableAxes.includes(id)) {
    fail('invalid-binding', unknownMessage('axis', id, availableAxes), path);
  }
  return id;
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
      fail('invalid-option', `Key '${key}' at row ${i} must be a string or finite number`, path);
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
      fail('invalid-option', unknownMessage(what, key, allowed), joinPath(path, key));
    }
  }
}

function checkObj(
  value: unknown,
  allowed: readonly string[],
  what: string,
  path: string,
  msg: string,
): AnyRow {
  if (!isPlainObject(value)) fail('invalid-option', msg, path);
  checkUnknownKeys(value, allowed, what, path);
  return value;
}

function checkStyle(
  value: unknown,
  path: string,
  kind: 'bar' | 'pie' | 'line' | 'graphic' = 'graphic',
): BarStyle {
  if (!isPlainObject(value)) fail('invalid-option', 'Expected a style object', path);
  if (kind === 'line' && value['fill'] !== undefined) {
    fail(
      'invalid-option',
      "'style.fill' is not a line style; use 'area.style'",
      joinPath(path, 'fill'),
    );
  }
  const allowed =
    kind === 'line'
      ? LINE_STYLE_KEYS
      : kind === 'bar' || kind === 'pie'
        ? BAR_PIE_STYLE_KEYS
        : GRAPHIC_STYLE_KEYS;
  checkUnknownKeys(value, allowed, 'style property', path);
  for (const key of words('fill stroke')) {
    if (value[key] !== undefined) checkColor(value[key], joinPath(path, key));
  }
  if (value['strokeWidth'] !== undefined) {
    checkNumber(value['strokeWidth'], joinPath(path, 'strokeWidth'), 0);
  }
  if (value['opacity'] !== undefined) {
    checkNumber(value['opacity'], joinPath(path, 'opacity'), 0, 1);
  }
  if (value['borderRadius'] !== undefined) {
    checkNumber(value['borderRadius'], joinPath(path, 'borderRadius'), 0);
    if (kind === 'pie') {
      fail(
        'unsupported',
        "Rounded pie slice corners ('style.borderRadius') are not yet implemented",
        joinPath(path, 'borderRadius'),
      );
    }
  }
  if (value['lineDash'] !== undefined) {
    if (!Array.isArray(value['lineDash'])) {
      fail('invalid-option', 'Expected an array of numbers', joinPath(path, 'lineDash'));
    }
    value['lineDash'].forEach((n, i) => checkNumber(n, `${joinPath(path, 'lineDash')}[${i}]`, 0));
  }
  return value as BarStyle;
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
    fail('invalid-option', 'Expected a string or { text, align? }', path);
  }
  checkUnknownKeys(value, TITLE_KEYS, 'title option', path);
  const align =
    value['align'] === undefined
      ? 'left'
      : checkEnum(value['align'], ALIGNS, 'align', joinPath(path, 'align'));
  return { text: value['text'], align };
}

function normalizeAxis(value: unknown, path: string, locale?: string): AxisOptions {
  const axis = checkObj(value, AXIS_KEYS, 'axis option', path, 'Expected an axis options object');
  const out: AxisOptions = {};
  if (axis['type'] !== undefined) {
    out.type = checkEnum(axis['type'], AXIS_TYPES, 'axis type', joinPath(path, 'type')) as AxisType;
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
      fail('invalid-option', 'Expected a string', joinPath(path, 'title'));
    }
    out.title = axis['title'];
  }
  for (const key of words('min max')) {
    const bound = axis[key];
    if (bound === undefined) continue;
    const isNum = typeof bound === 'number' && Number.isFinite(bound);
    const isDate = bound instanceof Date && Number.isFinite(bound.getTime());
    if (!isNum && !isDate) {
      fail('invalid-option', 'Expected a finite number or valid Date', joinPath(path, key));
    }
    if (out.type === 'category') {
      fail('invalid-option', `Category axis does not support '${key}'`, joinPath(path, key));
    }
    if ((out.type === 'linear' || out.type === 'log') && isDate) {
      fail('invalid-option', `Axis '${out.type}' requires numeric ${key}`, joinPath(path, key));
    }
    if (out.type === 'log' && isNum && bound <= 0) {
      fail('invalid-option', `Log axis ${key} must be > 0`, joinPath(path, key));
    }
    out[key] = bound;
  }
  if (out.min !== undefined && out.max !== undefined) {
    if (out.min instanceof Date !== out.max instanceof Date) {
      fail(
        'invalid-option',
        'Axis min and max must use the same type (both number or both Date)',
        path,
      );
    }
    if (+out.min > +out.max) {
      fail('invalid-option', 'Axis min must be <= max', path);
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
      fail(
        'invalid-option',
        'Expected an Intl options object or callback',
        joinPath(path, 'format'),
      );
    }
    if (isPlainObject(fmt)) {
      const fmtPath = joinPath(path, 'format');
      if ('date' in fmt) {
        checkUnknownKeys(fmt, words('date'), 'date format option', fmtPath);
        if (!isPlainObject(fmt['date'])) {
          fail(
            'invalid-option',
            'Expected an Intl.DateTimeFormatOptions object',
            `${fmtPath}.date`,
          );
        }
        try {
          new Intl.DateTimeFormat(locale, fmt['date'] as Intl.DateTimeFormatOptions);
        } catch (cause) {
          fail('invalid-option', 'Invalid Intl.DateTimeFormat options', `${fmtPath}.date`, cause);
        }
      } else {
        try {
          new Intl.NumberFormat(locale, fmt as Intl.NumberFormatOptions);
        } catch (cause) {
          fail('invalid-option', 'Invalid Intl.NumberFormat options', fmtPath, cause);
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
  const input = checkObj(
    value,
    PHASE_KEYS,
    'animation phase option',
    path,
    'Expected a phase object',
  );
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
  if (value === undefined || typeof value === 'boolean') value = {};
  const animation = checkObj(
    value,
    ANIM_KEYS,
    'animation option',
    'animation',
    'Expected boolean or animation object',
  );
  const out: Record<string, unknown> = {
    enabled,
    duration:
      animation['duration'] === undefined
        ? enabled
          ? 400
          : 0
        : checkNumber(animation['duration'], 'animation.duration', 0),
    easing:
      animation['easing'] === undefined
        ? 'cubicOut'
        : checkEnum(animation['easing'], EASINGS, 'easing', 'animation.easing'),
    reducedMotion:
      animation['reducedMotion'] === undefined
        ? 'system'
        : checkEnum(
            animation['reducedMotion'],
            REDUCED_MOTIONS,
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
  fail('invalid-option', 'Expected a non-negative number or percentage (0%-100%)', path);
}

/** Validates `InitOptions`. Rejects live `'svg'` renderer explicitly rather than falling back. */
export function normalizeInit(init?: unknown): NormalizedInit {
  if (init === undefined) return { renderer: 'canvas', width: 'auto', height: 'auto' };
  const options = checkObj(
    init,
    INIT_KEYS,
    'init option',
    'init',
    'Expected an init options object',
  );
  if (options['renderer'] === 'svg') {
    fail(
      'unsupported',
      "Live 'svg' renderer is not yet supported; use 'canvas' with export('svg')",
      'init.renderer',
    );
  }
  if (options['renderer'] !== undefined && options['renderer'] !== 'canvas') {
    fail(
      'invalid-option',
      unknownMessage('renderer', String(options['renderer']), words('canvas svg')),
      'init.renderer',
    );
  }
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
  if (!isPlainObject(input)) fail('invalid-option', 'Options must be an object');
  if (input['grid'] !== undefined) {
    fail(
      'invalid-option',
      "Top-level 'grid' is not supported; configure 'axes.x.grid' or 'axes.y.grid'",
      'grid',
    );
  }

  const hasType = input['type'] !== undefined;
  const hasSeries = input['series'] !== undefined;
  if (hasType && hasSeries)
    fail('invalid-option', "Cannot mix top-level 'type' and 'series'", 'series');
  if (!hasType && !hasSeries) {
    fail(
      'invalid-option',
      "Options must specify either 'type' (shorthand) or 'series' (canonical)",
    );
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
        : fail('invalid-option', "'labels' must be an array", 'labels');

  // Cache only within this normalization pass; later calls must rediscover mutated records.
  const recordKeys = new Map<readonly AnyRow[], string[]>();
  const keysFor = (rows: readonly AnyRow[]): string[] => {
    let keys = recordKeys.get(rows);
    if (!keys) {
      const unique = new Set<string>();
      rows.forEach((row) => Object.keys(row).forEach((key) => unique.add(key)));
      keys = [...unique].sort();
      recordKeys.set(rows, keys);
    }
    return keys;
  };

  let sharedData: readonly AnyRow[] | undefined;
  let sharedKey: string | undefined;
  if (mode === 'canonical') {
    if (input['data'] !== undefined) {
      if (!Array.isArray(input['data']) || !input['data'].every(isPlainObject)) {
        fail('invalid-option', "Shared 'data' must be an array of record objects", 'data');
      }
      sharedData = input['data'];
    }
    if (input['dataKey'] !== undefined) {
      sharedKey = checkString(input['dataKey'], 'dataKey');
      if (sharedData !== undefined && sharedData.length > 0) {
        const sharedKeys = keysFor(sharedData);
        checkField(sharedKey, sharedKeys, 'dataKey');
        checkRecordIds(sharedData, sharedKey, 'dataKey');
      }
    }
  }

  const locale = input['locale'] === undefined ? undefined : checkString(input['locale'], 'locale');
  if (locale !== undefined) {
    try {
      Intl.getCanonicalLocales(locale);
    } catch (cause) {
      fail('invalid-option', `Invalid locale '${locale}'`, 'locale', cause);
    }
  }

  const axes: Record<string, AxisOptions> = {};
  if (input['axes'] !== undefined) {
    if (!isPlainObject(input['axes'])) fail('invalid-option', "'axes' must be an object", 'axes');
    for (const [id, raw] of Object.entries(input['axes'])) {
      if (raw !== undefined) axes[id] = normalizeAxis(raw, `axes.${id}`, locale);
    }
  }
  const availableAxes = [...new Set([...words('x y'), ...Object.keys(axes)])];

  const title = normalizeTitle(input['title'], 'title');
  const subtitle = normalizeTitle(input['subtitle'], 'subtitle');

  const rawLegend = input['legend'];
  const legendObj: AnyRow =
    rawLegend === undefined || typeof rawLegend === 'boolean' || rawLegend === 'auto'
      ? { enabled: rawLegend ?? 'auto' }
      : componentObject(rawLegend, LEGEND_KEYS, 'legend');
  const enabled = legendObj['enabled'];
  const legend: NormalizedLegend = {
    enabled:
      enabled === undefined || typeof enabled === 'boolean' || enabled === 'auto'
        ? (enabled ?? 'auto')
        : fail('invalid-option', 'Expected boolean or "auto"', 'legend.enabled'),
    position:
      legendObj['position'] === undefined
        ? 'top'
        : checkEnum(legendObj['position'], POSITIONS, 'legend position', 'legend.position'),
    interactive: checkBool(legendObj['interactive'], true, 'legend.interactive'),
  };

  const rawTooltip = input['tooltip'];
  const tipObj: AnyRow =
    rawTooltip === undefined || typeof rawTooltip === 'boolean'
      ? { enabled: rawTooltip ?? true }
      : componentObject(rawTooltip, TOOLTIP_KEYS, 'tooltip');
  const tooltip: NormalizedTooltip = {
    enabled: checkBool(tipObj['enabled'], true, 'tooltip.enabled'),
    trigger:
      tipObj['trigger'] === undefined
        ? 'auto'
        : checkEnum(tipObj['trigger'], TOOLTIP_TRIGGERS, 'tooltip trigger', 'tooltip.trigger'),
    ...(tipObj['formatter'] !== undefined && {
      formatter:
        typeof tipObj['formatter'] === 'function'
          ? (tipObj['formatter'] as (items: readonly TooltipContext<AnyRow>[]) => string)
          : fail('invalid-option', 'Expected a formatter function', 'tooltip.formatter'),
    }),
  };

  const rawResp = input['responsive'];
  const responsive: NormalizedResponsive =
    rawResp === undefined || typeof rawResp === 'boolean'
      ? { enabled: rawResp ?? true }
      : (() => {
          const obj = componentObject(rawResp, RESP_KEYS, 'responsive');
          return {
            enabled: true,
            ...(obj['aspectRatio'] !== undefined && {
              aspectRatio: checkPositive(obj['aspectRatio'], 'responsive.aspectRatio'),
            }),
            ...(obj['minHeight'] !== undefined && {
              minHeight: checkNumber(obj['minHeight'], 'responsive.minHeight', 0),
            }),
          };
        })();

  const rawAria = input['aria'];
  const ariaObj: AnyRow =
    rawAria === undefined || typeof rawAria === 'boolean'
      ? { keyboard: rawAria ?? true }
      : componentObject(rawAria, ARIA_KEYS, 'aria');
  const aria: NormalizedAria = {
    enabled: rawAria !== false,
    ...(ariaObj['description'] !== undefined && {
      description:
        typeof ariaObj['description'] === 'string'
          ? ariaObj['description']
          : fail('invalid-option', 'Expected a string', 'aria.description'),
    }),
    keyboard: checkBool(ariaObj['keyboard'], true, 'aria.keyboard'),
    dataTable: checkBool(ariaObj['dataTable'], false, 'aria.dataTable'),
  };

  const rawZoom = input['zoom'];
  const zoomObj: AnyRow =
    rawZoom === undefined || typeof rawZoom === 'boolean'
      ? { wheel: rawZoom === true, pan: rawZoom === true }
      : componentObject(rawZoom, ZOOM_KEYS, 'zoom');
  const zoom: NormalizedZoom = {
    enabled: rawZoom !== undefined && rawZoom !== false,
    ...(zoomObj['axes'] !== undefined && {
      axes: Array.isArray(zoomObj['axes'])
        ? zoomObj['axes'].map((a, i) => checkAxisRef(a, availableAxes, `zoom.axes[${i}]`))
        : fail('invalid-option', 'Expected an array', 'zoom.axes'),
    }),
    wheel: checkBool(zoomObj['wheel'], true, 'zoom.wheel'),
    pan: checkBool(zoomObj['pan'], true, 'zoom.pan'),
  };

  if (zoom.enabled) {
    fail('unsupported', 'Zoom and pan are not yet implemented', 'zoom');
  }

  const rawInt = input['interaction'];
  const int = checkObj(
    rawInt === undefined ? {} : rawInt,
    INT_KEYS,
    'interaction option',
    'interaction',
    'Expected an interaction object',
  );
  const interaction: NormalizedInteraction = {
    hover: checkBool(int['hover'], true, 'interaction.hover'),
    selection:
      int['selection'] === undefined
        ? 'none'
        : checkEnum(int['selection'], SELECTIONS, 'selection', 'interaction.selection'),
  };

  const annotations: NormalizedAnnotation[] = [];
  if (input['annotations'] !== undefined) {
    if (!Array.isArray(input['annotations']))
      fail('invalid-option', 'Expected an array', 'annotations');
    const seenAnn = new Set<string>();
    input['annotations'].forEach((raw, i) => {
      const p = `annotations[${i}]`;
      const annotation = checkObj(
        raw,
        ANN_KEYS,
        'annotation option',
        p,
        'Expected an annotation object',
      );
      const id = checkString(annotation['id'], `${p}.id`);
      if (seenAnn.has(id)) fail('duplicate-id', `Duplicate annotation id '${id}'`, `${p}.id`);
      seenAnn.add(id);
      if (annotation['type'] !== 'line') {
        fail(
          'unknown-type',
          unknownMessage('annotation type', String(annotation['type']), words('line')),
          `${p}.type`,
        );
      }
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
        ? [
            [
              Object.fromEntries(
                SHORTHAND_SERIES_KEYS.filter((k) => input[k] !== undefined).map((k) => [
                  k,
                  input[k],
                ]),
              ),
              '',
            ],
          ]
        : fail('invalid-option', "Shorthand options require 'data'", 'data')
      : Array.isArray(input['series']) && input['series'].length > 0
        ? input['series'].map((item, i) => [
            isPlainObject(item)
              ? item
              : fail('invalid-option', 'Expected a series object', `series[${i}]`),
            `series[${i}]`,
          ])
        : fail('invalid-option', "'series' must be a non-empty array", 'series');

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
    while (usedIds.has(`__series_${anonCounter}`)) anonCounter++;
    const id = `__series_${anonCounter++}`;
    usedIds.add(id);
    return id;
  };

  const pending = rawList.map(([raw, path]) => {
    const type = checkEnum(
      raw['type'],
      SERIES_TYPES,
      'series type',
      joinPath(path, 'type'),
      'unknown-type',
    );
    for (const bad of FORBIDDEN_KEYS[type]) {
      if (raw[bad] !== undefined) {
        fail(
          'invalid-option',
          `'${bad}' is not supported on '${type}' series`,
          joinPath(path, bad),
        );
      }
    }
    checkUnknownKeys(raw, SHORTHAND_SERIES_KEYS, 'series option', path);

    const explicitId = raw['id'] !== undefined;
    const id = explicitId ? (raw['id'] as string) : nextAnonId();
    const name =
      raw['name'] === undefined ? undefined : checkString(raw['name'], joinPath(path, 'name'));
    const color =
      raw['color'] === undefined ? undefined : checkColor(raw['color'], joinPath(path, 'color'));
    const style =
      raw['style'] === undefined
        ? undefined
        : (checkStyle(raw['style'], joinPath(path, 'style'), type) as
            BarStyle | LineStyle | PieStyle);

    let states: NormalizedSeries['states'];
    if (raw['states'] !== undefined) {
      const sp = joinPath(path, 'states');
      const rawStates = checkObj(raw['states'], STATE_KEYS, 'state name', sp, 'Expected an object');
      const checked: Record<string, BarStyle> = {};
      for (const k of STATE_KEYS) {
        if (rawStates[k] !== undefined) {
          checked[k] = checkStyle(rawStates[k], `${sp}.${k}`, type);
        }
      }
      states = checked as NormalizedSeries['states'];
    }

    let axis: { x: string; y: string } | undefined;
    if (type !== 'pie') {
      const axisPath = joinPath(path, 'axis');
      const rawAxis = checkObj(
        raw['axis'] === undefined ? {} : raw['axis'],
        AXIS_BIND_KEYS,
        'axis channel',
        axisPath,
        'Expected an axis binding object',
      );
      const bind = (key: 'x' | 'y') =>
        rawAxis[key] === undefined
          ? key
          : checkAxisRef(rawAxis[key], availableAxes, joinPath(path, `axis.${key}`));
      axis = { x: bind('x'), y: bind('y') };
    }

    const stack =
      type !== 'pie' && raw['stack'] !== undefined
        ? checkString(raw['stack'], joinPath(path, 'stack'))
        : undefined;
    const stackMode =
      type !== 'pie' && raw['stackMode'] !== undefined
        ? checkEnum(raw['stackMode'], STACK_MODES, 'stackMode', joinPath(path, 'stackMode'))
        : undefined;
    if (stackMode !== undefined && stack === undefined) {
      fail('invalid-option', "'stackMode' requires 'stack' to be set", joinPath(path, 'stackMode'));
    }
    const decimation =
      type === 'line' && raw['decimation'] !== undefined
        ? checkEnum(raw['decimation'], DECIMATIONS, 'decimation', joinPath(path, 'decimation'))
        : undefined;
    const orientation =
      type === 'bar'
        ? raw['orientation'] === undefined
          ? 'vertical'
          : checkEnum(
              raw['orientation'],
              ORIENTATIONS,
              'orientation',
              joinPath(path, 'orientation'),
            )
        : undefined;
    if (type === 'bar' && axes[orientation === 'horizontal' ? axis!.x : axis!.y]?.type === 'log') {
      fail('unsupported', "Log scale is not supported for 'bar' series", joinPath(path, 'axis'));
    }

    let smooth: boolean | number | undefined;
    let step: StepPosition | undefined;
    let area: { readonly enabled: boolean; readonly style?: GraphicStyle } | undefined;
    if (type === 'line') {
      if (raw['step'] !== undefined) {
        step = checkEnum(raw['step'], STEP_POSITIONS, 'step', joinPath(path, 'step'));
      }
      if (raw['smooth'] !== undefined) {
        if (typeof raw['smooth'] !== 'boolean' && typeof raw['smooth'] !== 'number') {
          fail(
            'invalid-option',
            'Expected boolean or number between 0 and 1',
            joinPath(path, 'smooth'),
          );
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

    let innerRadius: number | `${number}%` | undefined;
    let outerRadius: number | `${number}%` | undefined;
    if (type === 'pie') {
      const inner =
        raw['innerRadius'] === undefined
          ? undefined
          : parseRadius(raw['innerRadius'], joinPath(path, 'innerRadius'));
      const outer =
        raw['outerRadius'] === undefined
          ? undefined
          : parseRadius(raw['outerRadius'], joinPath(path, 'outerRadius'));
      if (inner && outer && inner.unit === outer.unit && inner.num >= outer.num) {
        fail(
          'invalid-option',
          'innerRadius must be less than outerRadius',
          joinPath(path, 'innerRadius'),
        );
      }
      innerRadius = inner?.value;
      outerRadius = outer?.value;
    }

    const dataPath = joinPath(path, 'data');
    const encodePath = joinPath(path, 'encode');
    const localData = raw['data'];
    const rawEnc = raw['encode'];

    const makeSpec = (enc: AnyRow): SeriesSpec =>
      defined({
        type,
        encode: enc,
        innerRadius,
        outerRadius,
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
        type === 'pie' ? PIE_ENCODE_KEYS : CART_ENCODE_KEYS,
        'encoding channel',
        encodePath,
        'Expected an encode object',
      );
      const rowsRaw = localData !== undefined ? localData : sharedData;
      if (rowsRaw === undefined) fail('invalid-option', 'Series requires a data source', dataPath);
      if (!Array.isArray(rowsRaw) || !rowsRaw.every(isPlainObject)) {
        fail('invalid-option', "Data with 'encode' must be an array of record objects", dataPath);
      }
      const rows = rowsRaw as readonly AnyRow[];
      const keys = keysFor(rows);

      // Local dataKey overrides chart dataKey; local data inherits chart dataKey only if present.
      let dataKey: string | undefined;
      if (raw['dataKey'] !== undefined) {
        dataKey = checkString(raw['dataKey'], joinPath(path, 'dataKey'));
        checkField(dataKey, keys, joinPath(path, 'dataKey'));
      } else if (sharedKey !== undefined && (localData === undefined || keys.includes(sharedKey))) {
        if (localData === undefined) checkField(sharedKey, keys, 'dataKey');
        dataKey = sharedKey;
      }
      if (dataKey !== undefined && rows.length > 0) {
        const kp = raw['dataKey'] !== undefined ? joinPath(path, 'dataKey') : 'dataKey';
        checkRecordIds(rows, dataKey, kp);
      }
      source = defined({ kind: 'records', rows, dataKey }) as NormalizedDataSource;

      const colorField =
        encoding['color'] === undefined
          ? undefined
          : checkString(encoding['color'], `${encodePath}.color`);
      if (colorField !== undefined) {
        checkField(colorField, keys, `${encodePath}.color`);
        if (type === 'line') {
          fail(
            'unsupported',
            "Channel 'encode.color' is not yet implemented for 'line' series",
            `${encodePath}.color`,
          );
        }
      }
      const k1 = type === 'pie' ? 'name' : 'x';
      const k2 = type === 'pie' ? 'value' : 'y';
      const f1 = checkString(encoding[k1], `${encodePath}.${k1}`);
      const f2 = checkString(encoding[k2], `${encodePath}.${k2}`);
      checkField(f1, keys, `${encodePath}.${k1}`);
      checkField(f2, keys, `${encodePath}.${k2}`);
      if (type === 'pie') rows.forEach((r, i) => checkNumber(r[f2], `${dataPath}[${i}].${f2}`, 0));
      spec = makeSpec(defined({ [k1]: f1, [k2]: f2, color: colorField }));
    } else {
      if (raw['dataKey'] !== undefined) {
        fail(
          'invalid-option',
          "'dataKey' is only valid with record data and 'encode'",
          joinPath(path, 'dataKey'),
        );
      }
      if (localData === undefined) {
        fail(
          'invalid-option',
          sharedData !== undefined
            ? "Record data requires 'encode'"
            : 'Series requires a data source',
          sharedData !== undefined ? encodePath : dataPath,
        );
      }
      if (!Array.isArray(localData)) fail('invalid-option', 'Expected a data array', dataPath);
      const first = localData[0];

      if (type === 'pie' && isPlainObject(first)) {
        const items = localData.map((el, i) => {
          if (!isPlainObject(el) || typeof el['name'] !== 'string') {
            fail('invalid-option', 'Expected { name: string, value: number }', `${dataPath}[${i}]`);
          }
          return {
            name: el['name'],
            value: checkNumber(el['value'], `${dataPath}[${i}].value`, 0),
          };
        });
        source = { kind: 'pie', items };
        spec = makeSpec({ name: 'name', value: 'value' });
      } else if (type !== 'pie' && isPlainObject(first)) {
        fail('invalid-option', "Record data requires 'encode'", encodePath);
      } else if (type !== 'pie' && Array.isArray(first)) {
        const points = localData.map((el, i) => {
          if (!Array.isArray(el) || el.length !== 2) {
            fail('invalid-option', 'Expected [x, y] tuple', `${dataPath}[${i}]`);
          }
          return [
            checkCategory(el[0], `${dataPath}[${i}][0]`),
            el[1] === null ? null : checkNumber(el[1], `${dataPath}[${i}][1]`),
          ] as const;
        });
        source = { kind: 'points', points };
        spec = makeSpec({ x: '__x', y: '__y' });
      } else {
        const min = type === 'pie' ? 0 : undefined;
        const values = localData.map((el, i) =>
          el === null ? null : checkNumber(el, `${dataPath}[${i}]`, min),
        );
        if (labels !== undefined && labels.length !== values.length) {
          fail(
            'invalid-option',
            `labels length (${labels.length}) must match data length (${values.length})`,
            'labels',
          );
        }
        source = defined({ kind: 'numeric', values, labels }) as NormalizedDataSource;
        spec = makeSpec(
          type === 'pie'
            ? { name: '__name', value: '__value' }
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
    fail('invalid-option', "'labels' is only valid with positional numeric data", 'labels');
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
          fail(
            'invalid-option',
            `All members of stack '${s.stack}' must use the same stackMode`,
            joinPath(s.path, 'stackMode'),
          );
        }
      } else {
        stacks.set(s.stack, { x: base.axis!.x, y: base.axis!.y, orient: s.orientation, mode: m });
      }

      if (m === 'percent' && s.spec.type !== 'pie') {
        const vf = s.orientation === 'horizontal' ? s.spec.encode.x : s.spec.encode.y;
        const rejectNegative = (n: number | null, i: number) => {
          if (n !== null && n < 0) {
            fail(
              'invalid-option',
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
    ...normalizeAppearance(input),
    animation: normalizeAnimation(input['animation']),
    responsive,
    aria,
    zoom,
    interaction,
    annotations,
    series,
  }) as CanonicalOptions;
}
