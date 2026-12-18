import { parseColor } from '../theme/parse-color.js';
import type { Easing } from '../api/ordinate-api.js';
import type { NormalizedAnimation } from '../normalize/types.js';
import type {
  ArcNode,
  CircleNode,
  CornerRadii,
  GroupNode,
  PathNode,
  RectNode,
  Scene,
  SceneNode,
  SceneStyle,
} from '../scene/types.js';

/** Physical baseline origin for a compiled series, used to anchor enter/exit transitions. */
export interface SeriesOrigin {
  readonly horiz: boolean;
  readonly basePx: number;
}

export interface ResolvedPhase {
  readonly duration: number;
  readonly delay: number;
  readonly easing: Easing;
}

export type FrameRequestFn = (cb: (timestamp: number) => void) => () => void;

const clamp01 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const roundPath = (v: number) => Math.round(v * 1000) / 1000;

/** Evaluates any of the 7 v0.4 contract easing curves on `t` clamped to `[0, 1]`. */
export function evaluateEasing(name: Easing, t: number): number {
  const u = clamp01(t);
  switch (name) {
    case 'linear':
      return u;
    case 'quadIn':
      return u * u;
    case 'quadOut':
      return 1 - (1 - u) * (1 - u);
    case 'quadInOut':
      return u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
    case 'cubicIn':
      return u * u * u;
    case 'cubicOut':
      return 1 - (1 - u) ** 3;
    case 'cubicInOut':
      return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
  }
}

/** Whether animation should run given the normalized config and OS reduced-motion preference. */
export function shouldAnimate(config: NormalizedAnimation, systemReducedMotion: boolean): boolean {
  return (
    config.enabled &&
    config.reducedMotion !== 'always' &&
    (config.reducedMotion !== 'system' || !systemReducedMotion)
  );
}

function resolvePhase(
  config: NormalizedAnimation,
  kind: 'enter' | 'update' | 'exit',
): ResolvedPhase {
  const phase = config[kind];
  return {
    duration: phase?.duration ?? config.duration,
    delay: phase?.delay ?? 0,
    easing: phase?.easing ?? config.easing,
  };
}

function phaseProgress(elapsedMs: number, phase: ResolvedPhase, extraDelay = 0): number {
  const delay = phase.delay + extraDelay;
  if (elapsedMs < delay) return 0;
  if (phase.duration <= 0) return 1;
  return evaluateEasing(phase.easing, (elapsedMs - delay) / phase.duration);
}

/** Linearly interpolates hex/rgb/rgba colors; snaps cleanly for other valid CSS color syntaxes. */
export function interpolateColor(a: string, b: string, t: number): string {
  if (a === b || t <= 0) return a;
  if (t >= 1) return b;
  const pa = parseColor(a);
  const pb = parseColor(b);
  if (!pa || !pb) return t < 0.5 ? a : b;
  const channel = (i: 0 | 1 | 2) => Math.round(lerp(Number(pa[i]), Number(pb[i]), t));
  const rgb = `${channel(0)}, ${channel(1)}, ${channel(2)}`;
  const alpha = lerp(pa[3], pb[3], t);
  return alpha >= 0.9995 ? `rgb(${rgb})` : `rgba(${rgb}, ${roundPath(clamp01(alpha))})`;
}

const TOKEN_RE = /[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;

interface CompiledPathMorph {
  readonly commands: readonly string[];
  readonly from: readonly number[];
  readonly to: readonly number[];
}

// Numeric baselines need only the destination tokens. Capture the flattened
// ordinates during parsing, without an extra flag array or a second scan.
function parsePathTokens(d: string, base?: number) {
  const tokens = d.match(TOKEN_RE);
  if (!tokens) return null;
  const commands: string[] = [];
  const values: number[] = [];
  const flat = base === undefined ? undefined : ([] as number[]);
  let pending = '';
  let coordIdx = 0;
  for (const tok of tokens) {
    if (/^[A-Za-z]$/.test(tok)) {
      if (flat && !/^[MLCZ]$/i.test(tok)) return null;
      coordIdx = 0;
      pending = pending ? `${pending} ${tok}` : values.length ? ` ${tok}` : tok;
    } else {
      const num = Number(tok);
      if (!Number.isFinite(num)) return null;
      commands.push(pending ? `${pending} ` : values.length ? ' ' : '');
      values.push(num);
      flat?.push(coordIdx++ % 2 ? base! : num);
      pending = '';
    }
  }
  commands.push(pending ? (values.length ? ` ${pending}` : pending) : '');
  return { commands, values, flat };
}

function compilePathMorph(fromD: string | number, toD: string): CompiledPathMorph | null {
  const dest = parsePathTokens(toD, typeof fromD === 'number' ? roundPath(fromD) : undefined);
  if (!dest) return null;
  const { commands, values } = dest;
  let source = dest.flat;
  if (typeof fromD === 'string') {
    const prev = parsePathTokens(fromD);
    // Each coordinate has a preceding command slot, plus one trailing slot.
    if (
      !prev ||
      prev.values.length !== values.length ||
      commands.some((c, i) => c !== prev.commands[i])
    )
      return null;
    source = prev.values;
  }
  return { commands, from: source!, to: values };
}

function evalPathMorph(morph: CompiledPathMorph, t: number): string {
  const { commands, from, to } = morph;
  let out = commands[0]!;
  for (let i = 0; i < from.length; i++) {
    const a = from[i]!;
    out += roundPath(lerp(a, to[i]!, t)) + commands[i + 1]!;
  }
  return out;
}

/** Morphs two SVG paths when they share the exact same command skeleton, else returns `null`. */
export function interpolatePathD(d0: string, d1: string, t: number): string | null {
  if (d0 === d1) return d1;
  if (t <= 0) return d0;
  if (t >= 1) return d1;
  const morph = compilePathMorph(d0, d1);
  return morph ? evalPathMorph(morph, t) : null;
}

function corner(radii: CornerRadii | undefined, i: number): number {
  return typeof radii === 'number' ? radii : (radii?.[i] ?? 0);
}

function lerpRadii(
  a: CornerRadii | undefined,
  b: CornerRadii | undefined,
  t: number,
): CornerRadii | undefined {
  if (a === undefined && b === undefined) return undefined;
  if (t <= 0) return a;
  if (t >= 1) return b;
  const radii: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < radii.length; i++) radii[i] = lerp(corner(a, i), corner(b, i), t);
  return radii.every((r) => r === radii[0]) ? radii[0] || undefined : radii;
}

function lerpStyle(
  a: SceneStyle | undefined,
  b: SceneStyle | undefined,
  t: number,
  opacityScale = 1,
): SceneStyle | undefined {
  if (!a && !b && opacityScale === 1) return undefined;
  const op = lerp(a?.opacity ?? 1, b?.opacity ?? 1, t) * opacityScale;
  const style: { -readonly [K in keyof SceneStyle]: SceneStyle[K] } = {};
  for (const key of ['fill', 'stroke'] as const) {
    const from = a?.[key],
      to = b?.[key];
    const color = from && to ? interpolateColor(from, to, t) : (to ?? from);
    if (color !== undefined) style[key] = color;
  }
  const strokeWidth =
    a?.strokeWidth !== undefined && b?.strokeWidth !== undefined
      ? lerp(a.strokeWidth, b.strokeWidth, t)
      : (b?.strokeWidth ?? a?.strokeWidth);
  const lineDash = b?.lineDash ?? a?.lineDash;
  if (strokeWidth !== undefined) style.strokeWidth = strokeWidth;
  if (op !== 1) style.opacity = clamp01(op);
  if (lineDash !== undefined) style.lineDash = lineDash;
  return style;
}

function withOpacity(style: SceneStyle | undefined, factor: number): SceneStyle {
  const base = style?.opacity ?? 1;
  return { ...style, opacity: clamp01(base * factor) };
}

// Grow or shrink only the value dimension, anchored to the baseline edge.
function scaleRect(rect: RectNode, origin: SeriesOrigin | undefined, p: number, exiting = false) {
  const scale = (start: number, end: number) =>
    exiting ? lerp(end, start, p) : lerp(start, end, p);
  if (origin?.horiz) {
    const end = rect.x + rect.width;
    return {
      ...rect,
      x: end <= origin.basePx + 0.5 ? scale(end, rect.x) : rect.x,
      width: scale(0, rect.width),
    };
  }
  const negative = origin !== undefined && rect.y >= origin.basePx - 0.5;
  return {
    ...rect,
    y: negative ? rect.y : scale(rect.y + rect.height, rect.y),
    height: scale(0, rect.height),
  };
}

function enterNode(
  node: SceneNode,
  p: number,
  origin: SeriesOrigin | undefined,
  initialMount: boolean,
  morph: CompiledPathMorph | null,
): SceneNode {
  if (p >= 1) return node;
  switch (node.kind) {
    case 'rect': {
      const rect = scaleRect(node, origin, p);
      if (p === 0 && node.style?.stroke !== undefined) rect.style = withOpacity(node.style, 0);
      return rect;
    }
    case 'circle':
      return {
        ...node,
        cy: lerp(origin && !origin.horiz ? origin.basePx : node.cy, node.cy, p),
        r: node.r * p,
        style: withOpacity(node.style, p),
      };
    case 'arc':
      return {
        ...node,
        startAngle: initialMount ? node.startAngle * p : node.startAngle,
        endAngle: initialMount ? node.endAngle * p : lerp(node.startAngle, node.endAngle, p),
      };
    case 'path':
      if (morph)
        return {
          ...node,
          d: evalPathMorph(morph, p),
          segments: undefined,
          style: withOpacity(node.style, Math.min(1, p * 1.4)),
        };
  }
  return { ...node, style: withOpacity(node.style, p) };
}

function exitNode(node: SceneNode, p: number, origin: SeriesOrigin | undefined): SceneNode {
  const clean = { ...node, style: withOpacity(node.style, 1 - p) };
  delete clean.ref;
  switch (clean.kind) {
    case 'rect':
      return scaleRect(clean, origin, p, true);
    case 'circle':
      clean.r *= 1 - p;
      break;
    case 'arc':
      clean.endAngle = lerp(clean.endAngle, clean.startAngle, p);
      break;
  }
  return clean;
}

function updateNode(
  from: SceneNode,
  to: SceneNode,
  p: number,
  morph: CompiledPathMorph | null,
): SceneNode {
  if (p >= 1 || from.kind !== to.kind) return to;
  const node = { ...to };
  let opacity = 1;
  switch (node.kind) {
    case 'rect': {
      const f = from as RectNode;
      node.x = lerp(f.x, node.x, p);
      node.y = lerp(f.y, node.y, p);
      node.width = lerp(f.width, node.width, p);
      node.height = lerp(f.height, node.height, p);
      const radius = lerpRadii(f.radius, node.radius, p);
      if (radius === undefined) delete node.radius;
      else node.radius = radius;
      break;
    }
    case 'circle':
    case 'arc': {
      const f = from as CircleNode | ArcNode;
      node.cx = lerp(f.cx, node.cx, p);
      node.cy = lerp(f.cy, node.cy, p);
      if (node.kind === 'circle') {
        node.r = lerp((f as CircleNode).r, node.r, p);
      } else {
        const arc = f as ArcNode;
        node.innerRadius = lerp(arc.innerRadius, node.innerRadius, p);
        node.outerRadius = lerp(arc.outerRadius, node.outerRadius, p);
        if (arc.cornerRadius || node.cornerRadius)
          node.cornerRadius = lerp(arc.cornerRadius ?? 0, node.cornerRadius ?? 0, p);
        node.startAngle = lerp(arc.startAngle, node.startAngle, p);
        node.endAngle = lerp(arc.endAngle, node.endAngle, p);
      }
      break;
    }
    case 'path': {
      const { d } = from as PathNode;
      const path = d === node.d ? d : p <= 0 ? d : morph ? evalPathMorph(morph, p) : null;
      node.d = path ?? node.d;
      node.segments = undefined;
      if (!path) opacity = p;
    }
  }
  const style = lerpStyle(from.style, to.style, p, opacity);
  if (style) node.style = style;
  return node;
}

function seriesIdFromGroup(id: string | undefined): string | null {
  return id?.startsWith('series-') ? id.slice(7) : null;
}

// In-place updates keep paint order. Compare identities directly so dense
// transitions need no string keys, map or duplicate chains in this case.
function sameMark(node: SceneNode, other: SceneNode): boolean {
  if (node.kind !== other.kind) return false;
  const a = node.ref,
    b = other.ref;
  if (!a || !b) return !a && !b && !!node.id && node.id === other.id;
  return (
    a.seriesId === b.seriesId &&
    a.key === b.key &&
    (a.key !== undefined || a.dataIndex === b.dataIndex)
  );
}

// Duration and rendering must consume duplicate keys in the same order.
function previousMarks(group: GroupNode) {
  // Link duplicate keys by index. One typed array replaces a queue per
  // key and the set of matched nodes, preserving source order for exits.
  const { children } = group;
  // Keep raw keys (including 0 and '') distinct from indices and node IDs.
  const buckets = new Map<string, Map<string | number, number>>();
  function headsFor({ kind, ref }: SceneNode) {
    const id = kind + (ref ? (ref.key === undefined ? ':r' : ':k') + ref.seriesId : '');
    let heads = buckets.get(id);
    if (!heads) {
      heads = new Map();
      buckets.set(id, heads);
    }
    return heads;
  }
  function keyOf({ ref, id }: SceneNode) {
    return ref ? (ref.key ?? ref.dataIndex) : id || undefined;
  }
  const next = new Int32Array(children.length);
  const matched = -2;
  for (let i = children.length - 1; i >= 0; i--) {
    const node = children[i]!;
    const key = keyOf(node);
    if (key === undefined) continue;
    const heads = headsFor(node);
    next[i] = heads.get(key) ?? -1;
    heads.set(key, i);
  }
  return {
    take(node: SceneNode) {
      const key = keyOf(node);
      if (key === undefined) return;
      const heads = headsFor(node);
      const i = heads.get(key) ?? -1;
      if (i < 0) return;
      heads.set(key, next[i]!);
      next[i] = matched;
      return children[i];
    },
    exits: () => children.filter((_, i) => next[i] !== matched),
  };
}

interface PlannedMark {
  readonly from: SceneNode | undefined;
  readonly to: SceneNode;
  readonly delay: number;
  readonly morph: CompiledPathMorph | null;
}

type RootSlot =
  | SceneNode
  | {
      readonly to: GroupNode;
      readonly origin: SeriesOrigin | undefined;
      readonly marks: readonly PlannedMark[];
      readonly exiting: readonly SceneNode[];
    };

function indexSeriesGroups(scene: Scene | null): Map<string, GroupNode> {
  const out = new Map<string, GroupNode>();
  for (const c of scene?.root.children ?? []) {
    if (c.kind === 'group' && seriesIdFromGroup(c.id)) out.set(c.id!, c);
  }
  return out;
}

function buildTransitionPlan(
  from: Scene | null,
  to: Scene,
  config: NormalizedAnimation,
  origins?: ReadonlyMap<string, SeriesOrigin>,
  prevOrigins?: ReadonlyMap<string, SeriesOrigin>,
  compileDetails = true,
): { readonly totalMs: number; eval(elapsedMs: number): Scene } {
  const enter = resolvePhase(config, 'enter');
  const update = resolvePhase(config, 'update');
  const exit = resolvePhase(config, 'exit');
  const stagger = config.stagger ?? 0;
  const initialMount = from === null;
  const prevSeries = indexSeriesGroups(from);
  let totalMs = from && from.background !== to.background ? update.delay + update.duration : 0;

  const slots: RootSlot[] = [];
  const seenSeries = new Set<string>();
  let exitInsert = -1;

  for (const node of to.root.children) {
    if (node.kind === 'group' && node.id === 'legend' && exitInsert < 0) exitInsert = slots.length;
    const sid = node.kind === 'group' ? seriesIdFromGroup(node.id) : null;
    if (sid !== null) {
      const group = node as GroupNode;
      const prev = prevSeries.get(group.id!);
      seenSeries.add(group.id!);
      const origin = origins?.get(sid);
      const ordered =
        prev &&
        prev.children.length === group.children.length &&
        group.children.every((child, i) => sameMark(child, prev.children[i]!));
      const previous = prev && !ordered ? previousMarks(prev) : undefined;
      const marks: PlannedMark[] = [];
      let matchedCount = 0;
      let enteringMarks = 0;
      for (let i = 0; i < group.children.length; i++) {
        const child = group.children[i]!;
        const prior = ordered ? prev.children[i] : previous?.take(child);
        if (prior) matchedCount++;
        const delay = !prior && child.ref ? enteringMarks++ * stagger : 0;
        if (!compileDetails) continue;
        let morph: CompiledPathMorph | null = null;
        if (child.kind === 'path') {
          const start =
            prior?.kind === 'path' ? prior.d : origin && !origin.horiz ? origin.basePx : undefined;
          if (start !== undefined && start !== child.d) morph = compilePathMorph(start, child.d);
        }
        marks.push({ from: prior, to: child, delay, morph });
      }
      const hasExits = prev && matchedCount < prev.children.length;
      if (matchedCount < group.children.length) {
        totalMs = Math.max(
          totalMs,
          enter.delay + Math.max(0, enteringMarks - 1) * stagger + enter.duration,
        );
      }
      if (matchedCount > 0) totalMs = Math.max(totalMs, update.delay + update.duration);
      if (hasExits) {
        totalMs = Math.max(totalMs, exit.delay + exit.duration);
      }
      if (compileDetails)
        slots.push({ to: group, origin, marks, exiting: hasExits ? previous!.exits() : [] });
    } else if (compileDetails) {
      slots.push(node);
    }
  }

  const exitGroups: Array<{ group: GroupNode; origin: SeriesOrigin | undefined }> = [];
  for (const [id, group] of prevSeries) {
    if (seenSeries.has(id)) continue;
    totalMs = Math.max(totalMs, exit.delay + exit.duration);
    if (compileDetails && group.children.length > 0) {
      const sid = seriesIdFromGroup(id)!;
      exitGroups.push({ group, origin: prevOrigins?.get(sid) ?? origins?.get(sid) });
    }
  }
  if (exitInsert < 0) exitInsert = slots.length;

  return {
    totalMs,
    eval(elapsedMs: number): Scene {
      const up = phaseProgress(elapsedMs, update);
      const ep = phaseProgress(elapsedMs, exit);
      const showExit = ep < 1 && exitGroups.length > 0;
      const children: SceneNode[] = [];
      const pushExits = () => {
        for (const eg of exitGroups) {
          children.push({
            kind: 'group',
            children: eg.group.children.map((ch) => exitNode(ch, ep, eg.origin)),
            ...(eg.group.clip && { clip: eg.group.clip }),
          });
        }
      };
      for (let i = 0; i < slots.length; i++) {
        if (showExit && i === exitInsert) pushExits();
        const slot = slots[i]!;
        if ('kind' in slot) {
          children.push(slot);
          continue;
        }
        const kids = slot.marks.map((m) =>
          m.from
            ? updateNode(m.from, m.to, up, m.morph)
            : enterNode(
                m.to,
                phaseProgress(elapsedMs, enter, m.delay),
                slot.origin,
                initialMount,
                m.morph,
              ),
        );
        if (ep < 1) for (const ex of slot.exiting) kids.push(exitNode(ex, ep, slot.origin));
        children.push({ ...slot.to, children: kids });
      }
      if (showExit && exitInsert >= slots.length) pushExits();
      const background =
        from?.background !== undefined && to.background !== undefined
          ? interpolateColor(from.background, to.background, up)
          : to.background;
      return {
        width: to.width,
        height: to.height,
        ...(background !== undefined && { background }),
        root: { kind: 'group', children },
      };
    },
  };
}

/** Computes total transition duration (ms) across enter, update, exit, and per-series stagger. */
export function computeTransitionDuration(
  from: Scene | null,
  to: Scene,
  config: NormalizedAnimation,
): number {
  return buildTransitionPlan(from, to, config, undefined, undefined, false).totalMs;
}

/**
 * Pure, DOM-free Scene IR reconciler: interpolates between `from` (`null` on initial enter)
 * and `to` at `elapsedMs` using per-phase easing, delay, and per-series mark stagger.
 */
export function reconcileScene(
  from: Scene | null,
  to: Scene,
  elapsedMs: number,
  config: NormalizedAnimation,
  origins?: ReadonlyMap<string, SeriesOrigin>,
  prevOrigins?: ReadonlyMap<string, SeriesOrigin>,
): Scene {
  return buildTransitionPlan(from, to, config, origins, prevOrigins).eval(elapsedMs);
}

export interface AnimatorOptions {
  readonly requestFrame: FrameRequestFn;
  readonly now: () => number;
  readonly onFrame: (scene: Scene) => void;
}

export interface Animator {
  readonly active: boolean;
  readonly currentScene: Scene | null;
  start(
    target: Scene,
    config: NormalizedAnimation,
    origins?: ReadonlyMap<string, SeriesOrigin>,
    immediate?: boolean,
  ): void;
  cancel(): void;
  reset(): void;
}

/** Stateful, DOM-free animation driver with mid-flight retargeting and deterministic clock hooks. */
export function createAnimator(options: AnimatorOptions): Animator {
  let cancelPending: (() => void) | null = null;
  let active = false;
  let currentScene: Scene | null = null;
  let currentOrigins: ReadonlyMap<string, SeriesOrigin> | undefined;

  const stop = (): void => {
    cancelPending?.();
    cancelPending = null;
    active = false;
  };

  return {
    get active() {
      return active;
    },
    get currentScene() {
      return currentScene;
    },
    start(target, config, origins, immediate = false) {
      const from = currentScene;
      const prevOrigins = currentOrigins;
      stop();
      currentOrigins = origins;

      if (immediate) {
        currentScene = target;
        options.onFrame(target);
        return;
      }

      const plan = buildTransitionPlan(from, target, config, origins, prevOrigins);
      if (plan.totalMs <= 0) {
        currentScene = target;
        options.onFrame(target);
        return;
      }

      const startTime = options.now();
      active = true;

      const step = (ts: number): void => {
        cancelPending = null;
        if (!active) return;
        const elapsed = Math.max(0, ts - startTime);
        if (elapsed >= plan.totalMs) {
          active = false;
          currentScene = target;
          options.onFrame(target);
          return;
        }
        currentScene = plan.eval(elapsed);
        options.onFrame(currentScene);
        cancelPending = options.requestFrame(step);
      };

      step(startTime);
    },
    cancel: stop,
    reset() {
      stop();
      currentScene = null;
      currentOrigins = undefined;
    },
  };
}
