import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  OrdinateChart,
  defineOptions,
  useChart,
  type ChartOptions,
  type OrdinateChartRef,
} from '@caelushq/ordinate/react';
import { renderToSVG } from '@caelushq/ordinate/server';

function DeclarativeDemo() {
  const [chartType, setChartType] = useState<'bar' | 'line' | 'pie'>('bar');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [events, setEvents] = useState<string[]>([]);

  const pushEvent = useCallback((msg: string) => {
    setEvents((prev) => [msg, ...prev].slice(0, 6));
  }, []);

  const options = useMemo((): ChartOptions<never, string, string> => {
    if (chartType === 'pie') {
      return {
        type: 'pie',
        theme,
        innerRadius: '52%',
        style: { borderRadius: 6 },
        data: [
          { name: 'Web', value: 48 },
          { name: 'Mobile', value: 36 },
          { name: 'API', value: 16 },
        ],
      };
    }
    if (chartType === 'bar') {
      return {
        type: 'bar',
        theme,
        labels: ['Q1', 'Q2', 'Q3', 'Q4'],
        data: [120, 195, 165, 240],
        axes: { y: { min: 0 } },
      };
    }
    return {
      type: 'line',
      theme,
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      data: [45, 72, 64, 91],
      axes: { y: { min: 0 } },
      smooth: true,
      area: { style: { opacity: 0.14 } },
    };
  }, [chartType, theme]);

  return (
    <section className={`react-card${theme === 'dark' ? ' dark' : ''}`} id="demo-declarative">
      <header>
        <h2>1. Declarative &lt;OrdinateChart&gt; &amp; Events</h2>
        <p>Memoized options trigger replace(); callback refs never recreate the chart.</p>
      </header>
      <div className="react-controls">
        {(['bar', 'line', 'pie'] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={chartType === t}
            onClick={() => setChartType(t)}
          >
            {t}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={theme === 'dark'}
          onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        >
          {theme === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
      </div>
      <div className="react-stage">
        <OrdinateChart<never, string, string>
          options={options}
          style={{ width: '100%', height: '100%' }}
          onRendered={(e) => pushEvent(`rendered rev=${e.revision}`)}
          onClick={(e) => pushEvent(`click index=${e.dataIndex} val=${String(e.value)}`)}
          onPointerEnter={(e) => pushEvent(`enter index=${e.dataIndex}`)}
        />
      </div>
      <pre className="react-log" role="region" tabIndex={0} aria-label="Declarative event log">
        {events.length ? events.join('\n') : 'Interact with the chart to see events.'}
      </pre>
    </section>
  );
}

const streamY = (i: number) => Math.round(50 + Math.sin(i * 0.28) * 28 + Math.cos(i * 0.11) * 14);

function StreamingRefDemo() {
  const ref = useRef<OrdinateChartRef<[number, number], 'x' | 'y', 'live'>>(null);
  const seqRef = useRef(30);
  const [running, setRunning] = useState(false);
  const [sent, setSent] = useState(30);
  const [zoomText, setZoomText] = useState('full');
  const [svgBytes, setSvgBytes] = useState<number | null>(null);

  const initialOptions = useMemo(
    () =>
      defineOptions({
        type: 'line',
        id: 'live',
        data: Array.from({ length: 30 }, (_, i) => [i, streamY(i)] as const),
        stream: { maxPoints: 120 },
        animation: false,
        zoom: true,
        area: { style: { opacity: 0.12 } },
        axes: { x: { title: 'Sample' }, y: { min: 0, max: 100 } },
      }),
    [],
  );

  const pushPoints = useCallback((count: number) => {
    const start = seqRef.current;
    const batch = Array.from({ length: count }, (_, i) => [start + i, streamY(start + i)] as const);
    seqRef.current += count;
    ref.current?.append(batch);
    setSent(seqRef.current);
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => pushPoints(1), 160);
    return () => window.clearInterval(id);
  }, [running, pushPoints]);

  return (
    <section className="react-card" id="demo-stream">
      <header>
        <h2>2. Imperative Ref Streaming &amp; Zoom</h2>
        <p>Push batches via ref.current.append() with zero React re-renders of options.</p>
      </header>
      <div className="react-controls">
        <button
          type="button"
          className={running ? '' : 'primary'}
          onClick={() => setRunning((v) => !v)}
        >
          {running ? 'Pause' : 'Start stream'}
        </button>
        <button type="button" onClick={() => pushPoints(25)}>
          Burst +25
        </button>
        <button
          type="button"
          onClick={() => {
            const end = seqRef.current - 1;
            ref.current?.setZoom({ x: [Math.max(0, end - 30), end] });
          }}
        >
          Last 30
        </button>
        <button type="button" onClick={() => ref.current?.resetZoom()}>
          Reset zoom
        </button>
        <button
          type="button"
          onClick={async () => {
            const svg = await ref.current?.export('svg');
            if (svg) setSvgBytes(svg.length);
          }}
        >
          Export SVG
        </button>
      </div>
      <div className="react-stage">
        <OrdinateChart<[number, number], 'x' | 'y', 'live'>
          ref={ref}
          options={initialOptions}
          style={{ width: '100%', height: '100%' }}
          onZoom={(e) => {
            const rx = e.ranges['x'];
            setZoomText(e.reset || !rx ? 'full' : `${Math.round(rx[0])}–${Math.round(rx[1])}`);
          }}
        />
      </div>
      <div className="react-meta">
        <span>Points sent: {sent}</span>
        <span>Zoom: {zoomText}</span>
        {svgBytes !== null && <span>SVG export: {svgBytes} B</span>}
      </div>
    </section>
  );
}

function SsrHydrationDemo() {
  const [hydratedMode, setHydratedMode] = useState(true);
  const [mountKey, setMountKey] = useState(1);

  const options = useMemo(
    () => ({
      type: 'bar' as const,
      locale: 'en-US',
      labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      data: [38, 64, 52, 81, 73],
      axes: { y: { min: 0, max: 100 } },
    }),
    [],
  );

  const ssrSvg = useMemo(
    () => renderToSVG(options, { width: 520, height: 260, background: '#ffffff' }),
    [options],
  );

  return (
    <section className="react-card" id="demo-ssr">
      <header>
        <h2>3. Live SSR Hydration (@caelushq/ordinate/server)</h2>
        <p>Server renders pure SVG first; &lt;OrdinateChart ssrSvg&gt; mounts Canvas over it.</p>
      </header>
      <div className="react-controls">
        <button type="button" aria-pressed={!hydratedMode} onClick={() => setHydratedMode(false)}>
          SSR SVG only
        </button>
        <button type="button" aria-pressed={hydratedMode} onClick={() => setHydratedMode(true)}>
          Hydrated Canvas
        </button>
        <button type="button" onClick={() => setMountKey((k) => k + 1)}>
          Remount
        </button>
      </div>
      <div className="react-stage">
        {hydratedMode ? (
          <OrdinateChart<number, 'y', string>
            key={mountKey}
            options={options}
            ssrSvg={ssrSvg}
            style={{ width: '100%', height: '100%' }}
          />
        ) : (
          <div
            key={mountKey}
            data-testid="ssr-preview"
            role="img"
            aria-label={options
              .labels!.map((label, i) => label + ': ' + options.data[i])
              .join(', ')}
            style={{ width: '100%', height: '100%' }}
            dangerouslySetInnerHTML={{ __html: ssrSvg }}
          />
        )}
      </div>
      <div className="react-meta">
        <span>SSR SVG size: {ssrSvg.length} B</span>
        <span>Mode: {hydratedMode ? 'Hydrated' : 'Server SVG only'}</span>
      </div>
    </section>
  );
}

const RAW_LATENCY = [
  { t: '00:00', ms: 34 },
  { t: '02:00', ms: 46 },
  { t: '04:00', ms: 58 },
  { t: '06:00', ms: 79 },
  { t: '08:00', ms: 94 },
  { t: '10:00', ms: 82 },
  { t: '12:00', ms: 61 },
  { t: '14:00', ms: 41 },
  { t: '16:00', ms: 37 },
];

type LatencyRow = { t: string; ms: number; status: keyof typeof statusColors };

const statusColors = { Normal: '#15803d', Elevated: '#a16207', Alert: '#b91c1c' };
const classify = (threshold: number): LatencyRow[] =>
  RAW_LATENCY.map((p) => ({
    ...p,
    status: p.ms >= threshold ? 'Alert' : p.ms >= threshold - 20 ? 'Elevated' : 'Normal',
  }));

// Encoded palette indices follow the first occurrence of each category.
function latencyData(threshold: number) {
  const data = classify(threshold);
  const palette = [...new Set(data.map((row) => statusColors[row.status]))];
  return { data, palette };
}

function UseChartLineColorDemo() {
  const [threshold, setThreshold] = useState(75);
  const [smooth, setSmooth] = useState(true);
  const [area, setArea] = useState(true);

  const initialOptions = useMemo(
    () =>
      defineOptions<LatencyRow>({
        type: 'line',
        ...latencyData(75),
        encode: { x: 't', y: 'ms', color: 'status' },
        smooth: true,
        area: { style: { opacity: 0.14 } },
        axes: { y: { title: 'ms', min: 0, max: 100 } },
      }),
    [],
  );

  const { ref, chart } = useChart<LatencyRow, never, string>(initialOptions);

  useEffect(() => {
    if (!chart) return;
    chart.update({
      ...latencyData(threshold),
      ...({
        smooth: smooth ? true : false,
        area: area ? { style: { opacity: 0.14 } } : false,
      } as object),
    });
  }, [chart, threshold, smooth, area]);

  const alertCount = useMemo(
    () => RAW_LATENCY.filter((p) => p.ms >= threshold).length,
    [threshold],
  );

  return (
    <section className="react-card" id="demo-hook">
      <header>
        <h2>4. useChart Hook &amp; Conditional Line Colors</h2>
        <p>Live threshold updates line strokes, area bands, markers, and tooltip swatches.</p>
      </header>
      <div className="react-controls">
        <label>
          Alert threshold: <strong>{threshold} ms</strong>
          <input
            type="range"
            aria-valuetext={threshold + ' milliseconds'}
            min={35}
            max={95}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
        </label>
        <button type="button" aria-pressed={smooth} onClick={() => setSmooth((v) => !v)}>
          Smooth
        </button>
        <button type="button" aria-pressed={area} onClick={() => setArea((v) => !v)}>
          Area
        </button>
      </div>
      <div className="react-stage">
        <div ref={ref} style={{ width: '100%', height: '100%' }} />
      </div>
      <div className="react-meta">
        <span role="status">Points in Alert: {alertCount}</span>
      </div>
      <details>
        <summary>Latency by time and status</summary>
        <div className="react-table-wrap">
          <table>
            <caption>Latency and threshold status</caption>
            <thead>
              <tr>
                <th>Time</th>
                <th>Latency</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {classify(threshold).map((row) => (
                <tr key={row.t}>
                  <th scope="row">{row.t}</th>
                  <td>{row.ms} ms</td>
                  <td>{row.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

export function App() {
  return (
    <main className="react-shell" id="demos" tabIndex={-1}>
      <div className="react-hero">
        <h1>React &amp; SSR Interactive Playground</h1>
        <p>
          Live React 19 StrictMode demos powered by <code>@caelushq/ordinate/react</code> and{' '}
          <code>@caelushq/ordinate/server</code>. Every chart disposes cleanly across double-mounts.
        </p>
      </div>
      <div className="react-grid">
        <DeclarativeDemo />
        <StreamingRefDemo />
        <SsrHydrationDemo />
        <UseChartLineColorDemo />
      </div>
    </main>
  );
}
