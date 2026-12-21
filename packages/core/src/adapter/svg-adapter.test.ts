import { describe, expect, it, vi } from 'vitest';
import type { Scene, SceneNode } from '../scene/types.js';
import { createSvgAdapter } from './svg-adapter.js';

const init = { renderer: 'svg', width: 200, height: 100, devicePixelRatio: 3 } as const;
const scene = (...children: SceneNode[]): Scene => ({
  width: init.width,
  height: init.height,
  root: { kind: 'group', children },
});
const bar = {
  kind: 'rect',
  x: 1,
  y: 2,
  width: 35,
  height: 40,
  radius: 4,
  ref: { seriesId: 'values', dataIndex: 0 },
  style: { fill: 'red' },
} as const;

// Record every DOM mutation, including redundant writes that yield identical markup.
function environment() {
  const writes: string[] = [];
  const doc = {
    createElementNS(namespace: string, name: string) {
      expect(namespace).toBe('http://www.w3.org/2000/svg');
      writes.push('create ' + name);
      return new ElementStub(name);
    },
  };
  class ElementStub {
    readonly ownerDocument = doc;
    readonly style = {};
    readonly attrs: Record<string, string> = {};
    readonly children: ElementStub[] = [];
    parent?: ElementStub;
    constructor(readonly localName: string) {}
    get firstChild() {
      return this.children[0];
    }
    setAttribute(name: string, value: string) {
      writes.push(name + '=' + value);
      this.attrs[name] = value;
    }
    removeAttribute(name: string) {
      writes.push('remove ' + name);
      delete this.attrs[name];
    }
    set textContent(text: string) {
      writes.push('text=' + text);
    }
    appendChild(child: ElementStub) {
      this.insertBefore(child);
    }
    insertBefore(child: ElementStub, before?: ElementStub) {
      writes.push('insert ' + child.localName);
      this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
      child.parent = this;
    }
    replaceChild(child: ElementStub, previous: ElementStub) {
      this.insertBefore(child, previous);
      previous.remove();
    }
    remove() {
      writes.push('remove ' + this.localName);
      this.parent!.children.splice(this.parent!.children.indexOf(this), 1);
      delete this.parent;
    }
  }
  const container = new ElementStub('div');
  const host = container as unknown as HTMLElement;
  const adapter = createSvgAdapter();
  adapter.mount(host, init);
  return { adapter, container, host, svg: container.firstChild!, writes };
}

describe('live SVG', () => {
  it('uses CSS pixels, preserves host siblings, and cleans up exactly once', async () => {
    const { adapter, host, container, svg } = environment();
    expect(svg.localName).toBe('svg');
    expect(svg.attrs).toMatchObject({
      width: '200',
      height: '100',
      viewBox: '0 0 200 100',
      'aria-hidden': 'true',
    });
    expect(() => adapter.mount(host, init)).toThrow(
      expect.objectContaining({ code: 'invalid-option' }),
    );
    await expect(adapter.toBlob({ format: 'png', scale: 1 })).rejects.toMatchObject({
      code: 'not-rendered',
    });
    adapter.render(scene(bar));
    const sibling = container.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
    container.appendChild(sibling);
    adapter.resize(320.25, 120, 4);
    expect(svg.attrs).toMatchObject({ width: '320.25', height: '120', viewBox: '0 0 320.25 120' });
    expect(svg.style).toMatchObject({ width: '320.25px', height: '120px' });
    expect(adapter.hitTest(5, 5)?.ref).toEqual(bar.ref);
    adapter.dispose();
    adapter.dispose();
    expect(container.children).toEqual([sibling]);
    expect(adapter.hitTest(5, 5)).toBeNull();
    expect(() => adapter.render(scene())).toThrow(expect.objectContaining({ code: 'disposed' }));
    await expect(adapter.toBlob({ format: 'png', scale: 1 })).rejects.toMatchObject({
      code: 'disposed',
    });
  });

  it('skips unchanged branches and writes only changed attributes across frames', () => {
    const { adapter, svg, writes } = environment();
    const data = vi.fn(() => 'M0 0L10 20');
    const unchanged = {
      kind: 'path',
      get d() {
        return data();
      },
    } as const;
    adapter.render(scene(unchanged, bar));
    const mark = svg.firstChild!.children[1]!;
    writes.length = 0;
    adapter.render(scene(unchanged, { ...bar }));
    expect(writes).toEqual([]);
    adapter.render(scene(unchanged, { ...bar, height: 31 }));
    expect(data).toHaveBeenCalledOnce();
    expect(writes).toEqual(['height=31']);
    expect(svg.firstChild!.children[1]).toBe(mark);
    adapter.render(scene(unchanged, { ...bar, radius: 0, style: { stroke: 'blue' } }));
    expect(mark.attrs).toEqual({
      x: '1',
      y: '2',
      width: '35',
      height: '40',
      fill: 'none',
      stroke: 'blue',
    });
  });

  it('updates the background, clip, text and tag changes without stale attributes or marks', () => {
    const { adapter, svg, writes } = environment();
    const text = '<script>alert("X")</script> & text';
    const label = {
      kind: 'text',
      x: 1,
      y: 5,
      text,
      fontFamily: 'A" onclick="x',
      rotation: Math.PI / 2,
    } as const;
    const clip = { x: 10, y: 20, width: 30, height: 50 };
    adapter.render({
      ...scene(),
      background: 'white',
      root: { kind: 'group', clip, children: [label, bar] },
    });
    const [background, group] = svg.children;
    expect(background!.attrs['fill']).toBe('white');
    expect(group!.localName).toBe('svg');
    expect(group!.attrs).toMatchObject({ viewBox: '10 20 30 50', overflow: 'hidden' });
    expect(group!.firstChild!.attrs).toEqual({
      x: '1',
      y: '5',
      'font-family': label.fontFamily,
      transform: 'rotate(90 1 5)',
    });
    expect(writes).toContain('text=' + text);
    expect(adapter.hitTest(5, 5)).toBeNull();
    adapter.render({
      ...scene(),
      background: 'black',
      root: {
        kind: 'group',
        clip: { ...clip, x: 0 },
        children: [
          { ...label, text: 'updated', rotation: 0 },
          { ...bar, radius: [4, 4, 0, 0] },
        ],
      },
    });
    expect(svg.firstChild).toBe(background);
    expect(background!.attrs['fill']).toBe('black');
    expect(group!.attrs['viewBox']).toBe('0 20 30 50');
    expect(group!.firstChild!.attrs).not.toHaveProperty('transform');
    expect(writes).toContain('text=updated');
    expect(group!.children[1]!.localName).toBe('path');
    adapter.render(scene({ kind: 'circle', cx: 10, cy: 20, r: 5, shape: 'diamond' }, bar));
    expect(svg.children).toHaveLength(1);
    expect(svg.firstChild!.localName).toBe('g');
    expect(svg.firstChild!.firstChild!.localName).toBe('path');
    adapter.render(scene());
    expect(svg.firstChild!.children).toHaveLength(0);
    expect(adapter.hitTest(5, 5)).toBeNull();
    adapter.render({ ...scene(bar), background: 'red' });
    expect(svg.firstChild!.attrs['fill']).toBe('red');
  });

  it('rejects missing SVG DOM support without mounting Canvas', () => {
    const adapter = createSvgAdapter({ document: {} as Document });
    expect(() => adapter.mount({} as HTMLElement, init)).toThrow(
      expect.objectContaining({ code: 'unsupported', path: 'init.renderer' }),
    );
  });
});
