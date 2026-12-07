import type { ArcNode, CornerRadii, RectNode, Scene, SceneNode, SceneStyle } from './types.js';

/** Deterministic number formatting so output is stable across runs and platforms. */
const n = (value: number): string => String(Math.round(value * 1000) / 1000);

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

  if (Math.abs(sweep) >= Math.PI * 2 - 1e-9) {
    const circle = (r: number, flag: 0 | 1): string =>
      `M ${n(cx)} ${n(cy - r)} A ${n(r)} ${n(r)} 0 1 ${flag} ${n(cx)} ${n(cy + r)} ` +
      `A ${n(r)} ${n(r)} 0 1 ${flag} ${n(cx)} ${n(cy - r)} Z`;
    return r0 > 0 ? `${circle(r1, 1)} ${circle(r0, 0)}` : circle(r1, 1);
  }

  const large = Math.abs(sweep) > Math.PI ? 1 : 0;
  const forward = sweep >= 0 ? 1 : 0;
  const outer = `M ${point(r1, arc.startAngle)} A ${n(r1)} ${n(r1)} 0 ${large} ${forward} ${point(r1, arc.endAngle)}`;
  if (r0 > 0) {
    return `${outer} L ${point(r0, arc.endAngle)} A ${n(r0)} ${n(r0)} 0 ${large} ${1 - forward} ${point(r0, arc.startAngle)} Z`;
  }
  return `${outer} L ${n(cx)} ${n(cy)} Z`;
}

/**
 * Clamps and normalizes uniform or per-corner `[tl, tr, br, bl]` radii against `(width, height)`
 * using CSS Backgrounds & Borders / Canvas 2D `roundRect` overlap scaling.
 */
export function normalizeCornerRadii(
  radius: CornerRadii | undefined,
  width: number,
  height: number,
): readonly [number, number, number, number] {
  if (radius === undefined || width <= 0 || height <= 0) return [0, 0, 0, 0];
  const [r0, r1, r2, r3] = typeof radius === 'number' ? [radius, radius, radius, radius] : radius;
  const tl = r0 > 0 ? r0 : 0;
  const tr = r1 > 0 ? r1 : 0;
  const br = r2 > 0 ? r2 : 0;
  const bl = r3 > 0 ? r3 : 0;
  if (tl === 0 && tr === 0 && br === 0 && bl === 0) return [0, 0, 0, 0];
  const scale = Math.min(
    1,
    tl + tr > 0 ? width / (tl + tr) : 1,
    bl + br > 0 ? width / (bl + br) : 1,
    tl + bl > 0 ? height / (tl + bl) : 1,
    tr + br > 0 ? height / (tr + br) : 1,
  );
  return [tl * scale, tr * scale, br * scale, bl * scale];
}

/** SVG path data for a rectangle with per-corner rounded radii `[tl, tr, br, bl]`. */
export function roundedRectPath(rect: RectNode): string {
  const { x, y, width: w, height: h } = rect;
  const [tl, tr, br, bl] = normalizeCornerRadii(rect.radius, w, h);
  const x1 = x + w;
  const y1 = y + h;
  const eps = 1e-4;
  const parts = [`M ${n(x + tl)} ${n(y)}`];
  if (x1 - tr > x + tl + eps) parts.push(`L ${n(x1 - tr)} ${n(y)}`);
  if (tr > 0) parts.push(`A ${n(tr)} ${n(tr)} 0 0 1 ${n(x1)} ${n(y + tr)}`);
  if (y1 - br > y + tr + eps) parts.push(`L ${n(x1)} ${n(y1 - br)}`);
  if (br > 0) parts.push(`A ${n(br)} ${n(br)} 0 0 1 ${n(x1 - br)} ${n(y1)}`);
  if (x1 - br > x + bl + eps) parts.push(`L ${n(x + bl)} ${n(y1)}`);
  if (bl > 0) parts.push(`A ${n(bl)} ${n(bl)} 0 0 1 ${n(x)} ${n(y1 - bl)}`);
  if (y1 - bl > y + tl + eps) parts.push(`L ${n(x)} ${n(y + tl)}`);
  if (tl > 0) parts.push(`A ${n(tl)} ${n(tl)} 0 0 1 ${n(x + tl)} ${n(y)}`);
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
      return `<g${attrs}>${node.children.map(renderNode).join('')}</g>`;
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
      return `<circle cx="${n(node.cx)}" cy="${n(node.cy)}" r="${n(node.r)}"${styleAttrs(node.style, true)}/>`;
    case 'path':
      return `<path d="${escapeXml(node.d)}"${styleAttrs(node.style, true)}/>`;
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
