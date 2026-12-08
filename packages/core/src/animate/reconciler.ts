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
const fmt = (v: number): string => {
  const r = Math.round(v * 1000) / 1000;
  return String(Math.abs(r) < 1e-6 ? 0 : r);
};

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
  if (!config.enabled) return false;
  if (config.reducedMotion === 'always') return false;
  if (config.reducedMotion === 'system' && systemReducedMotion) return false;
  return true;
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

type Rgba = readonly [number, number, number, number];

function parseColor(color: string): Rgba | null {
  const s = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (hex?.[1]) {
    let h = hex[1];
    if (h.length === 3) h = `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, a];
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(
    s,
  );
  if (rgb) {
    return [
      Number(rgb[1]),
      Number(rgb[2]),
      Number(rgb[3]),
      rgb[4] === undefined ? 1 : Number(rgb[4]),
    ];
  }
  return null;
}

/** Linearly interpolates hex/rgb/rgba colors; snaps cleanly for other valid CSS color syntaxes. */
export function interpolateColor(a: string, b: string, t: number): string {
  if (a === b || t <= 0) return a;
  if (t >= 1) return b;
  const pa = parseColor(a);
  const pb = parseColor(b);
  if (!pa || !pb) return t < 0.5 ? a : b;
  const r = Math.round(lerp(pa[0], pb[0], t));
  const g = Math.round(lerp(pa[1], pb[1], t));
  const bl = Math.round(lerp(pa[2], pb[2], t));
  const al = lerp(pa[3], pb[3], t);
  if (al >= 0.9995) return `rgb(${r}, ${g}, ${bl})`;
  return `rgba(${r}, ${g}, ${bl}, ${fmt(clamp01(al))})`;
}

const TOKEN_RE = /[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;

/** Flattens every `(x, y)` pair's `y` coordinate in an `M`/`L`/`C`/`Z` path to `baseY`. */
function flattenPathY(d: string, baseY: number): string | null {
  const tokens = d.match(TOKEN_RE);
  if (!tokens) return null;
  const out: string[] = [];
  let coordIdx = 0;
  const baseStr = fmt(baseY);
  for (const tok of tokens) {
    if (/^[A-Za-z]$/.test(tok)) {
      const upper = tok.toUpperCase();
      if (upper !== 'M' && upper !== 'L' && upper !== 'C' && upper !== 'Z') return null;
      coordIdx = 0;
      out.push(tok);
    } else {
      out.push(coordIdx % 2 === 1 ? baseStr : tok);
      coordIdx++;
    }
  }
  return out.join(' ');
}

/** Morphs two SVG paths when they share the exact same command skeleton, else returns `null`. */
export function interpolatePathD(d0: string, d1: string, t: number): string | null {
  if (d0 === d1) return d1;
  if (t <= 0) return d0;
  if (t >= 1) return d1;
  const t0 = d0.match(TOKEN_RE);
  const t1 = d1.match(TOKEN_RE);
  if (!t0 || !t1 || t0.length !== t1.length) return null;
  const out = new Array<string>(t0.length);
  for (let i = 0; i < t0.length; i++) {
    const a = t0[i]!;
    const b = t1[i]!;
    if (/^[A-Za-z]$/.test(a) || /^[A-Za-z]$/.test(b)) {
      if (a !== b) return null;
      out[i] = b;
    } else {
      const na = Number(a);
      const nb = Number(b);
      if (!Number.isFinite(na) || !Number.isFinite(nb)) return null;
      out[i] = fmt(lerp(na, nb, t));
    }
  }
  return out.join(' ');
}

function toTuple(r: CornerRadii | undefined): readonly [number, number, number, number] {
  if (r === undefined) return [0, 0, 0, 0];
  return typeof r === 'number' ? [r, r, r, r] : r;
}

function lerpRadii(
  a: CornerRadii | undefined,
  b: CornerRadii | undefined,
  t: number,
): CornerRadii | undefined {
  if (a === undefined && b === undefined) return undefined;
  if (t <= 0) return a;
  if (t >= 1) return b;
  const [a0, a1, a2, a3] = toTuple(a);
  const [b0, b1, b2, b3] = toTuple(b);
  const r0 = lerp(a0, b0, t);
  const r1 = lerp(a1, b1, t);
  const r2 = lerp(a2, b2, t);
  const r3 = lerp(a3, b3, t);
  if (r0 === 0 && r1 === 0 && r2 === 0 && r3 === 0) return undefined;
  return r0 === r1 && r1 === r2 && r2 === r3 ? r0 : [r0, r1, r2, r3];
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
  const fill = a?.fill && b?.fill ? interpolateColor(a.fill, b.fill, t) : (b?.fill ?? a?.fill);
  const stroke =
    a?.stroke && b?.stroke ? interpolateColor(a.stroke, b.stroke, t) : (b?.stroke ?? a?.stroke);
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

function stripRef<T extends SceneNode>(node: T): T {
  if (!('ref' in node) || node.ref === undefined) return node;
  const copy = { ...node };
  delete (copy as { ref?: unknown }).ref;
  return copy;
}

function enterNode(
  node: SceneNode,
  p: number,
  origin: SeriesOrigin | undefined,
  initialMount: boolean,
): SceneNode {
  if (p >= 1) return node;
  switch (node.kind) {
    case 'rect': {
      const base = collapsedRect(node, origin);
      return {
        ...node,
        x: lerp(base.x, node.x, p),
        y: lerp(base.y, node.y, p),
        width: lerp(base.width, node.width, p),
        height: lerp(base.height, node.height, p),
        ...(p === 0 && node.style?.stroke !== undefined && { style: withOpacity(node.style, 0) }),
      };
    }
    case 'circle': {
      const startY = origin && !origin.horiz ? origin.basePx : node.cy;
      return {
        ...node,
        cy: lerp(startY, node.cy, p),
        r: node.r * p,
        style: withOpacity(node.style, p),
      };
    }
    case 'arc': {
      const startAngle = initialMount ? node.startAngle * p : node.startAngle;
      const endAngle = initialMount ? node.endAngle * p : lerp(node.startAngle, node.endAngle, p);
      return { ...node, startAngle, endAngle };
    }
    case 'path': {
      if (origin && !origin.horiz) {
        const flat = flattenPathY(node.d, origin.basePx);
        const morphed = flat ? interpolatePathD(flat, node.d, p) : null;
        if (morphed)
          return { ...node, d: morphed, style: withOpacity(node.style, Math.min(1, p * 1.4)) };
      }
      return { ...node, style: withOpacity(node.style, p) };
    }
    case 'text':
      return { ...node, style: withOpacity(node.style, p) };
    case 'group':
      return { ...node, style: withOpacity(node.style, p) };
  }
}

function exitNode(node: SceneNode, p: number, origin: SeriesOrigin | undefined): SceneNode | null {
  if (p >= 1) return null;
  const inv = 1 - p;
  const clean = stripRef(node);
  switch (clean.kind) {
    case 'rect': {
      const base = collapsedRect(clean, origin);
      return {
        ...clean,
        x: lerp(clean.x, base.x, p),
        y: lerp(clean.y, base.y, p),
        width: lerp(clean.width, base.width, p),
        height: lerp(clean.height, base.height, p),
        style: withOpacity(clean.style, inv),
      };
    }
    case 'circle':
      return { ...clean, r: clean.r * inv, style: withOpacity(clean.style, inv) };
    case 'arc':
      return {
        ...clean,
        endAngle: lerp(clean.endAngle, clean.startAngle, p),
        style: withOpacity(clean.style, inv),
      };
    case 'path':
    case 'text':
    case 'group':
      return { ...clean, style: withOpacity(clean.style, inv) };
  }
}

function updateNode(from: SceneNode, to: SceneNode, p: number): SceneNode {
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
        x: lerp(f.x, to.x, p),
        y: lerp(f.y, to.y, p),
        width: lerp(f.width, to.width, p),
        height: lerp(f.height, to.height, p),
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
        startAngle: lerp(f.startAngle, to.startAngle, p),
        endAngle: lerp(f.endAngle, to.endAngle, p),
        ...(style !== undefined && { style }),
      };
    }
    case 'path': {
      const f = from as PathNode;
      const morphed = interpolatePathD(f.d, to.d, p);
      const style = lerpStyle(f.style, to.style, p, morphed ? 1 : p);
      return {
        ...to,
        d: morphed ?? to.d,
        ...(style !== undefined && { style }),
      };
    }
    case 'text': {
      const style = lerpStyle(from.style, to.style, p);
      return { ...to, ...(style !== undefined && { style }) };
    }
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

function reconcileSeriesGroup(
  from: GroupNode | null,
  to: GroupNode,
  elapsedMs: number,
  enter: ResolvedPhase,
  update: ResolvedPhase,
  exit: ResolvedPhase,
  stagger: number,
  origin: SeriesOrigin | undefined,
  initialMount: boolean,
): GroupNode {
  const prevQueues = new Map<string, SceneNode[]>();
  const matchedPrev = new Set<SceneNode>();
  if (from) {
    for (const child of from.children) {
      const k = markKey(child);
      if (!k) continue;
      const q = prevQueues.get(k);
      if (q) q.push(child);
      else prevQueues.set(k, [child]);
    }
  }
  const children: SceneNode[] = [];
  let enterIdx = 0;

  for (const child of to.children) {
    const k = markKey(child);
    const q = k ? prevQueues.get(k) : undefined;
    const prev = q && q.length > 0 ? q.shift() : undefined;
    if (prev) {
      matchedPrev.add(prev);
      children.push(updateNode(prev, child, phaseProgress(elapsedMs, update)));
    } else {
      const extraDelay = child.ref ? enterIdx++ * stagger : 0;
      children.push(
        enterNode(child, phaseProgress(elapsedMs, enter, extraDelay), origin, initialMount),
      );
    }
  }

  if (from && exit.duration + exit.delay > 0) {
    const ep = phaseProgress(elapsedMs, exit);
    if (ep < 1) {
      for (const child of from.children) {
        if (matchedPrev.has(child)) continue;
        const out = exitNode(child, ep, origin);
        if (out) children.push(out);
      }
    }
  }

  return { ...to, children };
}

/** Computes total transition duration (ms) across enter, update, exit, and per-series stagger. */
export function computeTransitionDuration(
  from: Scene | null,
  to: Scene,
  config: NormalizedAnimation,
): number {
  const enter = resolvePhase(config, 'enter');
  const update = resolvePhase(config, 'update');
  const exit = resolvePhase(config, 'exit');
  const stagger = config.stagger ?? 0;
  let maxMs = 0;

  const prevSeries = new Map<string, GroupNode>();
  if (from) {
    for (const c of from.root.children) {
      if (c.kind === 'group' && seriesIdFromGroup(c.id)) prevSeries.set(c.id!, c);
    }
    if (from.background !== to.background) {
      maxMs = Math.max(maxMs, update.delay + update.duration);
    }
  }

  const seenSeries = new Set<string>();
  for (const node of to.root.children) {
    if (node.kind !== 'group' || !seriesIdFromGroup(node.id)) continue;
    seenSeries.add(node.id!);
    const prev = prevSeries.get(node.id!);
    const prevCounts = new Map<string, number>();
    if (prev) {
      for (const ch of prev.children) {
        const k = markKey(ch);
        if (k) prevCounts.set(k, (prevCounts.get(k) ?? 0) + 1);
      }
    }
    let enteringMarks = 0;
    let hasEntering = false;
    let hasUpdating = false;
    let matchedCount = 0;
    for (const ch of node.children) {
      const k = markKey(ch);
      const rem = k ? (prevCounts.get(k) ?? 0) : 0;
      if (k && rem > 0) {
        prevCounts.set(k, rem - 1);
        matchedCount++;
        hasUpdating = true;
      } else {
        hasEntering = true;
        if (ch.ref) enteringMarks++;
      }
    }
    if (hasEntering) {
      const stag = Math.max(0, enteringMarks - 1) * stagger;
      maxMs = Math.max(maxMs, enter.delay + stag + enter.duration);
    }
    if (hasUpdating) {
      maxMs = Math.max(maxMs, update.delay + update.duration);
    }
    if (prev && matchedCount < prev.children.length) {
      maxMs = Math.max(maxMs, exit.delay + exit.duration);
    }
  }

  for (const id of prevSeries.keys()) {
    if (!seenSeries.has(id)) {
      maxMs = Math.max(maxMs, exit.delay + exit.duration);
    }
  }

  return maxMs;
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
  const enter = resolvePhase(config, 'enter');
  const update = resolvePhase(config, 'update');
  const exit = resolvePhase(config, 'exit');
  const stagger = config.stagger ?? 0;
  const initialMount = from === null;

  const prevSeries = new Map<string, GroupNode>();
  if (from) {
    for (const c of from.root.children) {
      if (c.kind === 'group' && seriesIdFromGroup(c.id)) prevSeries.set(c.id!, c);
    }
  }

  const up = phaseProgress(elapsedMs, update);
  const ep = phaseProgress(elapsedMs, exit);
  const children: SceneNode[] = [];
  const exitingGroups: SceneNode[] = [];

  for (const [id, group] of prevSeries) {
    const stillPresent = to.root.children.some((n) => n.kind === 'group' && n.id === id);
    if (!stillPresent && ep < 1 && exit.duration + exit.delay > 0) {
      const sid = seriesIdFromGroup(id)!;
      const origin = prevOrigins?.get(sid) ?? origins?.get(sid);
      const exited = group.children
        .map((ch) => exitNode(ch, ep, origin))
        .filter((ch): ch is SceneNode => ch !== null);
      if (exited.length > 0) exitingGroups.push({ kind: 'group', children: exited });
    }
  }

  let placedExiting = false;
  for (const node of to.root.children) {
    if (node.kind === 'group' && node.id === 'legend' && !placedExiting && exitingGroups.length) {
      children.push(...exitingGroups);
      placedExiting = true;
    }
    if (node.kind === 'group') {
      const sid = seriesIdFromGroup(node.id);
      if (sid !== null) {
        children.push(
          reconcileSeriesGroup(
            prevSeries.get(node.id!) ?? null,
            node,
            elapsedMs,
            enter,
            update,
            exit,
            stagger,
            origins?.get(sid),
            initialMount,
          ),
        );
        continue;
      }
    }
    children.push(node);
  }
  if (!placedExiting && exitingGroups.length) children.push(...exitingGroups);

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

      const totalMs = computeTransitionDuration(from, target, config);
      if (totalMs <= 0) {
        currentScene = target;
        options.onFrame(target);
        return;
      }

      const startTime = options.now();
      active = true;
      currentScene = reconcileScene(from, target, 0, config, origins, prevOrigins);
      options.onFrame(currentScene);

      const step = (ts: number): void => {
        cancelPending = null;
        if (!active) return;
        const elapsed = Math.max(0, ts - startTime);
        if (elapsed >= totalMs) {
          active = false;
          currentScene = target;
          options.onFrame(target);
          return;
        }
        currentScene = reconcileScene(from, target, elapsed, config, origins, prevOrigins);
        options.onFrame(currentScene);
        cancelPending = options.requestFrame(step);
      };

      cancelPending = options.requestFrame(step);
    },
    cancel: stop,
    reset() {
      stop();
      currentScene = null;
      currentOrigins = undefined;
    },
  };
}
