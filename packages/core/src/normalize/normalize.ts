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

const SERIES_TYPES = ['bar', 'line', 'pie'] as const;
const AXIS_TYPES = ['category', 'linear', 'time', 'log'] as const;
const POSITIONS = ['left', 'right', 'top', 'bottom'] as const;
const ALIGNS = ['left', 'center', 'right'] as const;
const ORIENTATIONS = ['vertical', 'horizontal'] as const;
const STACK_MODES = ['normal', 'percent'] as const;
const STEP_POSITIONS = ['before', 'middle', 'after'] as const;
const EASINGS: readonly Easing[] = [
  'linear',
  'quadIn',
  'quadOut',
  'quadInOut',
  'cubicIn',
  'cubicOut',
  'cubicInOut',
];
const REDUCED_MOTIONS = ['system', 'always', 'never'] as const;
const TOOLTIP_TRIGGERS = ['auto', 'item', 'axis'] as const;
const SELECTIONS = ['none', 'single', 'multiple'] as const;
const DECIMATIONS = ['auto', 'off'] as const;

const FORBIDDEN_KEYS: Record<'bar' | 'line' | 'pie', readonly string[]> = {
  bar: ['smooth', 'step', 'area', 'decimation', 'innerRadius', 'outerRadius'],
  line: ['orientation', 'innerRadius', 'outerRadius'],
  pie: ['axis', 'orientation', 'stack', 'stackMode', 'smooth', 'step', 'area', 'decimation'],
};

const SHORTHAND_SERIES_KEYS = [
  'id',
  'name',
  'type',
  'color',
  'style',
  'states',
  'data',
  'dataKey',
  'encode',
  'axis',
  'orientation',
  'stack',
  'stackMode',
  'smooth',
  'step',
  'area',
  'decimation',
  'innerRadius',
  'outerRadius',
] as const;

const COMMON_KEYS = [
  'title',
  'subtitle',
  'locale',
  'axes',
  'legend',
  'tooltip',
  'theme',
  'palette',
  'animation',
  'responsive',
  'aria',
  'zoom',
  'interaction',
  'annotations',
  'labels',
] as const;

const CANONICAL_TOP_KEYS = [...COMMON_KEYS, 'data', 'dataKey', 'series'] as const;
const SHORTHAND_TOP_KEYS = [...COMMON_KEYS, ...SHORTHAND_SERIES_KEYS] as const;
const INIT_KEYS = ['renderer', 'width', 'height', 'devicePixelRatio'] as const;
const AXIS_KEYS = ['type', 'position', 'title', 'min', 'max', 'format', 'grid'] as const;
const TITLE_KEYS = ['text', 'align'] as const;
const LEGEND_KEYS = ['enabled', 'position', 'interactive'] as const;
const TOOLTIP_KEYS = ['enabled', 'trigger', 'formatter'] as const;
const THEME_KEYS = ['tokens', 'palette', 'background'] as const;
const ANIM_KEYS = [
  'duration',
  'easing',
  'reducedMotion',
  'enter',
  'update',
  'exit',
  'stagger',
] as const;
const PHASE_KEYS = ['duration', 'delay', 'easing'] as const;
const RESP_KEYS = ['aspectRatio', 'minHeight'] as const;
const ARIA_KEYS = ['description', 'keyboard', 'dataTable'] as const;
const ZOOM_KEYS = ['axes', 'wheel', 'pan'] as const;
const INT_KEYS = ['hover', 'selection'] as const;
const ANN_KEYS = ['id', 'type', 'axis', 'value', 'label'] as const;
const STATE_KEYS = ['hover', 'selected', 'dimmed'] as const;
const AXIS_BIND_KEYS = ['x', 'y'] as const;
const CART_ENCODE_KEYS = ['x', 'y', 'color'] as const;
const PIE_ENCODE_KEYS = ['name', 'value', 'color'] as const;
const GRAPHIC_STYLE_KEYS = ['fill', 'stroke', 'strokeWidth', 'opacity', 'lineDash'] as const;
const BAR_PIE_STYLE_KEYS = [...GRAPHIC_STYLE_KEYS, 'borderRadius'] as const;
const LINE_STYLE_KEYS = ['stroke', 'strokeWidth', 'opacity', 'lineDash'] as const;

const TOKEN_RE = /^\$([A-Za-z][A-Za-z0-9_-]*)(?:\/(\d+(?:\.\d+)?))?$/;
const PERCENT_RE = /^(\d+(?:\.\d+)?)%$/;

const isPlainObject = (v: unknown): v is AnyRow =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);

const joinPath = (base: string, key: string): string => (base ? `${base}.${key}` : key);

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
  if (!isPlainObject(rawTheme)) fail('invalid-option', 'Expected a theme name or object', 'theme');
  checkUnknownKeys(rawTheme, THEME_KEYS, 'theme option', 'theme');
  if (rawTheme['background'] !== undefined) checkColor(rawTheme['background'], 'theme.background');
  if (rawTheme['palette'] !== undefined) checkPalette(rawTheme['palette'], 'theme.palette');
  if (rawTheme['tokens'] !== undefined) {
    if (!isPlainObject(rawTheme['tokens']))
      fail('invalid-option', 'Expected an object', 'theme.tokens');
    for (const [k, v] of Object.entries(rawTheme['tokens'])) {
      if (v !== undefined) checkColor(v, `theme.tokens.${k}`);
    }
  }
  return rawTheme as ThemeOptions;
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
  if (value['fill'] !== undefined) checkColor(value['fill'], joinPath(path, 'fill'));
  if (value['stroke'] !== undefined) checkColor(value['stroke'], joinPath(path, 'stroke'));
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
  if (!isPlainObject(value)) fail('invalid-option', 'Expected an axis options object', path);
  checkUnknownKeys(value, AXIS_KEYS, 'axis option', path);
  const out: AxisOptions = {};
  if (value['type'] !== undefined) {
    out.type = checkEnum(
      value['type'],
      AXIS_TYPES,
      'axis type',
      joinPath(path, 'type'),
    ) as AxisType;
  }
  if (value['position'] !== undefined) {
    out.position = checkEnum(
      value['position'],
      POSITIONS,
      'axis position',
      joinPath(path, 'position'),
    );
  }
  if (value['title'] !== undefined) {
    if (typeof value['title'] !== 'string') {
      fail('invalid-option', 'Expected a string', joinPath(path, 'title'));
    }
    out.title = value['title'];
  }
  for (const key of ['min', 'max'] as const) {
    const bound = value[key];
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
  if (value['format'] !== undefined) {
    const fmt = value['format'];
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
        checkUnknownKeys(fmt, ['date'], 'date format option', fmtPath);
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
  if (value['grid'] !== undefined) {
    const grid = value['grid'];
    if (typeof grid === 'boolean') {
      out.grid = grid;
    } else if (isPlainObject(grid)) {
      checkUnknownKeys(grid, ['style'], 'grid option', joinPath(path, 'grid'));
      out.grid =
        grid['style'] === undefined
          ? {}
          : { style: checkStyle(grid['style'], joinPath(path, 'grid.style'), 'graphic') };
    } else {
      fail('invalid-option', 'Expected boolean or { style? }', joinPath(path, 'grid'));
    }
  }
  return out;
}

function normalizePhase(value: unknown, path: string): AnimationPhase {
  if (!isPlainObject(value)) fail('invalid-option', 'Expected a phase object', path);
  checkUnknownKeys(value, PHASE_KEYS, 'animation phase option', path);
  const phase: AnimationPhase = {};
  if (value['duration'] !== undefined) {
    phase.duration = checkNumber(value['duration'], joinPath(path, 'duration'), 0);
  }
  if (value['delay'] !== undefined) {
    phase.delay = checkNumber(value['delay'], joinPath(path, 'delay'), 0);
  }
  if (value['easing'] !== undefined) {
    phase.easing = checkEnum(value['easing'], EASINGS, 'easing', joinPath(path, 'easing'));
  }
  return phase;
}

function normalizeAnimation(value: unknown): NormalizedAnimation {
  if (value === undefined || typeof value === 'boolean') {
    return {
      enabled: value !== false,
      duration: value === false ? 0 : 400,
      easing: 'cubicOut',
      reducedMotion: 'system',
    };
  }
  if (!isPlainObject(value))
    fail('invalid-option', 'Expected boolean or animation object', 'animation');
  checkUnknownKeys(value, ANIM_KEYS, 'animation option', 'animation');
  const out: Record<string, unknown> = {
    enabled: true,
    duration:
      value['duration'] === undefined
        ? 400
        : checkNumber(value['duration'], 'animation.duration', 0),
    easing:
      value['easing'] === undefined
        ? 'cubicOut'
        : checkEnum(value['easing'], EASINGS, 'easing', 'animation.easing'),
    reducedMotion:
      value['reducedMotion'] === undefined
        ? 'system'
        : checkEnum(
            value['reducedMotion'],
            REDUCED_MOTIONS,
            'reducedMotion',
            'animation.reducedMotion',
          ),
  };
  if (value['stagger'] !== undefined) {
    out['stagger'] = checkNumber(value['stagger'], 'animation.stagger', 0);
  }
  for (const key of ['enter', 'update', 'exit'] as const) {
    if (value[key] !== undefined) out[key] = normalizePhase(value[key], `animation.${key}`);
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
  if (!isPlainObject(init)) fail('invalid-option', 'Expected an init options object', 'init');
  checkUnknownKeys(init, INIT_KEYS, 'init option', 'init');
  if (init['renderer'] === 'svg') {
    fail(
      'unsupported',
      "Live 'svg' renderer is not yet supported; use 'canvas' with export('svg')",
      'init.renderer',
    );
  }
  if (init['renderer'] !== undefined && init['renderer'] !== 'canvas') {
    fail(
      'invalid-option',
      unknownMessage('renderer', String(init['renderer']), ['canvas', 'svg']),
      'init.renderer',
    );
  }
  const dim = (key: 'width' | 'height'): number | 'auto' =>
    init[key] === undefined || init[key] === 'auto'
      ? 'auto'
      : checkPositive(init[key], `init.${key}`);
  const dpr =
    init['devicePixelRatio'] === undefined
      ? undefined
      : checkPositive(init['devicePixelRatio'], 'init.devicePixelRatio');
  return {
    renderer: 'canvas',
    width: dim('width'),
    height: dim('height'),
    ...(dpr !== undefined && { devicePixelRatio: dpr }),
  };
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
        const seen = new Set<string | number>();
        sharedData.forEach((row, i) => {
          const v = row[sharedKey!];
          if (typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v))) {
            fail(
              'invalid-option',
              `Key '${sharedKey}' at row ${i} must be a string or finite number`,
              'dataKey',
            );
          }
          if (seen.has(v)) fail('duplicate-id', `Duplicate dataKey '${String(v)}'`, 'dataKey');
          seen.add(v);
        });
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
  const availableAxes = [...new Set(['x', 'y', ...Object.keys(axes)])];

  const title = normalizeTitle(input['title'], 'title');
  const subtitle = normalizeTitle(input['subtitle'], 'subtitle');
  const palette =
    input['palette'] === undefined ? undefined : checkPalette(input['palette'], 'palette');

  const rawLegend = input['legend'];
  if (isPlainObject(rawLegend)) checkUnknownKeys(rawLegend, LEGEND_KEYS, 'legend option', 'legend');
  const legend: NormalizedLegend =
    rawLegend === undefined || typeof rawLegend === 'boolean' || rawLegend === 'auto'
      ? { enabled: rawLegend ?? 'auto', position: 'top', interactive: true }
      : isPlainObject(rawLegend)
        ? {
            enabled:
              rawLegend['enabled'] === undefined ||
              typeof rawLegend['enabled'] === 'boolean' ||
              rawLegend['enabled'] === 'auto'
                ? (rawLegend['enabled'] ?? 'auto')
                : fail('invalid-option', 'Expected boolean or "auto"', 'legend.enabled'),
            position:
              rawLegend['position'] === undefined
                ? 'top'
                : checkEnum(rawLegend['position'], POSITIONS, 'legend position', 'legend.position'),
            interactive: checkBool(rawLegend['interactive'], true, 'legend.interactive'),
          }
        : fail('invalid-option', 'Expected boolean, "auto", or legend object', 'legend');

  const rawTooltip = input['tooltip'];
  if (isPlainObject(rawTooltip)) {
    checkUnknownKeys(rawTooltip, TOOLTIP_KEYS, 'tooltip option', 'tooltip');
  }
  const tooltip: NormalizedTooltip =
    rawTooltip === undefined || typeof rawTooltip === 'boolean'
      ? { enabled: rawTooltip ?? true, trigger: 'auto' }
      : isPlainObject(rawTooltip)
        ? {
            enabled: checkBool(rawTooltip['enabled'], true, 'tooltip.enabled'),
            trigger:
              rawTooltip['trigger'] === undefined
                ? 'auto'
                : checkEnum(
                    rawTooltip['trigger'],
                    TOOLTIP_TRIGGERS,
                    'tooltip trigger',
                    'tooltip.trigger',
                  ),
            ...(rawTooltip['formatter'] !== undefined && {
              formatter:
                typeof rawTooltip['formatter'] === 'function'
                  ? (rawTooltip['formatter'] as (
                      items: readonly TooltipContext<AnyRow>[],
                    ) => string)
                  : fail('invalid-option', 'Expected a formatter function', 'tooltip.formatter'),
            }),
          }
        : fail('invalid-option', 'Expected boolean or tooltip object', 'tooltip');

  const rawTheme = input['theme'];
  let theme: string | ThemeOptions = 'light';
  if (typeof rawTheme === 'string') {
    theme = checkString(rawTheme, 'theme');
  } else if (rawTheme !== undefined) {
    theme = normalizeThemeOptions(rawTheme);
  }

  const rawResp = input['responsive'];
  if (isPlainObject(rawResp)) {
    checkUnknownKeys(rawResp, RESP_KEYS, 'responsive option', 'responsive');
  }
  const responsive: NormalizedResponsive =
    rawResp === undefined || typeof rawResp === 'boolean'
      ? { enabled: rawResp ?? true }
      : isPlainObject(rawResp)
        ? {
            enabled: true,
            ...(rawResp['aspectRatio'] !== undefined && {
              aspectRatio: checkPositive(rawResp['aspectRatio'], 'responsive.aspectRatio'),
            }),
            ...(rawResp['minHeight'] !== undefined && {
              minHeight: checkNumber(rawResp['minHeight'], 'responsive.minHeight', 0),
            }),
          }
        : fail('invalid-option', 'Expected boolean or responsive object', 'responsive');

  const rawAria = input['aria'];
  if (isPlainObject(rawAria)) checkUnknownKeys(rawAria, ARIA_KEYS, 'aria option', 'aria');
  const aria: NormalizedAria =
    rawAria === undefined || typeof rawAria === 'boolean'
      ? { enabled: rawAria ?? true, keyboard: rawAria ?? true, dataTable: false }
      : isPlainObject(rawAria)
        ? {
            enabled: true,
            ...(rawAria['description'] !== undefined && {
              description:
                typeof rawAria['description'] === 'string'
                  ? rawAria['description']
                  : fail('invalid-option', 'Expected a string', 'aria.description'),
            }),
            keyboard: checkBool(rawAria['keyboard'], true, 'aria.keyboard'),
            dataTable: checkBool(rawAria['dataTable'], false, 'aria.dataTable'),
          }
        : fail('invalid-option', 'Expected boolean or aria object', 'aria');

  const rawZoom = input['zoom'];
  if (isPlainObject(rawZoom)) checkUnknownKeys(rawZoom, ZOOM_KEYS, 'zoom option', 'zoom');
  const zoom: NormalizedZoom =
    rawZoom === undefined || typeof rawZoom === 'boolean'
      ? { enabled: rawZoom === true, wheel: rawZoom === true, pan: rawZoom === true }
      : isPlainObject(rawZoom)
        ? {
            enabled: true,
            ...(rawZoom['axes'] !== undefined && {
              axes: Array.isArray(rawZoom['axes'])
                ? rawZoom['axes'].map((a, i) => checkAxisRef(a, availableAxes, `zoom.axes[${i}]`))
                : fail('invalid-option', 'Expected an array', 'zoom.axes'),
            }),
            wheel: checkBool(rawZoom['wheel'], true, 'zoom.wheel'),
            pan: checkBool(rawZoom['pan'], true, 'zoom.pan'),
          }
        : fail('invalid-option', 'Expected boolean or zoom object', 'zoom');

  if (zoom.enabled) {
    fail('unsupported', 'Zoom and pan are not yet implemented', 'zoom');
  }

  const rawInt = input['interaction'];
  if (isPlainObject(rawInt)) {
    checkUnknownKeys(rawInt, INT_KEYS, 'interaction option', 'interaction');
  }
  const interaction: NormalizedInteraction =
    rawInt === undefined
      ? { hover: true, selection: 'none' }
      : isPlainObject(rawInt)
        ? {
            hover: checkBool(rawInt['hover'], true, 'interaction.hover'),
            selection:
              rawInt['selection'] === undefined
                ? 'none'
                : checkEnum(rawInt['selection'], SELECTIONS, 'selection', 'interaction.selection'),
          }
        : fail('invalid-option', 'Expected an interaction object', 'interaction');

  const annotations: NormalizedAnnotation[] = [];
  if (input['annotations'] !== undefined) {
    if (!Array.isArray(input['annotations']))
      fail('invalid-option', 'Expected an array', 'annotations');
    const seenAnn = new Set<string>();
    input['annotations'].forEach((raw, i) => {
      const p = `annotations[${i}]`;
      if (!isPlainObject(raw)) fail('invalid-option', 'Expected an annotation object', p);
      checkUnknownKeys(raw, ANN_KEYS, 'annotation option', p);
      const id = checkString(raw['id'], `${p}.id`);
      if (seenAnn.has(id)) fail('duplicate-id', `Duplicate annotation id '${id}'`, `${p}.id`);
      seenAnn.add(id);
      if (raw['type'] !== 'line') {
        fail(
          'unknown-type',
          unknownMessage('annotation type', String(raw['type']), ['line']),
          `${p}.type`,
        );
      }
      annotations.push({
        id,
        type: 'line',
        axis: checkAxisRef(raw['axis'], availableAxes, `${p}.axis`),
        value: checkNumber(raw['value'], `${p}.value`),
        ...(raw['label'] !== undefined && { label: checkString(raw['label'], `${p}.label`) }),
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
      if (!isPlainObject(raw['states'])) fail('invalid-option', 'Expected an object', sp);
      checkUnknownKeys(raw['states'], STATE_KEYS, 'state name', sp);
      const checked: Record<string, BarStyle> = {};
      for (const k of STATE_KEYS) {
        if (raw['states'][k] !== undefined) {
          checked[k] = checkStyle(raw['states'][k], `${sp}.${k}`, type);
        }
      }
      states = checked as NormalizedSeries['states'];
    }

    const rawAxis = raw['axis'];
    if (type !== 'pie' && isPlainObject(rawAxis)) {
      checkUnknownKeys(rawAxis, AXIS_BIND_KEYS, 'axis channel', joinPath(path, 'axis'));
    }
    const axis =
      type === 'pie'
        ? undefined
        : rawAxis === undefined
          ? { x: 'x', y: 'y' }
          : isPlainObject(rawAxis)
            ? {
                x:
                  rawAxis['x'] === undefined
                    ? 'x'
                    : checkAxisRef(rawAxis['x'], availableAxes, joinPath(path, 'axis.x')),
                y:
                  rawAxis['y'] === undefined
                    ? 'y'
                    : checkAxisRef(rawAxis['y'], availableAxes, joinPath(path, 'axis.y')),
              }
            : fail('invalid-option', 'Expected an axis binding object', joinPath(path, 'axis'));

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
        if (typeof raw['area'] === 'boolean') {
          area = { enabled: raw['area'] };
        } else if (isPlainObject(raw['area'])) {
          checkUnknownKeys(raw['area'], ['style'], 'area option', joinPath(path, 'area'));
          area = {
            enabled: true,
            ...(raw['area']['style'] !== undefined && {
              style: checkStyle(raw['area']['style'], joinPath(path, 'area.style'), 'graphic'),
            }),
          };
        } else {
          fail('invalid-option', 'Expected boolean or { style? }', joinPath(path, 'area'));
        }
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
      type === 'pie'
        ? {
            type: 'pie',
            encode: enc as { name: string; value: string; color?: string },
            ...(innerRadius !== undefined && { innerRadius }),
            ...(outerRadius !== undefined && { outerRadius }),
          }
        : type === 'bar'
          ? {
              type: 'bar',
              encode: enc as { x: string; y: string; color?: string },
              ...(orientation !== undefined && { orientation }),
              ...(stack !== undefined && { stack }),
              ...(stackMode !== undefined && { stackMode }),
            }
          : {
              type: 'line',
              encode: enc as { x: string; y: string; color?: string },
              ...(smooth !== undefined && { smooth }),
              ...(step !== undefined && { step }),
              ...(area?.enabled && { area: true }),
              ...(stack !== undefined && { stack }),
              ...(stackMode !== undefined && { stackMode }),
            };

    let source: NormalizedDataSource;
    let spec: SeriesSpec;

    if (rawEnc !== undefined) {
      if (!isPlainObject(rawEnc)) fail('invalid-option', 'Expected an encode object', encodePath);
      checkUnknownKeys(
        rawEnc,
        type === 'pie' ? PIE_ENCODE_KEYS : CART_ENCODE_KEYS,
        'encoding channel',
        encodePath,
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
        const seen = new Set<string | number>();
        rows.forEach((row, i) => {
          const v = row[dataKey];
          if (typeof v !== 'string' && !(typeof v === 'number' && Number.isFinite(v))) {
            fail(
              'invalid-option',
              `Key '${dataKey}' at row ${i} must be a string or finite number`,
              kp,
            );
          }
          if (seen.has(v)) fail('duplicate-id', `Duplicate dataKey '${String(v)}'`, kp);
          seen.add(v);
        });
      }
      source = { kind: 'records', rows, ...(dataKey !== undefined && { dataKey }) };

      const colorField =
        rawEnc['color'] === undefined
          ? undefined
          : checkString(rawEnc['color'], `${encodePath}.color`);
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
      const [k1, k2] = type === 'pie' ? (['name', 'value'] as const) : (['x', 'y'] as const);
      const f1 = checkString(rawEnc[k1], `${encodePath}.${k1}`);
      const f2 = checkString(rawEnc[k2], `${encodePath}.${k2}`);
      checkField(f1, keys, `${encodePath}.${k1}`);
      checkField(f2, keys, `${encodePath}.${k2}`);
      if (type === 'pie') rows.forEach((r, i) => checkNumber(r[f2], `${dataPath}[${i}].${f2}`, 0));
      spec = makeSpec({
        [k1]: f1,
        [k2]: f2,
        ...(colorField !== undefined && { color: colorField }),
      });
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
        source = { kind: 'numeric', values, ...(labels !== undefined && { labels }) };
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
      id,
      explicitId,
      name,
      type,
      color,
      style,
      states,
      axis,
      area,
      ...(decimation !== undefined && { decimation }),
      source,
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
  if (labels !== undefined && !pending.some((s) => s.source.kind === 'numeric')) {
    fail('invalid-option', "'labels' is only valid with positional numeric data", 'labels');
  }
  if (annotations.length > 0) {
    const boundAxes = new Set<string>();
    for (const s of pending) {
      if (s.axis) {
        boundAxes.add(s.axis.x);
        boundAxes.add(s.axis.y);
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
    if (s.stack !== undefined) {
      const m = s.stackMode ?? 'normal';
      const prev = stacks.get(s.stack);
      if (prev) {
        if (prev.x !== s.axis?.x || prev.y !== s.axis?.y || prev.orient !== s.orientation) {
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
        stacks.set(s.stack, { x: s.axis!.x, y: s.axis!.y, orient: s.orientation, mode: m });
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
        if (s.source.kind === 'numeric') s.source.values.forEach(rejectNegative);
        else if (s.source.kind === 'points')
          s.source.points.forEach((pt, i) => rejectNegative(pt[1], i));
        else if (s.source.kind === 'records') {
          s.source.rows.forEach((r, i) => {
            const v = r[vf];
            if (v !== null && v !== undefined) {
              checkNumber(v, joinPath(s.path, `data[${i}].${vf}`), 0);
            }
          });
        }
      }
    } else if (s.type === 'bar') {
      const key = `${s.orientation}:${s.axis!.x}:${s.axis!.y}`;
      barGroups.set(key, (barGroups.get(key) ?? 0) + 1);
    }
  }

  const series = pending.map((s): NormalizedSeries => {
    const spec =
      s.spec.type === 'bar' &&
      s.stack === undefined &&
      (barGroups.get(`${s.orientation}:${s.axis!.x}:${s.axis!.y}`) ?? 0) > 1
        ? { ...s.spec, grouped: true }
        : s.spec;
    return {
      id: s.id,
      explicitId: s.explicitId,
      ...(s.name !== undefined && { name: s.name }),
      type: s.type,
      ...(s.color !== undefined && { color: s.color }),
      ...(s.style !== undefined && { style: s.style }),
      ...(s.states !== undefined && { states: s.states }),
      ...(s.axis !== undefined && { axis: s.axis }),
      ...(s.area !== undefined && { area: s.area }),
      ...(s.decimation !== undefined && { decimation: s.decimation }),
      source: s.source,
      spec,
      composition: compose(spec),
    };
  }) as unknown as readonly [NormalizedSeries, ...NormalizedSeries[]];

  return {
    mode,
    ...(title !== undefined && { title }),
    ...(subtitle !== undefined && { subtitle }),
    ...(locale !== undefined && { locale }),
    axes,
    legend,
    tooltip,
    theme,
    ...(palette !== undefined && { palette }),
    animation: normalizeAnimation(input['animation']),
    responsive,
    aria,
    zoom,
    interaction,
    annotations,
    series,
  };
}
