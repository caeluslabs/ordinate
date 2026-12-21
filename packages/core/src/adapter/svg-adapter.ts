import { fail } from '../diagnostics/errors.js';
import { n } from '../scene/geometry.js';
import { SVG_NS, svgNode } from '../scene/to-svg.js';
import type { SceneNode } from '../scene/types.js';
import { createBrowserAdapter, type CanvasAdapterOptions } from './canvas-adapter.js';
import type { GraphicsAdapter } from './graphics-adapter.js';

interface Slot {
  tag: string;
  node: SceneNode;
  element: SVGElement;
  attrs: Record<string, string>;
  children?: Slot[];
}

// The reconciler already resolves keys and painter order. Reuse the element at each
// paint position and skip shared immutable subtrees without reading the DOM.
function patch(parent: SVGElement, node: SceneNode, previous?: Slot): Slot {
  if (previous?.node === node) return previous;
  const attrs: Slot['attrs'] = {};
  const tag = svgNode(node, attrs);
  const reuse = previous?.tag === tag ? previous : undefined;
  const element = reuse?.element ?? parent.ownerDocument.createElementNS(SVG_NS, tag);
  if (reuse) {
    for (const name of Object.keys(reuse.attrs)) {
      if (attrs[name] === undefined) element.removeAttribute(name);
    }
  }
  for (const name of Object.keys(attrs)) {
    const value = attrs[name]!;
    if (reuse?.attrs[name] !== value) element.setAttribute(name, value);
  }

  const slot = reuse ?? { tag, element, node, attrs };
  if (node.kind === 'group') {
    const children = (slot.children ??= []);
    const next = node.children;
    for (let i = 0; i < next.length; i++) {
      children[i] = patch(element, next[i]!, children[i]);
    }
    while (children.length > next.length) children.pop()!.element.remove();
  } else if (
    node.kind === 'text' &&
    (reuse?.node.kind !== 'text' || reuse.node.text !== node.text)
  ) {
    element.textContent = node.text;
  }

  if (!reuse) {
    if (previous) parent.replaceChild(element, previous.element);
    else parent.appendChild(element);
  }
  slot.node = node;
  slot.attrs = attrs;
  return slot;
}

export function createSvgAdapter(options: CanvasAdapterOptions = {}): GraphicsAdapter {
  return createBrowserAdapter(options, (doc) => {
    if (!doc.createElementNS) fail('unsupported', 'SVG is not available', 'init.renderer');
    const element = doc.createElementNS(SVG_NS, 'svg');
    // The host owns the accessible name, keyboard navigation and semantic alternatives.
    element.setAttribute('aria-hidden', 'true');
    element.setAttribute('focusable', 'false');
    let root: Slot | undefined;
    const background = doc.createElementNS(SVG_NS, 'rect');
    let fill: string | undefined;
    return {
      element,
      resize(width, height) {
        const w = n(width);
        const h = n(height);
        for (const node of [element, background]) {
          node.setAttribute('width', w);
          node.setAttribute('height', h);
        }
        element.setAttribute('viewBox', `0 0 ${w} ${h}`);
      },
      draw(scene) {
        if (scene.background !== fill) {
          if (scene.background === undefined) background.remove();
          else {
            if (fill === undefined) element.insertBefore(background, element.firstChild);
            background.setAttribute('fill', scene.background);
          }
          fill = scene.background;
        }
        root = patch(element, scene.root, root);
      },
    };
  });
}
