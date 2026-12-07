import {
  createLinearScale,
  niceDomain,
  niceTicks,
  type Scene,
  type SceneNode,
} from 'ordinate/internal';

/** Theme tokens, already resolved to concrete colors before any scene is built. */
export interface Colors {
  readonly text: string;
  readonly muted: string;
  readonly grid: string;
  readonly surface: string;
  readonly palette: readonly string[];
}

export const LIGHT: Colors = {
  text: '#334155',
  muted: '#64748b',
  grid: '#e2e8f0',
  surface: '#ffffff',
  palette: ['#6366f1', '#14b8a6', '#f59e0b', '#ec4899'],
};
export const DARK: Colors = {
  text: '#e2e8f0',
  muted: '#94a3b8',
  grid: '#334155',
  surface: '#1e293b',
  palette: ['#818cf8', '#2dd4bf', '#fbbf24', '#f472b6'],
};

const FONT = 'Inter, system-ui, sans-serif';
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
const revenue = [100, 200, 150, 240, 187, 260];
const devices = [
  { name: 'Desktop', value: 40 },
  { name: 'Mobile', value: 35 },
  { name: 'Tablet', value: 25 },
];

const text = (
  x: number,
  y: number,
  value: string,
  fill: string,
  anchor: 'start' | 'middle' | 'end',
  fontSize = 11,
): SceneNode => ({
  kind: 'text',
  x,
  y,
  text: value,
  anchor,
  baseline: 'middle',
  fontSize,
  fontFamily: FONT,
  style: { fill },
});

/** Shared cartesian furniture: gridlines, y labels, x labels. Returns the scales to place marks. */
function axes(width: number, height: number, colors: Colors) {
  const plot = { left: 44, top: 16, right: width - 16, bottom: height - 28 };
  const [d0, d1] = niceDomain(0, Math.max(...revenue), 5);
  const y = createLinearScale([d0, d1], [plot.bottom, plot.top]);
  const band = (plot.right - plot.left) / months.length;
  const x = (index: number): number => plot.left + (index + 0.5) * band;

  const nodes: SceneNode[] = [];
  for (const tick of niceTicks(d0, d1, 5)) {
    nodes.push({
      kind: 'path',
      d: `M ${plot.left} ${y(tick)} L ${plot.right} ${y(tick)}`,
      style: { stroke: colors.grid, strokeWidth: 1 },
    });
    nodes.push(text(plot.left - 8, y(tick), String(tick), colors.muted, 'end'));
  }
  months.forEach((label, i) =>
    nodes.push(text(x(i), plot.bottom + 14, label, colors.muted, 'middle')),
  );
  return { plot, y, x, band, nodes };
}

export function lineChartScene(width: number, height: number, colors: Colors): Scene {
  const { plot, y, x, nodes } = axes(width, height, colors);
  const color = colors.palette[0] ?? '#6366f1';
  const points = revenue.map((value, i) => [x(i), y(value)] as const);
  const line = points.map(([px, py], i) => `${i === 0 ? 'M' : 'L'} ${px} ${py}`).join(' ');
  const first = points[0];
  const last = points[points.length - 1];

  nodes.push({
    kind: 'path',
    d: `${line} L ${last?.[0]} ${plot.bottom} L ${first?.[0]} ${plot.bottom} Z`,
    style: { fill: color, opacity: 0.12 },
  });
  nodes.push({ kind: 'path', d: line, style: { stroke: color, strokeWidth: 2.5 } });
  points.forEach(([px, py], i) =>
    nodes.push({
      kind: 'circle',
      cx: px,
      cy: py,
      r: 4.5,
      style: { fill: color, stroke: colors.surface, strokeWidth: 2 },
      ref: { seriesId: 'revenue', dataIndex: i },
    }),
  );
  return { width, height, root: { kind: 'group', children: nodes } };
}

export function barChartScene(width: number, height: number, colors: Colors): Scene {
  const { plot, y, x, band, nodes } = axes(width, height, colors);
  const barWidth = band * 0.6;
  revenue.forEach((value, i) =>
    nodes.push({
      kind: 'rect',
      x: x(i) - barWidth / 2,
      y: y(value),
      width: barWidth,
      height: plot.bottom - y(value),
      radius: 6,
      style: { fill: colors.palette[0] ?? '#6366f1' },
      ref: { seriesId: 'revenue', dataIndex: i },
    }),
  );
  return { width, height, root: { kind: 'group', children: nodes } };
}

export function donutScene(width: number, height: number, colors: Colors): Scene {
  const cx = width / 2;
  const cy = height / 2 + 8;
  const outer = Math.min(width, height) / 2 - 24;
  const total = devices.reduce((sum, d) => sum + d.value, 0);
  const nodes: SceneNode[] = [];

  let angle = 0;
  devices.forEach((device, i) => {
    const sweep = (device.value / total) * Math.PI * 2;
    nodes.push({
      kind: 'arc',
      cx,
      cy,
      innerRadius: outer * 0.58,
      outerRadius: outer,
      startAngle: angle,
      endAngle: angle + sweep,
      style: { fill: colors.palette[i] ?? '#999', stroke: colors.surface, strokeWidth: 2 },
      ref: { seriesId: 'devices', dataIndex: i },
    });
    angle += sweep;
  });

  nodes.push(text(cx, cy - 6, String(total), colors.text, 'middle', 22));
  nodes.push(text(cx, cy + 14, 'visits (%)', colors.muted, 'middle'));
  devices.forEach((device, i) => {
    const lx = 16;
    const ly = 16 + i * 18;
    nodes.push({
      kind: 'circle',
      cx: lx + 4,
      cy: ly,
      r: 4,
      style: { fill: colors.palette[i] ?? '#999' },
    });
    nodes.push(text(lx + 14, ly, device.name, colors.text, 'start'));
  });
  return { width, height, root: { kind: 'group', children: nodes } };
}
