import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  OrdinateChart,
  OrdinateError,
  defineOptions,
  token,
  useChart,
  type DrilldownEvent,
  type OrdinateChartProps,
  type OrdinateChartRef,
} from './react.js';
import { renderToSVG } from './server.js';

describe('@caelushq/ordinate/react', () => {
  it('renders bare container and SSR SVG markup cleanly with react-dom/server', () => {
    const options = defineOptions({
      type: 'bar',
      labels: ['Jan', 'Feb'],
      data: [10, 20],
    });
    const bare = renderToStaticMarkup(
      createElement(OrdinateChart as FunctionComponent<OrdinateChartProps<number, never, string>>, {
        options,
        id: 'sales',
        className: 'chart-wrap',
        style: { width: 400, height: 240 },
      }),
    );
    expect(bare).toContain('<div');
    expect(bare).toContain('id="sales"');
    expect(bare).toContain('class="chart-wrap"');
    expect(bare).toContain('width:400px');

    const ssrSvg = renderToSVG(options, { width: 400, height: 240 });
    const withSsr = renderToString(
      createElement(OrdinateChart as FunctionComponent<OrdinateChartProps<number, never, string>>, {
        options,
        ssrSvg,
      }),
    );
    expect(withSsr).toContain('<svg');
    expect(withSsr).toContain('viewBox="0 0 400 240"');
    expect(withSsr).toContain('</svg>');
  });

  it('supports useChart during SSR without DOM globals and preserves shared identity', () => {
    function Demo() {
      const { ref } = useChart({ type: 'line', labels: ['A', 'B'], data: [1, 2] });
      return createElement('div', { ref, className: 'hook-chart' });
    }
    const html = renderToStaticMarkup(createElement(Demo));
    expect(html).toBe('<div class="hook-chart"></div>');
    expect(token('accent-1', 0.5)).toBe('$accent-1/50');
    expect(new OrdinateError('not-rendered', 'missing')).toBeInstanceOf(OrdinateError);
  });

  it('exposes onDrilldown prop and drillTo/drillUp ref typing for drillable charts', () => {
    const options = defineOptions({
      type: 'treemap',
      drilldown: true,
      data: {
        name: 'root',
        children: [{ name: 'A', children: [{ name: 'A1', value: 10 }] }],
      },
    });
    const onDrilldown = (e: DrilldownEvent) => {
      void e.seriesId;
      void e.path;
      void e.node;
    };
    const html = renderToStaticMarkup(
      createElement(OrdinateChart as FunctionComponent<OrdinateChartProps<never, never, string>>, {
        options,
        onDrilldown,
      }),
    );
    expect(html).toContain('<div');
    const _checkRef = (ref: OrdinateChartRef) => {
      ref.drillTo(['A']);
      ref.drillUp();
    };
    void _checkRef;
  });

  it('infers inline record rows in useChart without explicit type arguments', () => {
    function Demo() {
      const { ref, chart } = useChart({
        type: 'bar',
        data: [{ label: 'Q1', amount: 12 }],
        encode: { x: 'label', y: 'amount' },
      });
      chart?.append({ label: 'Q2', amount: 18 });
      return createElement('div', { ref });
    }
    expect(renderToStaticMarkup(createElement(Demo))).toBe('<div></div>');
  });
});
