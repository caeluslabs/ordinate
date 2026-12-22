import { arcPath, markerPath, n, normalizeCornerRadii } from './geometry.js';
import type { RectNode, Scene, SceneNode } from './types.js';

export { arcPath, markerPath, normalizeCornerRadii } from './geometry.js';

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeXml = (value: string) =>
  /[&<>"]/.test(value) ? value.replace(/[&<>"]/g, (ch) => entities[ch]!) : value;

/** SVG path data for a rectangle with per-corner rounded radii `[tl, tr, br, bl]`. */
export function roundedRectPath(
  { x, y, width: w, height: h, radius }: RectNode,
  [tl, tr, br, bl] = normalizeCornerRadii(radius, w, h),
): string {
  const x1 = x + w;
  const y1 = y + h;
  const eps = 1e-4;
  let path = `M ${n(x + tl)} ${n(y)}`;
  const line = (px: number, py: number) => {
    path += ` L ${n(px)} ${n(py)}`;
  };
  const arc = (r: number, px: number, py: number) => {
    if (r > 0) path += ` A ${n(r)} ${n(r)} 0 0 1 ${n(px)} ${n(py)}`;
  };
  if (x1 - tr > x + tl + eps) line(x1 - tr, y);
  arc(tr, x1, y + tr);
  if (y1 - br > y + tr + eps) line(x1, y1 - br);
  arc(br, x1 - br, y1);
  if (x1 - br > x + bl + eps) line(x + bl, y1);
  arc(bl, x, y1 - bl);
  if (y1 - bl > y + tl + eps) line(x, y + tl);
  arc(tl, x + tl, y);
  return path + ' Z';
}

export const SVG_NS = 'http://www.w3.org/2000/svg';

type Attributes = Record<string, string>;

function geometry(node: SceneNode, attrs: Attributes) {
  switch (node.kind) {
    case 'group':
    case 'rect': {
      const box = node.kind === 'group' ? node.clip : node;
      if (!box) return 'g';
      const { x, y, width, height } = box;
      let radius = 0;
      if (node.kind === 'rect' && node.radius) {
        const radii = normalizeCornerRadii(node.radius, width, height);
        const [tl, tr, br, bl] = radii;
        if (tl !== tr || tr !== br || br !== bl) {
          attrs['d'] = roundedRectPath(node, radii);
          return 'path';
        }
        radius = tl;
      }
      attrs['x'] = n(x);
      attrs['y'] = n(y);
      attrs['width'] = n(width);
      attrs['height'] = n(height);
      if (radius > 0) attrs['rx'] = n(radius);
      if (node.kind === 'rect') return 'rect';
      // A nested viewport clips in scene coordinates without document-global SVG IDs.
      attrs['viewBox'] = `${attrs['x']} ${attrs['y']} ${attrs['width']} ${attrs['height']}`;
      attrs['overflow'] = 'hidden';
      return 'svg';
    }
    case 'circle':
      if (node.shape && node.shape !== 'circle') {
        attrs['d'] = markerPath(node);
        return 'path';
      }
      attrs['cx'] = n(node.cx);
      attrs['cy'] = n(node.cy);
      attrs['r'] = n(node.r);
      return 'circle';
    case 'path':
    case 'arc':
      attrs['d'] = node.kind === 'path' ? node.d : arcPath(node);
      if (node.kind === 'arc' || node.style?.fill !== undefined) attrs['fill-rule'] = 'evenodd';
      return 'path';
    case 'text':
      attrs['x'] = n(node.x);
      attrs['y'] = n(node.y);
      if (node.anchor) attrs['text-anchor'] = node.anchor;
      if (node.baseline)
        attrs['dominant-baseline'] = node.baseline === 'middle' ? 'central' : node.baseline;
      if (node.fontSize !== undefined) attrs['font-size'] = n(node.fontSize);
      if (node.fontFamily) attrs['font-family'] = node.fontFamily;
      if (node.fontWeight !== undefined) attrs['font-weight'] = String(node.fontWeight);
      if (node.rotation && Number.isFinite(node.rotation)) {
        const deg = (node.rotation * 180) / Math.PI;
        attrs['transform'] = `rotate(${n(deg)} ${attrs['x']} ${attrs['y']})`;
      }
      return 'text';
  }
}

/** Raw attribute values shared by the DOM adapter and the XML writer. Only the writer escapes. */
export function svgNode(node: SceneNode, attrs: Attributes) {
  const tag = geometry(node, attrs);
  if (node.kind === 'group' && node.id === 'data-labels') attrs['pointer-events'] = 'none';
  const style = node.style;
  const fill = style?.fill ?? (node.kind === 'group' || node.kind === 'text' ? undefined : 'none');
  if (fill !== undefined) attrs['fill'] = fill;
  if (style?.stroke !== undefined) attrs['stroke'] = style.stroke;
  if (style?.strokeWidth !== undefined) attrs['stroke-width'] = n(style.strokeWidth);
  if (style?.opacity !== undefined) attrs['opacity'] = n(style.opacity);
  if (style?.lineDash?.length) attrs['stroke-dasharray'] = style.lineDash.map(n).join(' ');
  return tag;
}

function renderNode(node: SceneNode): string {
  const attrs: Attributes = {};
  const tag = svgNode(node, attrs);
  let start = '<' + tag;
  for (const name of Object.keys(attrs)) {
    start += ` ${name}="${escapeXml(attrs[name]!)}"`;
  }
  if (node.kind === 'group') return `${start}>${node.children.map(renderNode).join('')}</${tag}>`;
  if (node.kind === 'text') return `${start}>${escapeXml(node.text)}</text>`;
  return start + '/>';
}

/** Replays the scene as vector SVG markup. Pure and deterministic: used for export and tests. */
export function toSvg(scene: Scene): string {
  const width = n(scene.width);
  const height = n(scene.height);
  const background =
    scene.background !== undefined
      ? `<rect width="${width}" height="${height}" fill="${escapeXml(scene.background)}"/>`
      : '';
  return (
    `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" ` +
    `viewBox="0 0 ${width} ${height}">${background}${renderNode(scene.root)}</svg>`
  );
}
