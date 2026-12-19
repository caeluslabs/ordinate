import { arcPath, markerPath, n, normalizeCornerRadii } from './geometry.js';
import type { RectNode, Scene, SceneNode, SceneStyle } from './types.js';

export { arcPath, markerPath, normalizeCornerRadii } from './geometry.js';

const escapeXml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function styleAttrs(style: SceneStyle | undefined, shape: boolean): string {
  const parts: string[] = [];
  const fill = style?.fill ?? (shape ? 'none' : undefined);
  if (fill !== undefined) parts.push(`fill="${escapeXml(fill)}"`);
  if (style?.stroke !== undefined) parts.push(`stroke="${escapeXml(style.stroke)}"`);
  if (style?.strokeWidth !== undefined) parts.push(`stroke-width="${n(style.strokeWidth)}"`);
  if (style?.opacity !== undefined) parts.push(`opacity="${n(style.opacity)}"`);
  if (style?.lineDash?.length) {
    parts.push(`stroke-dasharray="${style.lineDash.map(n).join(' ')}"`);
  }
  return parts.length ? ' ' + parts.join(' ') : '';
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
  const attrs = styleAttrs(node.style, node.kind !== 'group' && node.kind !== 'text');
  switch (node.kind) {
    case 'group': {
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
      if (tl !== tr || tr !== br || br !== bl)
        return `<path d="${roundedRectPath(node)}"${attrs}/>`;
      return `<rect x="${n(node.x)}" y="${n(node.y)}" width="${n(node.width)}" height="${n(node.height)}"${tl > 0 ? ` rx="${n(tl)}"` : ''}${attrs}/>`;
    }
    case 'circle':
      if (node.shape && node.shape !== 'circle') return `<path d="${markerPath(node)}"${attrs}/>`;
      return `<circle cx="${n(node.cx)}" cy="${n(node.cy)}" r="${n(node.r)}"${attrs}/>`;
    case 'path': {
      const fillRule = node.style?.fill !== undefined ? ' fill-rule="evenodd"' : '';
      return `<path d="${escapeXml(node.d)}"${fillRule}${attrs}/>`;
    }
    case 'arc':
      return `<path d="${arcPath(node)}" fill-rule="evenodd"${attrs}/>`;
    case 'text': {
      const extra: string[] = [];
      if (node.anchor) extra.push(`text-anchor="${node.anchor}"`);
      if (node.baseline) extra.push(`dominant-baseline="${SVG_BASELINE[node.baseline]}"`);
      if (node.fontSize !== undefined) extra.push(`font-size="${n(node.fontSize)}"`);
      if (node.fontFamily) extra.push(`font-family="${escapeXml(node.fontFamily)}"`);
      if (node.fontWeight !== undefined)
        extra.push(`font-weight="${escapeXml(String(node.fontWeight))}"`);
      if (node.rotation && Number.isFinite(node.rotation)) {
        const deg = (node.rotation * 180) / Math.PI;
        extra.push(`transform="rotate(${n(deg)} ${n(node.x)} ${n(node.y)})"`);
      }
      const more = extra.length ? ' ' + extra.join(' ') : '';
      return `<text x="${n(node.x)}" y="${n(node.y)}"${more}${attrs}>${escapeXml(node.text)}</text>`;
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
