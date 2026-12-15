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
const fmt = (v: number): string => String(Math.round(v * 1000) / 1000);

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
  return alpha >= 0.9995 ? `rgb(${rgb})` : `rgba(${rgb}, ${fmt(clamp01(alpha))})`;
}

const TOKEN_RE = /[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;

interface CompiledPathMorph {
  readonly commands: readonly string[];
  readonly from: Float64Array;
  readonly to: Float64Array;
}

function parsePathTokens(d: string): {
  commands: string[];
  values: number[];
  isY: boolean[];
  lettersOk: boolean;
} | null {
  const tokens = d.match(TOKEN_RE);
  if (!tokens) return null;
  const commands: string[] = [];
  const values: number[] = [];
  const isY: boolean[] = [];
  let pending = '';
  let coordIdx = 0;
  let lettersOk = true;

  for (const tok of tokens) {
    if (/^[A-Za-z]$/.test(tok)) {
      if (!/^[MLCZ]$/i.test(tok)) lettersOk = false;
      coordIdx = 0;
      pending = pending ? `${pending} ${tok}` : values.length ? ` ${tok}` : tok;
    } else {
      const num = Number(tok);
      if (!Number.isFinite(num)) return null;
      commands.push(pending ? `${pending} ` : values.length ? ' ' : '');
      values.push(num);
      isY.push(coordIdx++ % 2 === 1);
      pending = '';
    }
  }
  commands.push(pending ? (values.length ? ` ${pending}` : pending) : '');
  return { commands, values, isY, lettersOk };
}

function compilePathMorph(fromD: string | number, toD: string): CompiledPathMorph | null {
  const p1 = parsePathTokens(toD);
  if (!p1) return null;
  if (typeof fromD === 'number') {
    if (!p1.lettersOk) return null;
    const n = p1.values.length;
    const to = Float64Array.from(p1.values);
    const from = new Float64Array(n);
    const flatY = Math.round(fromD * 1000) / 1000;
    for (let i = 0; i < n; i++) from[i] = p1.isY[i] ? flatY : to[i]!;
    return { commands: p1.commands, from, to };
  }
  const p0 = parsePathTokens(fromD);
  if (!p0 || p0.values.length !== p1.values.length || p0.commands.length !== p1.commands.length) {
    return null;
  }
  for (let i = 0; i < p0.commands.length; i++) {
    if (p0.commands[i] !== p1.commands[i]) return null;
  }
  return {
    commands: p1.commands,
    from: Float64Array.from(p0.values),
    to: Float64Array.from(p1.values),
  };
}

function evalPathMorph(morph: CompiledPathMorph, t: number): string {
  const { commands, from, to } = morph;
  let out = commands[0]!;
  for (let i = 0; i < from.length; i++) {
    const a = from[i]!;
    out += Math.round((a + (to[i]! - a) * t) * 1000) / 1000 + commands[i + 1]!;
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
  const opA = a?.opacity ?? 1;
  const opB = b?.opacity ?? 1;
  const op = lerp(opA, opB, t) * opacityScale;
  const color = (key: 'fill' | 'stroke') => {
    const from = a?.[key];
    const to = b?.[key];
    return from && to ? interpolateColor(from, to, t) : (to ?? from);
  };
  const fill = color('fill');
  const stroke = color('stroke');
  const strokeWidth =
    a?.strokeWidth !== undefined && b?.strokeWidth !== undefined
      ? lerp(a.strokeWidth, b.strokeWidth, t)
      : (b?.strokeWidth ?? a?.strokeWidth);
  const lineDash = b?.lineDash ?? a?.lineDash;
  return {
    ...(fill !== undefined && { fill }),
    ...(stroke !== undefined && { stroke }),
    ...(strokeWidth !== undefined && { strokeWidth }),
    ...(op !== 1 && { opacity: clamp01(op) }),
    ...(lineDash !== undefined && { lineDash }),
  };
}

function withOpacity(style: SceneStyle | undefined, factor: number): SceneStyle {
  const base = style?.opacity ?? 1;
  return { ...style, opacity: clamp01(base * factor) };
}

function collapsedRect(rect: RectNode, origin: SeriesOrigin | undefined): RectNode {
  if (origin?.horiz) {
    const neg = rect.x + rect.width <= origin.basePx + 0.5;
    return { ...rect, x: neg ? rect.x + rect.width : rect.x, width: 0 };
  }
  const neg = origin !== undefined && rect.y >= origin.basePx - 0.5;
  return { ...rect, y: neg ? rect.y : rect.y + rect.height, height: 0 };
}

function interpolateRect(from: RectNode, to: RectNode, p: number) {
  return {
    x: lerp(from.x, to.x, p),
    y: lerp(from.y, to.y, p),
    width: lerp(from.width, to.width, p),
    height: lerp(from.height, to.height, p),
  };
}

function enterNode(
  node: SceneNode,
  p: number,
  origin: SeriesOrigin | undefined,
  initialMount: boolean,
  preMorph?: CompiledPathMorph | null,
): SceneNode {
  if (p >= 1) return node;
  switch (node.kind) {
    case 'rect':
      return {
        ...node,
        ...interpolateRect(collapsedRect(node, origin), node, p),
        ...(p === 0 && node.style?.stroke !== undefined && { style: withOpacity(node.style, 0) }),
      };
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
      if (origin && !origin.horiz) {
        const morph = preMorph !== undefined ? preMorph : compilePathMorph(origin.basePx, node.d);
        if (morph) {
          return {
            ...node,
            d: evalPathMorph(morph, p),
            style: withOpacity(node.style, Math.min(1, p * 1.4)),
          };
        }
      }
  }
  return { ...node, style: withOpacity(node.style, p) };
}

function exitNode(node: SceneNode, p: number, origin: SeriesOrigin | undefined): SceneNode {
  const clean = { ...node, style: withOpacity(node.style, 1 - p) };
  delete clean.ref;
  switch (clean.kind) {
    case 'rect':
      return { ...clean, ...interpolateRect(clean, collapsedRect(clean, origin), p) };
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
  precomputedMorph?: CompiledPathMorph | null,
): SceneNode {
  if (p >= 1 || from.kind !== to.kind) return to;
  switch (to.kind) {
    case 'rect': {
      const f = from as RectNode;
      const radius = lerpRadii(f.radius, to.radius, p);
      const style = lerpStyle(f.style, to.style, p);
      return {
        kind: 'rect',
        ...(to.id !== undefined && { id: to.id }),
        ...(to.ref !== undefined && { ref: to.ref }),
        ...interpolateRect(f, to, p),
        ...(radius !== undefined && { radius }),
        ...(style !== undefined && { style }),
      };
    }
    case 'circle': {
      const f = from as CircleNode;
      const style = lerpStyle(f.style, to.style, p);
      return {
        ...to,
        cx: lerp(f.cx, to.cx, p),
        cy: lerp(f.cy, to.cy, p),
        r: lerp(f.r, to.r, p),
        ...(style !== undefined && { style }),
      };
    }
    case 'arc': {
      const f = from as ArcNode;
      const style = lerpStyle(f.style, to.style, p);
      return {
        ...to,
        cx: lerp(f.cx, to.cx, p),
        cy: lerp(f.cy, to.cy, p),
        innerRadius: lerp(f.innerRadius, to.innerRadius, p),
        outerRadius: lerp(f.outerRadius, to.outerRadius, p),
        ...((f.cornerRadius || to.cornerRadius) && {
          cornerRadius: lerp(f.cornerRadius ?? 0, to.cornerRadius ?? 0, p),
        }),
        startAngle: lerp(f.startAngle, to.startAngle, p),
        endAngle: lerp(f.endAngle, to.endAngle, p),
        ...(style !== undefined && { style }),
      };
    }
    case 'path': {
      const f = from as PathNode;
      let morphed: string | null;
      if (f.d === to.d || p >= 1) {
        morphed = to.d;
      } else if (p <= 0) {
        morphed = f.d;
      } else {
        const morph =
          precomputedMorph !== undefined ? precomputedMorph : compilePathMorph(f.d, to.d);
        morphed = morph ? evalPathMorph(morph, p) : null;
      }
      const style = lerpStyle(f.style, to.style, p, morphed ? 1 : p);
      return {
        ...to,
        d: morphed ?? to.d,
        ...(style !== undefined && { style }),
      };
    }
    case 'text':
    case 'group': {
      const style = lerpStyle(from.style, to.style, p);
      return { ...to, ...(style !== undefined && { style }) };
    }
  }
}

function markKey(node: SceneNode): string | null {
  if (node.ref) {
    if (node.ref.key !== undefined) {
      return `k:${node.ref.seriesId}:${typeof node.ref.key}:${String(node.ref.key)}:${node.kind}`;
    }
    return `r:${node.ref.seriesId}:${node.ref.dataIndex}:${node.kind}`;
  }
  if (node.id) return `i:${node.id}:${node.kind}`;
  return null;
}

function seriesIdFromGroup(id: string | undefined): string | null {
  return id?.startsWith('series-') ? id.slice(7) : null;
}

// Duration and rendering must consume duplicate keys in the same order.
function previousMarks(group: GroupNode | undefined) {
  const queues = new Map<string, { items: SceneNode[]; head: number }>();
  for (const child of group?.children ?? []) {
    const key = markKey(child);
    if (!key) continue;
    const queue = queues.get(key);
    if (queue) queue.items.push(child);
    else queues.set(key, { items: [child], head: 0 });
  }
  return (node: SceneNode): SceneNode | undefined => {
    const key = markKey(node);
    if (!key) return undefined;
    const queue = queues.get(key);
    if (!queue || queue.head >= queue.items.length) return undefined;
    return queue.items[queue.head++];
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
      seenSeries.add(group.id!);
      const prev = prevSeries.get(group.id!);
      const origin = origins?.get(sid);
      const takePrevious = previousMarks(prev);
      const matchedPrev = compileDetails && prev ? new Set<SceneNode>() : undefined;
      const marks: PlannedMark[] = [];
      let enterIdx = 0;
      let matchedCount = 0;
      let enteringMarks = 0;

      for (const child of group.children) {
        const prevChild = takePrevious(child);
        if (prevChild) {
          matchedPrev?.add(prevChild);
          matchedCount++;
          if (compileDetails) {
            const morph =
              prevChild.kind === 'path' && child.kind === 'path' && prevChild.d !== child.d
                ? compilePathMorph(prevChild.d, child.d)
                : null;
            marks.push({ from: prevChild, to: child, delay: 0, morph });
          }
        } else {
          if (child.ref) enteringMarks++;
          if (compileDetails) {
            const delay = child.ref ? enterIdx++ * stagger : 0;
            const morph =
              child.kind === 'path' && origin && !origin.horiz
                ? compilePathMorph(origin.basePx, child.d)
                : null;
            marks.push({ from: undefined, to: child, delay, morph });
          }
        }
      }

      const exiting: SceneNode[] = [];
      if (compileDetails && prev) {
        for (const c of prev.children) if (!matchedPrev!.has(c)) exiting.push(c);
      }
      if (matchedCount < group.children.length) {
        totalMs = Math.max(
          totalMs,
          enter.delay + Math.max(0, enteringMarks - 1) * stagger + enter.duration,
        );
      }
      if (matchedCount > 0) totalMs = Math.max(totalMs, update.delay + update.duration);
      if (prev && matchedCount < prev.children.length) {
        totalMs = Math.max(totalMs, exit.delay + exit.duration);
      }
      if (compileDetails) slots.push({ to: group, origin, marks, exiting });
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
      const ep = exit.duration + exit.delay > 0 ? phaseProgress(elapsedMs, exit) : 1;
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
