import type { VennStyle } from '../../api/ordinate-api.js';
import { invalidOption } from '../../diagnostics/errors.js';
import {
  checkArray,
  checkGraphicStyle,
  checkNumber,
  checkObj,
  checkPositive,
  checkString,
  joinPath,
  words,
  graphicStyleValidator,
} from '../../normalize/validate.js';
import type { SceneNode } from '../../scene/types.js';
import {
  resolveStyleColors,
  round,
  type DatumAnchor,
  type SeriesCompiler,
  type SeriesCompilerContext,
} from '../series-compiler.js';
import { pushBadge } from './badge.js';
import { exclusiveInitChart } from './exclusive.js';
import { LABEL_FONT, middleTextNode, truncateLabel } from './helpers.js';

const VENN_KEYS = /* @__PURE__ */ words('sets value label');

type VennRow = {
  readonly sets: readonly string[];
  readonly key: string;
  readonly value: number;
  readonly label?: string;
};

type Circle = { name: string; cx: number; cy: number; r: number };

// A pair's midpoint can fall inside the third circle. Refine a 3 × 3 grid around the
// best point, maximizing the distance inside member circles and outside all others.
function regionCenter(circles: Circle[], sets: readonly string[]) {
  const members = circles.filter((c) => sets.includes(c.name));
  const cx = members.reduce((sum, c) => sum + c.cx, 0) / members.length;
  const cy = members.reduce((sum, c) => sum + c.cy, 0) / members.length;
  let x = cx;
  let y = cy;
  let space = -Infinity;
  for (let step = Math.max(...members.map((c) => c.r)) / 2; step >= 0.25; step /= 2) {
    const ox = x;
    const oy = y;
    for (const px of [ox, ox - step, ox + step]) {
      for (const py of [oy, oy - step, oy + step]) {
        let margin = Infinity;
        for (const c of circles) {
          const d = c.r - Math.hypot(px - c.cx, py - c.cy);
          margin = Math.min(margin, members.includes(c) ? d : -d);
        }
        if (margin > space) {
          x = px;
          y = py;
          space = margin;
        }
      }
    }
  }
  // Empty or fully covered regions have no interior. Keep their original center.
  return space > 0 ? { x, y, space } : { x: cx, y: cy, space: 0 };
}

/** Exact circular-lens intersection area for two circles of radii r1, r2 separated by d. */
function lensArea(r1: number, r2: number, d: number): number {
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) ** 2;
  const r1s = r1 * r1;
  const r2s = r2 * r2;
  const a1 = Math.acos(Math.max(-1, Math.min(1, (d * d + r1s - r2s) / (2 * d * r1))));
  const a2 = Math.acos(Math.max(-1, Math.min(1, (d * d + r2s - r1s) / (2 * d * r2))));
  return (
    r1s * a1 +
    r2s * a2 -
    0.5 * Math.sqrt(Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)))
  );
}

/** Binary-search center distance achieving `targetArea` intersection between radii r1 and r2. */
function solveDistance(r1: number, r2: number, targetArea: number): number {
  if (targetArea <= 0) return (r1 + r2) * 1.04;
  const maxOverlap = Math.PI * Math.min(r1, r2) ** 2;
  if (targetArea >= maxOverlap) return Math.abs(r1 - r2) + 0.01;
  let lo = Math.abs(r1 - r2);
  let hi = r1 + r2;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (lensArea(r1, r2, mid) > targetArea) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Registered Scene IR compiler for proportional 1–3 set `venn` overlap diagrams. */
export const vennSeriesCompiler: SeriesCompiler = {
  type: 'venn',
  normalizer: {
    traits: { hideChartLegend: true },
    extraKeys: /* @__PURE__ */ words('color style'),
    exclusiveMessage: 'Cannot mix venn with other series',
    checkStyle: /* @__PURE__ */ graphicStyleValidator({
      fillOpacity: (v, p) => checkNumber(v, p, 0, 1),
      strokeWidth: checkPositive,
    }),
    checkStateStyle: checkGraphicStyle,
    initChart: /* @__PURE__ */ exclusiveInitChart('venn', 'venn'),
    parseSource({ raw, path }) {
      const dp = joinPath(path, 'data');
      const arr = checkArray(raw['data'], dp);
      if (!arr.length) invalidOption('Venn diagram requires at least one set', dp);
      const baseSets = new Set<string>();
      const seenKeys = new Set<string>();
      const rows: VennRow[] = [];
      const rawData: Record<string, unknown>[] = [];
      for (let i = 0; i < arr.length; i++) {
        const p = `${dp}[${i}]`;
        const item = checkObj(arr[i], VENN_KEYS, 'venn set field', p);
        const rawSets = checkArray(item['sets'], joinPath(p, 'sets'));
        if (!rawSets.length) invalidOption('sets must be non-empty', joinPath(p, 'sets'));
        const setNames = rawSets.map((s, si) => checkString(s, `${p}.sets[${si}]`));
        if (new Set(setNames).size !== setNames.length) {
          invalidOption('Duplicate set name in Venn tuple', joinPath(p, 'sets'));
        }
        const unique = [...setNames].sort();
        const key = unique.join(' & ');
        if (seenKeys.has(key)) invalidOption(`Duplicate Venn region '${key}'`, joinPath(p, 'sets'));
        seenKeys.add(key);
        for (const name of unique) baseSets.add(name);
        const value = checkNumber(item['value'], joinPath(p, 'value'), 0);
        const label =
          item['label'] === undefined
            ? undefined
            : checkString(item['label'], joinPath(p, 'label'));
        rows.push({ sets: unique, key, value, ...(label !== undefined && { label }) });
        rawData.push(item);
      }
      if (baseSets.size > 3) {
        invalidOption('Venn diagram supports at most 3 distinct base sets', dp);
      }
      return {
        source: { kind: 'records', rows, rawData },
        encode: { x: 'key', y: 'value' },
      };
    },
    compose() {
      return {
        coordinate: { type: 'cartesian' },
        marks: [
          { type: 'point', encode: { x: 'key', y: 'value' } },
          { type: 'text', encode: { x: 'key', y: 'value', text: 'key' } },
        ],
      };
    },
  },
  compile(ctx: SeriesCompilerContext) {
    const {
      series: s,
      seriesIndex: idx,
      table,
      states,
      theme,
      plot,
      paletteColor,
      nodeRef,
      hidden,
    } = ctx;
    if (
      hidden?.has(s.id) ||
      s.spec.type !== 'venn' ||
      !table.rows.length ||
      plot.width <= 0 ||
      plot.height <= 0
    ) {
      return { nodes: [], anchors: [] };
    }
    const rows = table.rows as readonly VennRow[];
    const userStyle = (s.style ?? {}) as VennStyle;
    const resolved = resolveStyleColors(userStyle, theme, `series[${idx}].style`);
    const fillOpacity = userStyle.fillOpacity ?? 0.34;
    const strokeWidth = userStyle.strokeWidth ?? 2;
    const textColor = theme.tokens['text'] ?? '#0f172a';

    const names: string[] = [];
    const nameSet = new Set<string>();
    const rowByKey = new Map<string, { row: VennRow; i: number }>();
    rows.forEach((row, i) => {
      rowByKey.set(row.key, { row, i });
      for (const n of row.sets) {
        if (!nameSet.has(n)) {
          nameSet.add(n);
          names.push(n);
        }
      }
    });

    const singleArea = (n: string) => Math.max(1, rowByKey.get(n)?.row.value ?? 1);
    const pairArea = (a: string, b: string) =>
      rowByKey.get([a, b].sort().join(' & '))?.row.value ?? 0;

    // Initial unit-area radii proportional to sqrt(value)
    const rs = names.map((n) => Math.sqrt(singleArea(n) / Math.PI));
    const cx0 = new Array<number>(names.length).fill(0);
    const cy0 = new Array<number>(names.length).fill(0);

    if (names.length === 2) {
      const d01 = solveDistance(rs[0]!, rs[1]!, pairArea(names[0]!, names[1]!));
      cx0[0] = -d01 / 2;
      cx0[1] = d01 / 2;
    } else if (names.length === 3) {
      const d01 = solveDistance(rs[0]!, rs[1]!, pairArea(names[0]!, names[1]!));
      const d02 = solveDistance(rs[0]!, rs[2]!, pairArea(names[0]!, names[2]!));
      const d12 = solveDistance(rs[1]!, rs[2]!, pairArea(names[1]!, names[2]!));
      cx0[0] = -d01 / 2;
      cy0[0] = 0;
      cx0[1] = d01 / 2;
      cy0[1] = 0;
      // Place 3rd circle via law of cosines with safe clamping for extreme ratios
      const cosA = Math.max(
        -0.98,
        Math.min(0.98, (d01 * d01 + d02 * d02 - d12 * d12) / Math.max(1e-6, 2 * d01 * d02)),
      );
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      cx0[2] = cx0[0]! + d02 * cosA;
      cy0[2] = -d02 * sinA;
    }

    // Fit circles inside plot with outer label breathing room
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (let i = 0; i < names.length; i++) {
      minX = Math.min(minX, cx0[i]! - rs[i]!);
      maxX = Math.max(maxX, cx0[i]! + rs[i]!);
      minY = Math.min(minY, cy0[i]! - rs[i]!);
      maxY = Math.max(maxY, cy0[i]! + rs[i]!);
    }
    const padX = 56;
    const padY = 34;
    const scale = Math.min(
      Math.max(1, plot.width - padX * 2) / Math.max(1e-6, maxX - minX),
      Math.max(1, plot.height - padY * 2) / Math.max(1e-6, maxY - minY),
    );
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const plotCx = plot.x + plot.width / 2;
    const plotCy = plot.y + plot.height / 2;
    const circles = names.map((name, i) => ({
      name,
      cx: round(plotCx + (cx0[i]! - midX) * scale),
      cy: round(plotCy + (cy0[i]! - midY) * scale),
      r: round(rs[i]! * scale),
      color: resolved.fill ?? paletteColor(i),
    }));
    const centX = circles.reduce((a, c) => a + c.cx, 0) / circles.length;
    const centY = circles.reduce((a, c) => a + c.cy, 0) / circles.length;

    const nodes: SceneNode[] = [];
    const anchors: DatumAnchor[] = [];

    // Draw translucent circles
    circles.forEach((c, ci) => {
      const single = rowByKey.get(c.name);
      nodes.push({
        kind: 'circle',
        id: `venn-${ci}`,
        cx: c.cx,
        cy: c.cy,
        r: c.r,
        style: {
          fill: c.color,
          opacity: resolved.opacity ?? fillOpacity,
        },
        ...(single && { ref: nodeRef(single.i) }),
      });
    });

    // Crisp colored outlines on top so overlapping borders stay sharp
    circles.forEach((c) => {
      nodes.push({
        kind: 'circle',
        cx: c.cx,
        cy: c.cy,
        r: c.r,
        style: {
          stroke: resolved.stroke ?? c.color,
          strokeWidth: resolved.strokeWidth ?? strokeWidth,
          opacity: 0.9,
          ...(resolved.lineDash && { lineDash: resolved.lineDash }),
        },
      });
    });

    // Outward set labels (clamped/truncated within plot)
    circles.forEach((c) => {
      const dx = c.cx - centX;
      const dy = c.cy - centY;
      const len = Math.hypot(dx, dy) || 1;
      const lx = round(c.cx + (dx / len) * (c.r + 14));
      const ly = round(c.cy + (dy / len) * (c.r + 14) - (names.length === 1 ? c.r + 14 : 0));
      const anchor = Math.abs(dx) < 8 ? 'middle' : dx > 0 ? 'start' : 'end';
      const maxW =
        anchor === 'end'
          ? Math.max(16, lx - plot.x - 2)
          : anchor === 'start'
            ? Math.max(16, plot.x + plot.width - lx - 2)
            : Math.max(16, Math.min(lx - plot.x, plot.x + plot.width - lx) * 2 - 4);
      const txt = truncateLabel(c.name, maxW, LABEL_FONT, ctx.measurer);
      nodes.push(middleTextNode(txt, lx, ly, textColor, anchor));
    });

    // Region count labels, intersection hit-targets, and anchors for every datum
    rows.forEach((row, i) => {
      const center = regionCenter(circles, row.sets);
      const x = round(center.x);
      const y = round(center.y);
      if (row.sets.length > 1) {
        nodes.push({
          kind: 'circle',
          id: `venn-hit-${i}`,
          cx: x,
          cy: y,
          r: Math.max(10, round(center.space)),
          style: { fill: 'transparent' },
          ref: nodeRef(i),
        });
      }
      // A count can sit over up to three composited fills. Use the theme's text/background pair.
      const text = row.label ?? String(row.value);
      const width = ctx.measurer.measure(text, LABEL_FONT).width + 6;
      pushBadge(nodes, text, x, y, width, 16, theme.background, textColor, 1);
      anchors.push({
        seriesId: s.id,
        dataIndex: i,
        key: table.keyed ? table.keys[i]! : i,
        x,
        y,
        color: paletteColor(Math.max(0, names.indexOf(row.sets[0]!))),
        kind: 'circle',
        value: row.value,
      });
    });

    return { nodes, anchors, meta: { seriesId: s.id, type: 'venn', states } };
  },
};
