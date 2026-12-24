import { describe, expect, it } from 'vitest';
import { OrdinateError } from '../diagnostics/errors.js';
import { compose } from './from-series.js';
import { resolveCurve } from './curve.js';

const xy = { x: 'month', y: 'revenue' };

describe('resolveCurve', () => {
  it('maps smooth', () => {
    expect(resolveCurve({})).toBe('linear');
    expect(resolveCurve({ smooth: false })).toBe('linear');
    expect(resolveCurve({ smooth: true })).toBe('monotone');
    expect(resolveCurve({ smooth: 0 })).toBe('linear');
    expect(resolveCurve({ smooth: 0.4 })).toEqual({ type: 'bezier', smoothing: 0.4 });
  });

  it('maps step positions to d3 semantics', () => {
    expect(resolveCurve({ step: 'middle' })).toBe('step');
    expect(resolveCurve({ step: 'before' })).toBe('stepBefore');
    expect(resolveCurve({ step: 'after' })).toBe('stepAfter');
  });

  it('rejects smooth with step and out-of-range smoothing', () => {
    expect(() => resolveCurve({ smooth: true, step: 'after' })).toThrow(OrdinateError);
    expect(() => resolveCurve({ smooth: false, step: 'after' })).not.toThrow();
    expect(() => resolveCurve({ smooth: 1.5 })).toThrow("'smooth' must be between 0 and 1");
    expect(() => resolveCurve({ smooth: Number.NaN })).toThrow(OrdinateError);
  });
});

describe('compose: the public-to-composition mapping', () => {
  it('scatter maps independent coordinates and optional colors to point marks', () => {
    const encode = { x: 'length', y: 'weight', color: 'species' };
    expect(compose({ type: 'scatter', encode })).toEqual({
      coordinate: { type: 'cartesian' },
      marks: [{ type: 'point', encode }],
    });
  });

  it('encodes bubble area with a size channel on a Cartesian point', () => {
    const encode = { x: 'price', y: 'rating', size: 'orders' };
    expect(compose({ type: 'scatter', encode })).toEqual({
      coordinate: { type: 'cartesian' },
      marks: [{ type: 'point', encode }],
    });
  });

  it('column = rect + cartesian, nothing else', () => {
    expect(compose({ type: 'bar', encode: xy })).toEqual({
      coordinate: { type: 'cartesian' },
      marks: [{ type: 'rect', encode: xy }],
    });
  });

  it('horizontal bar transposes and groups by the category on y', () => {
    const c = compose({
      type: 'bar',
      encode: { x: 'revenue', y: 'month' },
      orientation: 'horizontal',
      stack: 's',
    });
    expect(c.coordinate).toEqual({ type: 'cartesian', transpose: true });
    expect(c.adjustments).toEqual([{ type: 'stack', groupBy: 'month', mode: 'normal' }]);
  });

  it('grouped bars dodge; stacked bars stack; percent stacks normalize per category', () => {
    expect(compose({ type: 'bar', encode: xy, grouped: true }).adjustments).toEqual([
      { type: 'dodge' },
    ]);
    expect(compose({ type: 'bar', encode: xy, stack: 's' }).adjustments).toEqual([
      { type: 'stack', groupBy: 'month', mode: 'normal' },
    ]);
    expect(
      compose({ type: 'bar', encode: xy, stack: 's', stackMode: 'percent' }).adjustments,
    ).toEqual([{ type: 'stack', groupBy: 'month', mode: 'percent' }]);
  });

  it('stacking wins over dodging', () => {
    expect(
      compose({ type: 'bar', encode: xy, stack: 's', grouped: true }).adjustments,
    ).toHaveLength(1);
  });

  it('line carries its curve; area adds an area mark under the line', () => {
    const smooth = compose({ type: 'line', encode: xy, smooth: true });
    expect(smooth.marks).toEqual([{ type: 'line', encode: xy, curve: 'monotone' }]);

    const area = compose({ type: 'line', encode: xy, area: true, step: 'after' });
    expect(area.marks.map((m) => m.type)).toEqual(['area', 'line']);
    expect(area.marks[0]).toMatchObject({ curve: 'stepAfter' });
  });

  it('stacked area stacks by the x field', () => {
    expect(compose({ type: 'line', encode: xy, area: true, stack: 's' }).adjustments).toEqual([
      { type: 'stack', groupBy: 'month', mode: 'normal' },
    ]);
  });

  it('line with encode.color carries the color channel on the line mark', () => {
    const c = compose({ type: 'line', encode: { ...xy, color: 'regime' } });
    expect(c.coordinate).toEqual({ type: 'cartesian' });
    expect(c.marks[0]).toEqual({
      type: 'line',
      encode: { ...xy, color: 'regime' },
      curve: 'linear',
    });
  });

  it('pie = arc + polar + percent stack; donut only adds a radius', () => {
    const pie = compose({ type: 'pie', encode: { name: 'device', value: 'share' } });
    expect(pie).toEqual({
      coordinate: { type: 'polar' },
      adjustments: [{ type: 'stack', mode: 'percent' }],
      marks: [{ type: 'arc', encode: { angle: 'share', group: 'device', color: 'device' } }],
    });
    const donut = compose({
      type: 'pie',
      encode: { name: 'device', value: 'share' },
      innerRadius: '55%',
    });
    expect(donut.coordinate).toEqual({ type: 'polar', innerRadius: '55%' });
  });

  it('an explicit color field overrides the default color channel', () => {
    const c = compose({ type: 'bar', encode: { ...xy, color: 'region' } });
    expect(c.marks[0]).toMatchObject({ encode: { color: 'region' } });
  });
});

it('maps heatmap columns, rows and values to rectangle channels', () => {
  const encode = { x: 'hour', y: 'day', color: 'count' };
  expect(compose({ type: 'heatmap', encode })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'rect', encode }],
  });
});

it('composes radar profiles as a closed line with vertices and an optional fill', () => {
  for (const area of [false, true]) {
    const c = compose({ type: 'radar', encode: xy, area });
    expect(c.coordinate).toEqual({ type: 'radar' });
    expect(c.marks.map((m) => m.type)).toEqual(
      area ? ['area', 'line', 'point'] : ['line', 'point'],
    );
    for (const mark of c.marks) expect(mark.encode).toEqual(xy);
  }
});

it('maps histogram observations into binned rect marks with optional thresholds', () => {
  const encode = { x: '__x0', x2: '__x1', y: '__count' };
  expect(compose({ type: 'histogram', encode, valueField: '__value' })).toEqual({
    coordinate: { type: 'cartesian' },
    transforms: [{ type: 'bin', field: '__value' }],
    adjustments: [],
    marks: [{ type: 'rect', encode }],
  });
  expect(compose({ type: 'histogram', encode, valueField: 'latency', bins: [0, 10, 25] })).toEqual({
    coordinate: { type: 'cartesian' },
    transforms: [{ type: 'bin', field: 'latency', thresholds: [0, 10, 25] }],
    adjustments: [],
    marks: [{ type: 'rect', encode }],
  });
});

it('maps rangeBar (vertical, horizontal, dodged) and rangeArea (with optional curve)', () => {
  expect(compose({ type: 'rangeBar', encode: { x: 'm', y: 'lo', y2: 'hi' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'rect', encode: { x: 'm', y: 'lo', y2: 'hi' } }],
  });
  expect(
    compose({
      type: 'rangeBar',
      encode: { x: 'lo', x2: 'hi', y: 'm', color: 'team' },
      orientation: 'horizontal',
      grouped: true,
    }),
  ).toEqual({
    coordinate: { type: 'cartesian', transpose: true },
    adjustments: [{ type: 'dodge' }],
    marks: [{ type: 'rect', encode: { x: 'lo', x2: 'hi', y: 'm', color: 'team' } }],
  });
  expect(compose({ type: 'rangeArea', encode: { x: 'm', y: 'lo', y2: 'hi' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'area', encode: { x: 'm', y: 'lo', y2: 'hi' }, curve: 'linear' }],
  });
  expect(
    compose({ type: 'rangeArea', encode: { x: 'm', y: 'lo', y2: 'hi' }, smooth: true }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'area', encode: { x: 'm', y: 'lo', y2: 'hi' }, curve: 'monotone' }],
  });
});

it('maps candlestick and waterfall (vertical, horizontal, dodged)', () => {
  expect(
    compose({
      type: 'candlestick',
      encode: { x: 'd', y: 'c', open: 'o', high: 'h', low: 'l', close: 'c' },
    }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'line', encode: { x: 'd', y: 'h' } },
      { type: 'rect', encode: { x: 'd', y: 'o', y2: 'c' } },
    ],
  });
  expect(
    compose({
      type: 'candlestick',
      encode: { x: 'd', y: 'c', open: 'o', high: 'h', low: 'l', close: 'c' },
      grouped: true,
    }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    adjustments: [{ type: 'dodge' }],
    marks: [
      { type: 'line', encode: { x: 'd', y: 'h' } },
      { type: 'rect', encode: { x: 'd', y: 'o', y2: 'c' } },
    ],
  });
  expect(
    compose({
      type: 'waterfall',
      encode: { x: '__cat', y: '__start', y2: '__end', delta: '__delta', total: '__total' },
    }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    transforms: [{ type: 'cumulative', field: '__delta' }],
    marks: [{ type: 'rect', encode: { x: '__cat', y: '__start', y2: '__end' } }],
  });
  expect(
    compose({
      type: 'waterfall',
      encode: { x: '__start', x2: '__end', y: '__cat', delta: '__delta', total: '__total' },
      orientation: 'horizontal',
      grouped: true,
    }),
  ).toEqual({
    coordinate: { type: 'cartesian', transpose: true },
    transforms: [{ type: 'cumulative', field: '__delta' }],
    adjustments: [{ type: 'dodge' }],
    marks: [{ type: 'rect', encode: { x: '__start', x2: '__end', y: '__cat' } }],
  });
  expect(
    compose({
      type: 'boxplot',
      encode: {
        x: '__cat',
        y: '__median',
        min: '__min',
        q1: '__q1',
        median: '__median',
        q3: '__q3',
        max: '__max',
        low: '__low',
        high: '__high',
      },
    }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'line', encode: { x: '__cat', y: '__max' } },
      { type: 'rect', encode: { x: '__cat', y: '__q1', y2: '__q3' } },
      { type: 'point', encode: { x: '__cat', y: '__median' } },
    ],
  });
  expect(
    compose({
      type: 'boxplot',
      encode: {
        x: '__median',
        y: '__cat',
        min: '__min',
        q1: '__q1',
        median: '__median',
        q3: '__q3',
        max: '__max',
        low: '__low',
        high: '__high',
      },
      orientation: 'horizontal',
      grouped: true,
    }),
  ).toEqual({
    coordinate: { type: 'cartesian', transpose: true },
    adjustments: [{ type: 'dodge' }],
    marks: [
      { type: 'line', encode: { x: '__max', y: '__cat' } },
      { type: 'rect', encode: { x: '__q1', x2: '__q3', y: '__cat' } },
      { type: 'point', encode: { x: '__median', y: '__cat' } },
    ],
  });
  expect(
    compose({
      type: 'gauge',
      encode: { x: '__name', y: '__value' },
      min: 0,
      max: 100,
      startAngle: -135,
      endAngle: 135,
      innerRadius: '72%',
      outerRadius: '92%',
    }),
  ).toEqual({
    coordinate: {
      type: 'polar',
      innerRadius: '72%',
      outerRadius: '92%',
      startAngle: (-135 * Math.PI) / 180,
      endAngle: (135 * Math.PI) / 180,
    },
    marks: [{ type: 'arc', encode: { angle: '__value', group: '__name' } }],
  });
});

it.each(['treemap', 'sunburst', 'sankey'] as const)('maps %s to its family composition', (type) => {
  const model = compose({ type, encode: { x: 'name', y: 'value' } });
  expect(model.coordinate.type).toBe(type === 'sunburst' ? 'polar' : 'cartesian');
  expect(model.marks.map((m) => m.type)).toEqual(
    type === 'sunburst' ? ['arc'] : type === 'sankey' ? ['area', 'rect'] : ['rect'],
  );
});

it('maps funnel and polarBar to their compositions', () => {
  expect(compose({ type: 'funnel', encode: { name: 'stage', value: 'count' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'area', encode: { x: 'stage', y: 'count', color: 'stage' } }],
  });
  expect(
    compose({ type: 'funnel', encode: { name: 'stage', value: 'count', color: 'tier' } }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'area', encode: { x: 'stage', y: 'count', color: 'tier' } }],
  });
  expect(compose({ type: 'polarBar', encode: { name: 'dir', value: 'speed' } })).toEqual({
    coordinate: { type: 'polar' },
    marks: [{ type: 'arc', encode: { angle: 'dir', radius: 'speed', color: 'dir' } }],
  });
  expect(
    compose({
      type: 'polarBar',
      encode: { name: 'dir', value: 'speed', color: 'group' },
      innerRadius: '25%',
      outerRadius: '85%',
    }),
  ).toEqual({
    coordinate: { type: 'polar', innerRadius: '25%', outerRadius: '85%' },
    marks: [{ type: 'arc', encode: { angle: 'dir', radius: 'speed', color: 'group' } }],
  });
});

it('maps map series to geo coordinate and area mark', () => {
  expect(
    compose({
      type: 'map',
      encode: { x: 'name', y: 'value', color: 'value' },
      projection: 'mercator',
    }),
  ).toEqual({
    coordinate: { type: 'geo', projection: 'mercator' },
    marks: [{ type: 'area', encode: { x: 'name', y: 'value', color: 'value' } }],
  });
  expect(
    compose({
      type: 'map',
      encode: { x: 'name', y: 'value', color: 'value' },
    }),
  ).toEqual({
    coordinate: { type: 'geo' },
    marks: [{ type: 'area', encode: { x: 'name', y: 'value', color: 'value' } }],
  });
});

it('maps bullet, calendar, gantt, errorBar, and tree to their compositions', () => {
  expect(compose({ type: 'bullet', encode: { x: 'name', y: 'value' } })).toEqual({
    coordinate: { type: 'cartesian', transpose: true },
    marks: [
      { type: 'rect', encode: { x: 'name', y: 'value' } },
      { type: 'line', encode: { x: 'name', y: 'value' } },
    ],
  });
  expect(
    compose({ type: 'bullet', encode: { x: 'name', y: 'value' }, orientation: 'vertical' }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'rect', encode: { x: 'name', y: 'value' } },
      { type: 'line', encode: { x: 'name', y: 'value' } },
    ],
  });
  expect(compose({ type: 'calendar', encode: { x: 'date', y: 'value', color: 'value' } })).toEqual({
    coordinate: { type: 'calendar' },
    marks: [{ type: 'rect', encode: { x: 'date', y: 'value', color: 'value' } }],
  });
  expect(compose({ type: 'gantt', encode: { x: 'start', y: 'name' } })).toEqual({
    coordinate: { type: 'cartesian', transpose: true },
    marks: [
      { type: 'rect', encode: { x: 'start', y: 'name' } },
      { type: 'point', encode: { x: 'start', y: 'name' } },
      { type: 'line', encode: { x: 'start', y: 'name' } },
    ],
  });
  expect(
    compose({
      type: 'errorBar',
      encode: { x: 'grp', y: 'mean', low: 'lo', high: 'hi' },
      grouped: true,
    }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    adjustments: [{ type: 'dodge' }],
    marks: [
      { type: 'line', encode: { x: 'grp', y: 'hi' } },
      { type: 'point', encode: { x: 'grp', y: 'mean' } },
    ],
  });
  expect(compose({ type: 'tree', encode: { x: 'name', y: 'value' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'line', encode: { x: 'name', y: 'value' } },
      { type: 'point', encode: { x: 'name', y: 'value' } },
    ],
  });
  expect(compose({ type: 'violin', encode: { x: 'grp', y: 'median' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'area', encode: { x: 'grp', y: 'median' } },
      { type: 'line', encode: { x: 'grp', y: 'median' } },
      { type: 'point', encode: { x: 'grp', y: 'median' } },
    ],
  });
  expect(
    compose({ type: 'violin', encode: { x: 'median', y: 'grp' }, orientation: 'horizontal' }),
  ).toEqual({
    coordinate: { type: 'cartesian', transpose: true },
    marks: [
      { type: 'area', encode: { x: 'median', y: 'grp' } },
      { type: 'line', encode: { x: 'median', y: 'grp' } },
      { type: 'point', encode: { x: 'median', y: 'grp' } },
    ],
  });
  expect(compose({ type: 'density', encode: { x: 'v', y: 'd' }, area: true })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'area', encode: { x: 'v', y: 'd' } },
      { type: 'line', encode: { x: 'v', y: 'd' } },
    ],
  });
  expect(compose({ type: 'density', encode: { x: 'v', y: 'd' }, area: false })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'line', encode: { x: 'v', y: 'd' } }],
  });
  expect(
    compose({
      type: 'dumbbell',
      encode: { x: 'start', y: 'team', start: 'start', end: 'end' },
      orientation: 'horizontal',
    }),
  ).toEqual({
    coordinate: { type: 'cartesian', transpose: true },
    marks: [
      { type: 'line', encode: { x: 'start', y: 'team' } },
      { type: 'point', encode: { x: 'end', y: 'team' } },
    ],
  });
  expect(compose({ type: 'parallel', encode: { x: 'dim', y: 'val' } })).toEqual({
    coordinate: { type: 'parallel' },
    marks: [{ type: 'line', encode: { x: 'dim', y: 'val' } }],
  });
  expect(compose({ type: 'hexbin', encode: { x: 'px', y: 'py' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'area', encode: { x: 'px', y: 'py' } }],
  });
  expect(compose({ type: 'pack', encode: { x: 'name', y: 'value' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'point', encode: { x: 'name', y: 'value' } }],
  });
  expect(compose({ type: 'icicle', encode: { x: 'name', y: 'value' } })).toEqual({
    coordinate: { type: 'cartesian', transpose: true },
    marks: [{ type: 'rect', encode: { x: 'name', y: 'value' } }],
  });
  expect(
    compose({ type: 'icicle', encode: { x: 'name', y: 'value' }, layout: 'vertical' }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'rect', encode: { x: 'name', y: 'value' } }],
  });
  expect(compose({ type: 'network', encode: { x: 'name', y: 'value' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'line', encode: { x: 'name', y: 'value' } },
      { type: 'point', encode: { x: 'name', y: 'value' } },
    ],
  });
  expect(compose({ type: 'chord', encode: { x: 'name', y: 'value' } })).toEqual({
    coordinate: { type: 'polar' },
    marks: [
      { type: 'arc', encode: { angle: 'total', group: 'name' } },
      { type: 'area', encode: { x: 'name', y: 'value' } },
    ],
  });
  expect(compose({ type: 'timeline', encode: { x: 'date', y: 'title' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'line', encode: { x: 'date', y: 'title' } },
      { type: 'point', encode: { x: 'date', y: 'title' } },
      { type: 'text', encode: { x: 'date', y: 'title', text: 'title' } },
    ],
  });
  expect(
    compose({
      type: 'radialBar',
      encode: { name: 'n', value: 'v' },
      innerRadius: '25%',
      outerRadius: '90%',
    }),
  ).toEqual({
    coordinate: { type: 'polar', innerRadius: '25%', outerRadius: '90%' },
    marks: [{ type: 'arc', encode: { angle: 'v', group: 'n', color: 'n' } }],
  });
  expect(compose({ type: 'waffle', encode: { name: 'n', value: 'v' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'rect', encode: { x: 'n', y: 'v', color: 'n' } }],
  });
  expect(
    compose({
      type: 'ohlc',
      encode: { x: 'd', y: 'c', open: 'o', high: 'h', low: 'l', close: 'c' },
    }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'line', encode: { x: 'd', y: 'h' } }],
  });
  expect(compose({ type: 'streamgraph', encode: { x: 'name', y: 'values' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'area', encode: { x: 'name', y: 'values' } }],
  });
  expect(
    compose({ type: 'marimekko', encode: { x: 'column', y: 'value', color: 'segment' } }),
  ).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [{ type: 'rect', encode: { x: 'column', y: 'value', color: 'segment' } }],
  });
  expect(compose({ type: 'contour', encode: { x: 'px', y: 'py' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'area', encode: { x: 'px', y: 'py' } },
      { type: 'line', encode: { x: 'px', y: 'py' } },
    ],
  });
  expect(compose({ type: 'venn', encode: { x: 'key', y: 'value' } })).toEqual({
    coordinate: { type: 'cartesian' },
    marks: [
      { type: 'point', encode: { x: 'key', y: 'value' } },
      { type: 'text', encode: { x: 'key', y: 'value', text: 'key' } },
    ],
  });
});
