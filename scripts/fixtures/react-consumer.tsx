import { useRef } from 'react';
import { OrdinateChart, useChart, type OrdinateChartRef } from '@caelushq/ordinate/react';
import { renderToSVG } from '@caelushq/ordinate/server';
const options = { type: 'bar', labels: ['A'], data: [1] } as const;
const ssrSvg = renderToSVG(options);
export function App() {
  const { ref } = useChart(options);
  const chartRef = useRef<OrdinateChartRef>(null);
  return (
    <>
      <OrdinateChart<never> ref={chartRef} options={options} ssrSvg={ssrSvg} />
      <div ref={ref} />
    </>
  );
}
