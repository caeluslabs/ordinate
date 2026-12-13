import { arcCorner } from './arc-corner.js';
import { normalizeCornerRadii } from './corner-radii.js';
import type { ArcNode, CircleNode, RectNode, Scene, SceneNode, SceneStyle } from './types.js';

export { normalizeCornerRadii } from './corner-radii.js';

/** Deterministic number formatting so output is stable across runs and platforms. */
const n = (value: number): string => String(Math.round(value * 1000) / 1000);

export function markerPath({ cx: x, cy: y, r, shape }: CircleNode): string {
  return shape === 'diamond'
    ? `M${n(x)} ${n(y - r)}L${n(x + r)} ${n(y)}L${n(x)} ${n(y + r)}L${n(x - r)} ${n(y)}Z`
    : `M${n(x - r)} ${n(y - r)}H${n(x + r)}V${n(y + r)}H${n(x - r)}Z`;
}

const escapeXml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function styleAttrs(style: SceneStyle | undefined, shape: boolean): string {
  const parts: string[] = [];
  const fill = style?.fill ?? (shape ? 'none' : undefined);
  if (fill !== undefined) parts.push(`fill="${escapeXml(fill)}"`);
  if (style?.stroke !== undefined) parts.push(`stroke="${escapeXml(style.stroke)}"`);
  if (style?.strokeWidth !== undefined) parts.push(`stroke-width="${n(style.strokeWidth)}"`);
  if (style?.opacity !== undefined) parts.push(`opacity="${n(style.opacity)}"`);
  if (style?.lineDash !== undefined && style.lineDash.length > 0) {
    parts.push(`stroke-dasharray="${style.lineDash.map(n).join(' ')}"`);
  }
  return parts.length > 0 ? ' ' + parts.join(' ') : '';
}

/** Path data for a pie/donut/radial-bar segment. */
export function arcPath(arc: ArcNode): string {
  const { cx, cy, innerRadius: r0, outerRadius: r1 } = arc;
  const sweep = arc.endAngle - arc.startAngle;
  const point = (r: number, angle: number): string =>
    `${n(cx + r * Math.sin(angle))} ${n(cy - r * Math.cos(angle))}`;

  const arcTo = (r: number, large: number, forward: number, target: string): string =>
    `A ${n(r)} ${n(r)} 0 ${large} ${forward} ${target}`;
  if (Math.abs(sweep) >= Math.PI * 2 - 1e-9) {
    const circle = (r: number, flag: 0 | 1): string => {
      const top = `${n(cx)} ${n(cy - r)}`;
      const bottom = `${n(cx)} ${n(cy + r)}`;
      return `M ${top} ${arcTo(r, 1, flag, bottom)} ${arcTo(r, 1, flag, top)} Z`;
    };
    return r0 > 0 ? `${circle(r1, 1)} ${circle(r0, 0)}` : circle(r1, 1);
  }

  const forward = sweep >= 0 ? 1 : 0;
  const rim = (r: number, start: number, end: number, outer: boolean): string => {
    const corner = arc.cornerRadius && r > 0 ? arcCorner(arc, outer) : undefined;
    const offset = corner?.offset ?? 0;
    const delta = end >= start ? offset : -offset;
    const large = Math.abs(sweep) - 2 * offset > Math.PI ? 1 : 0;
    const curve = arcTo(r, large, outer ? forward : 1 - forward, point(r, end - delta));
    if (!corner?.radius) return `${point(r, start)} ${curve}`;
    const { radius, edge } = corner;
    const first = arcTo(radius, 0, forward, point(r, start + delta));
    const last = arcTo(radius, 0, forward, point(edge, end));
    return `${point(edge, start)} ${first} ${curve} ${last}`;
  };
  const outer = rim(r1, arc.startAngle, arc.endAngle, true);
  const inner = r0 > 0 ? rim(r0, arc.endAngle, arc.startAngle, false) : point(0, 0);
  return `M ${outer} L ${inner} Z`;
}

/** SVG path data for a rectangle with per-corner rounded radii `[tl, tr, br, bl]`. */
export function roundedRectPath(rect: RectNode): string {
  const { x, y, width: w, height: h } = rect;
  const [tl, tr, br, bl] = normalizeCornerRadii(rect.radius, w, h);
  const x1 = x + w;
  const y1 = y + h;
  const eps = 1e-4;
  const parts = [`M ${n(x + tl)} ${n(y)}`];
  const line = (px: number, py: number) => parts.push(`L ${n(px)} ${n(py)}`);
  const arc = (r: number, px: number, py: number) => {
    if (r > 0) parts.push(`A ${n(r)} ${n(r)} 0 0 1 ${n(px)} ${n(py)}`);
  };
  if (x1 - tr > x + tl + eps) line(x1 - tr, y);
  arc(tr, x1, y + tr);
  if (y1 - br > y + tr + eps) line(x1, y1 - br);
  arc(br, x1 - br, y1);
  if (x1 - br > x + bl + eps) line(x + bl, y1);
  arc(bl, x, y1 - bl);
  if (y1 - bl > y + tl + eps) line(x, y + tl);
  arc(tl, x + tl, y);
  parts.push('Z');
  return parts.join(' ');
}

const SVG_BASELINE = {
  alphabetic: 'alphabetic',
  middle: 'central',
  hanging: 'hanging',
} as const;

function renderNode(node: SceneNode): string {
  switch (node.kind) {
    case 'group': {
      const attrs = styleAttrs(node.style, false);
      const children = node.children.map(renderNode).join('');
      if (node.clip) {
        const { x, y, width, height } = node.clip;
        // A nested viewport clips in scene coordinates without document-global SVG IDs.
        return `<svg x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" viewBox="${n(x)} ${n(y)} ${n(width)} ${n(height)}" overflow="hidden"${attrs}>${children}</svg>`;
      }
      return `<g${attrs}>${children}</g>`;
    }
    case 'rect': {
      const [tl, tr, br, bl] = normalizeCornerRadii(node.radius, node.width, node.height);
      const uniform = tl === tr && tr === br && br === bl;
      if (!uniform) {
        return `<path d="${roundedRectPath(node)}"${styleAttrs(node.style, true)}/>`;
      }
      const radius = tl > 0 ? ` rx="${n(tl)}"` : '';
      return `<rect x="${n(node.x)}" y="${n(node.y)}" width="${n(node.width)}" height="${n(node.height)}"${radius}${styleAttrs(node.style, true)}/>`;
    }
    case 'circle':
      if (node.shape && node.shape !== 'circle')
        return `<path d="${markerPath(node)}"${styleAttrs(node.style, true)}/>`;
      return `<circle cx="${n(node.cx)}" cy="${n(node.cy)}" r="${n(node.r)}"${styleAttrs(node.style, true)}/>`;
    case 'path': {
      const fillRule = node.style?.fill !== undefined ? ' fill-rule="evenodd"' : '';
      return `<path d="${escapeXml(node.d)}"${fillRule}${styleAttrs(node.style, true)}/>`;
    }
    case 'arc':
      return `<path d="${arcPath(node)}" fill-rule="evenodd"${styleAttrs(node.style, true)}/>`;
    case 'text': {
      const extra: string[] = [];
      if (node.anchor) extra.push(`text-anchor="${node.anchor}"`);
      if (node.baseline) extra.push(`dominant-baseline="${SVG_BASELINE[node.baseline]}"`);
      if (node.fontSize !== undefined) extra.push(`font-size="${n(node.fontSize)}"`);
      if (node.fontFamily) extra.push(`font-family="${escapeXml(node.fontFamily)}"`);
      if (node.fontWeight !== undefined) extra.push(`font-weight="${node.fontWeight}"`);
      if (node.rotation !== undefined && Number.isFinite(node.rotation) && node.rotation !== 0) {
        const deg = (node.rotation * 180) / Math.PI;
        extra.push(`transform="rotate(${n(deg)} ${n(node.x)} ${n(node.y)})"`);
      }
      const more = extra.length > 0 ? ' ' + extra.join(' ') : '';
      return `<text x="${n(node.x)}" y="${n(node.y)}"${more}${styleAttrs(node.style, false)}>${escapeXml(node.text)}</text>`;
    }
  }
}

/** Replays the scene as vector SVG markup. Pure and deterministic: used for export and tests. */
export function toSvg(scene: Scene): string {
  const { width, height } = scene;
  const background =
    scene.background !== undefined
      ? `<rect width="${n(width)}" height="${n(height)}" fill="${escapeXml(scene.background)}"/>`
      : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}" height="${n(height)}" ` +
    `viewBox="0 0 ${n(width)} ${n(height)}">${background}${renderNode(scene.root)}</svg>`
  );
}
