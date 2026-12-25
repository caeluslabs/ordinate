import { Chart } from '@caelushq/ordinate/core';
import { useRef } from 'react';
import {
  OrdinateChart,
  useChart,
  type DrilldownEvent,
  type OrdinateChartRef,
} from '@caelushq/ordinate/react';
import { renderToSVG } from '@caelushq/ordinate/server';
const options = { type: 'bar', labels: ['A'], data: [1] } as const;
const ssrSvg = renderToSVG(options);
export function App() {
  const { ref } = useChart(options);
  const chartRef = useRef<OrdinateChartRef>(null);
  const onDrilldown = (e: DrilldownEvent) => {
    void e.path;
    chartRef.current?.drillTo(e.path);
    chartRef.current?.drillUp();
  };
  return (
    <>
      <OrdinateChart<never>
        ref={chartRef}
        options={options}
        ssrSvg={ssrSvg}
        onDrilldown={onDrilldown}
      />
      <div ref={ref} />
    </>
  );
}

export function Modular() {
  const { ref, chart } = useChart({ series: [{ ...options, id: 'orders' }] }, undefined, Chart);
  chart?.append('orders', [2]);
  // @ts-expect-error The constructor override must preserve inferred series IDs.
  chart?.append('unknown', [2]);
  // @ts-expect-error A constructor returning an unrelated instance is invalid.
  const invalid = <OrdinateChart options={options} chartClass={Date} />;
  void invalid;
  return (
    <>
      <OrdinateChart options={options} chartClass={Chart} />
      <div ref={ref} />
    </>
  );
}
