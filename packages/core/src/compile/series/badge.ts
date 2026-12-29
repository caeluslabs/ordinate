import type { SceneNode } from '../../scene/types.js';
import { middleTextNode } from './helpers.js';

export function pushBadge(
  texts: SceneNode[],
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  bg: string,
  fg: string,
  opacity: number,
) {
  texts.push(
    {
      kind: 'rect',
      x: x - w / 2,
      y: y - h / 2,
      width: w,
      height: h,
      radius: 3,
      style: { fill: bg, opacity },
    },
    middleTextNode(text, x, y, fg),
  );
}
