import type {
  AxisOptions,
  ChartPatch,
  LineSeriesOption,
  RadarSeriesOption,
  ScatterStyle,
} from '@caelushq/ordinate';
import { resizeData, type Options, type PointStore, type Preview } from './datasets.js';
import type { Example, ExampleRow } from './examples.js';

type Patch = ChartPatch<ExampleRow, string>;
type Line = LineSeriesOption<ExampleRow> | RadarSeriesOption;
type Area = NonNullable<Line['area']>;
type AreaSettings = ReadonlyMap<string | number, Area>;
export interface DisplayState {
  options: Options;
  points: PointStore | undefined;
  areas: AreaSettings;
}

// Keep the previous fill style with each undo snapshot while Area fill is off.
export function areaSettings(options: Options, previous?: AreaSettings): AreaSettings {
  const areas = new Map<string | number, Area>();
  (options.series ?? [options]).forEach((series, i) => {
    if (series.type !== 'line' && series.type !== 'radar') return;
    const key = series.id ?? i;
    const area = series.area || previous?.get(key);
    if (area) areas.set(key, area);
  });
  return areas;
}

function changeAreas(chart: Preview, { options, areas }: DisplayState, value: boolean | number) {
  function updated(line: Line, index: number): Area {
    if (typeof value === 'boolean') {
      if (!value) return false;
      return areas.get(line.id ?? index) ?? { style: { opacity: line.stack ? 0.42 : 0.14 } };
    }
    const style = typeof line.area === 'object' ? line.area.style : undefined;
    return { style: { ...style, opacity: value } };
  }

  // Pasted examples may omit IDs. Only series with IDs can be patched in place.
  const series = options.series ?? [options];
  const changes = series.map((s, i) =>
    (s.type === 'line' || s.type === 'radar') && (typeof value === 'boolean' || s.area)
      ? { ...s, area: updated(s, i) }
      : s,
  );
  if (changes.every((s) => s.id)) {
    chart.update({
      series: changes.flatMap((s, i) => (s === series[i] ? [] : [{ id: s.id!, area: s.area }])),
    });
  } else if (options.series) {
    chart.replace({ ...options, series: [changes[0]!, ...changes.slice(1)] });
  } else if (options.type === 'line' || options.type === 'radar') {
    chart.replace({ ...options, area: updated(options, 0) });
  }
}

function horizontal(options: Options) {
  return (options.series ?? [options]).every(
    (s) =>
      ((s.type === 'bar' ||
        s.type === 'rangeBar' ||
        s.type === 'waterfall' ||
        s.type === 'boxplot' ||
        s.type === 'violin' ||
        s.type === 'errorBar') &&
        s.orientation === 'horizontal') ||
      (s.type === 'dumbbell' && s.orientation !== 'vertical'),
  );
}

// A bar rotation swaps the physical axes, including their formats, bounds,
// gridlines, and reference lines. Reset missing fields when patching the old axis.
function swapAxis(
  axis: AxisOptions | undefined,
  destination: AxisOptions | undefined,
  defaultGrid: boolean,
) {
  const positions = { top: 'right', right: 'top', left: 'bottom', bottom: 'left' } as const;
  return {
    ...Object.fromEntries(Object.keys(destination ?? {}).map((key) => [key, null])),
    ...axis,
    ...(axis?.position && { position: positions[axis.position] }),
    grid: axis?.grid ?? defaultGrid,
  };
}

function rotate(options: Options, orientation: 'horizontal' | 'vertical'): Patch {
  const { x, y } = options.axes ?? {};
  return {
    axes: { x: swapAxis(y, x, true), y: swapAxis(x, y, false) },
    annotations: options.annotations?.map((a) => ({
      ...a,
      axis: a.axis === 'x' ? 'y' : a.axis === 'y' ? 'x' : a.axis,
    })),
    series: (options.series ?? [options]).map((s) => ({ id: s.id!, orientation })),
  };
}

function setStack(options: Options, percent: boolean): Patch {
  const axis = horizontal(options) ? 'x' : 'y';
  const title = options.axes?.[axis]?.title;
  return {
    axes: {
      [axis]: { title: percent ? (title ?? 'Share (%)') : title === 'Share (%)' ? null : title },
    },
    series: (options.series ?? [options]).map((s) => ({
      id: s.id!,
      stackMode: percent ? 'percent' : 'normal',
    })),
  };
}

export function createDisplay(
  card: HTMLElement,
  chart: Preview,
  example: Example,
  state: () => DisplayState,
  perform: (change: () => void, field?: HTMLElement) => void,
) {
  const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
    card.querySelector<T>(selector)!;
  const button = (name: string) => get<HTMLButtonElement>(`[data-action="${name}"]`);
  const toggle = (key: string) => get<HTMLInputElement>(`[data-display="${key}"]`);
  const shape = get<HTMLSelectElement>('.marker-shape select');
  const markerSize = get<HTMLInputElement>('.marker-size input');
  const markerOpacity = get<HTMLInputElement>('.marker-opacity input');
  const curve = get<HTMLSelectElement>('.curves select');
  const fill = get<HTMLInputElement>('.area-fill input');
  const opacity = get<HTMLInputElement>('.area-opacity input');
  const maximum = get<HTMLInputElement>('.radar-max input');
  const streamWindow = get<HTMLInputElement>('.stream-window input');
  const streamControls = get('.stream-controls');
  const streamToggle = button('stream-toggle');
  const streamReading = get('.stream-reading');
  const zoomPresets = get('.zoom-presets');
  const zoomReading = get('.zoom-reading');
  const points = get<HTMLInputElement>('.points input');
  const radius = get<HTMLInputElement>('.bar-radius input');
  const legend = toggle('legend');
  const grid = toggle('grid');
  const animation = toggle('animation');
  const update = (makePatch: (options: Options) => Patch, field?: HTMLElement) =>
    perform(() => chart.update(makePatch(state().options)), field);

  let streamTimer: number | undefined;
  let nextX = 0;
  let bufferedCount = 0;
  let lastOptions: Options | undefined;

  const formatBound = (n: number) =>
    (Math.abs(n) >= 100 ? Math.round(n) : Number(n.toFixed(1))).toLocaleString('en-US');

  function updateStreamReading() {
    const maxPoints = state().options.stream?.maxPoints;
    streamReading.textContent = maxPoints ? `${bufferedCount} / ${maxPoints} pts` : '';
  }

  function seedStreamState(options: Options) {
    const first = (options.series ?? [options])[0];
    const data = first && 'data' in first && Array.isArray(first.data) ? first.data : [];
    bufferedCount = data.length;
    const last = data.at(-1);
    const step = example.stream?.step ?? 1;
    if (Array.isArray(last) && typeof last[0] === 'number') {
      nextX = last[0] + step;
    } else if (last instanceof Date) {
      nextX = last.getTime() + step;
    } else {
      nextX = data.length * step;
    }
    if (options.stream) bufferedCount = Math.min(options.stream.maxPoints, bufferedCount);
    updateStreamReading();
  }

  function stopStream() {
    if (streamTimer !== undefined) {
      window.clearInterval(streamTimer);
      streamTimer = undefined;
    }
    streamToggle.setAttribute('aria-pressed', 'false');
    streamToggle.textContent = 'Start stream';
  }

  function appendPoints(count: number) {
    const { options } = state();
    const maxPoints = options.stream?.maxPoints;
    if (!maxPoints) return;
    const step = example.stream?.step ?? 1;
    const sample =
      example.stream?.sample ??
      ((x: number, si: number) => Number((50 + Math.sin(x * 0.4 + si) * 25).toFixed(1)));
    const all = options.series ?? [options];
    const startX = nextX;
    try {
      if (all.length === 1) {
        const pts = Array.from(
          { length: count },
          (_, i) => [startX + i * step, sample(startX + i * step, 0)] as const,
        );
        chart.append(count === 1 ? pts[0]! : pts);
      } else {
        all.forEach((s, si) => {
          if (!s.id) return;
          const pts = Array.from(
            { length: count },
            (_, i) => [startX + i * step, sample(startX + i * step, si)] as const,
          );
          chart.append(s.id, count === 1 ? pts[0]! : pts);
        });
      }
      nextX = startX + count * step;
      bufferedCount = Math.min(maxPoints, bufferedCount + count);
      updateStreamReading();
    } catch (e) {
      stopStream();
      get('.error').textContent = e instanceof Error ? e.message : String(e);
    }
  }

  streamToggle.onclick = () => {
    if (streamTimer !== undefined) {
      stopStream();
      return;
    }
    streamToggle.setAttribute('aria-pressed', 'true');
    streamToggle.textContent = 'Pause stream';
    streamTimer = window.setInterval(() => {
      if (!document.hidden) appendPoints(1);
    }, 180);
  };
  button('stream-one').onclick = () => appendPoints(1);
  button('stream-batch').onclick = () => appendPoints(10);
  streamWindow.onchange = () => {
    const value = Math.round(streamWindow.valueAsNumber);
    if (!Number.isFinite(value) || value < 1) return;
    update(() => ({ stream: { maxPoints: value } }), streamWindow);
  };

  if (example.zoomPresets?.length) {
    for (const preset of example.zoomPresets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'button';
      btn.textContent = preset.label;
      btn.onclick = () => chart.setZoom({ x: preset.range });
      zoomPresets.append(btn);
    }
  }

  let windowX: readonly [number, number] | undefined;
  // The numeric signal demos have a uniform sample step. Use the same public
  // setZoom path as the presets so touch users need neither dragging nor pinching.
  if (example.zoomPresets || example.stream) {
    for (const [label, scale, offset] of [
      ['Zoom in', 0.5, 0],
      ['Zoom out', 2, 0],
      ['Pan left', 1, -0.25],
      ['Pan right', 1, 0.25],
    ] as const) {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'button';
      control.textContent = label;
      control.onclick = () => {
        const step = example.stream?.step ?? 1;
        const [lo, hi] = windowX ?? [nextX - bufferedCount * step, nextX - step];
        const span = hi - lo;
        const center = lo + span * (0.5 + offset);
        const half = (span * scale) / 2;
        if (center - half < center + half) chart.setZoom({ x: [center - half, center + half] });
      };
      zoomPresets.append(control);
    }
  }

  chart.on('zoom', ({ ranges, reset }) => {
    const xRange = ranges['x'];
    windowX = reset ? undefined : xRange;
    zoomReading.textContent =
      reset || !xRange ? 'Full view' : `X: ${formatBound(xRange[0])}–${formatBound(xRange[1])}`;
  });

  button('reset-zoom').onclick = () => chart.resetZoom();
  for (const mode of ['category', 'time'] as const) {
    const control = button(mode);
    control.onclick = () => {
      if (control.getAttribute('aria-pressed') === 'true') return;
      perform(() => {
        const { points } = state();
        if (!points?.axisLabels) return;
        chart.update({
          zoom: mode === 'time' ? true : null,
          labels: points.axisLabels[mode].slice(0, points.visible),
          axes: {
            x:
              mode === 'time'
                ? { type: 'time' }
                : { type: 'category', format: null, min: null, max: null },
          },
        });
      });
    };
  }

  for (const direction of ['horizontal', 'vertical'] as const) {
    button(direction).onclick = () => {
      if (horizontal(state().options) === (direction === 'horizontal')) return;
      update((options) => rotate(options, direction));
    };
  }
  for (const mode of ['normal', 'percent']) {
    const control = button(mode);
    control.onclick = () => {
      if (control.getAttribute('aria-pressed') === 'true') return;
      update((options) => setStack(options, mode === 'percent'));
    };
  }
  function changeMarkers(style: ScatterStyle, field?: HTMLInputElement) {
    perform(() => {
      const { options } = state();
      const scatter = (options.series ?? [options]).filter((s) => s.type === 'scatter');
      if (scatter.every((s) => s.id)) {
        chart.update({ series: scatter.map((s) => ({ id: s.id!, style })) });
      } else if (options.series) {
        const series = options.series.map((s) =>
          s.type === 'scatter' ? { ...s, style: { ...s.style, ...style } } : s,
        );
        chart.replace({ ...options, series: [series[0]!, ...series.slice(1)] });
      } else if (options.type === 'scatter') {
        chart.replace({ ...options, style: { ...options.style, ...style } });
      }
    }, field);
  }
  shape.onchange = () =>
    changeMarkers({ shape: shape.value as NonNullable<ScatterStyle['shape']> });
  markerSize.oninput = () => changeMarkers({ radius: markerSize.valueAsNumber }, markerSize);
  markerOpacity.oninput = () =>
    changeMarkers({ opacity: markerOpacity.valueAsNumber / 100 }, markerOpacity);
  curve.onchange = () =>
    update((options) => {
      const settings =
        curve.value === 'step'
          ? { smooth: null, step: 'after' as const }
          : { smooth: curve.value === 'smooth', step: null };
      return {
        series: (options.series ?? [options])
          .filter((s) => s.type === 'line' || s.type === 'rangeArea')
          .map((s) => ({ id: s.id!, ...settings })),
      };
    });
  fill.onchange = () => perform(() => changeAreas(chart, state(), fill.checked));
  opacity.oninput = () =>
    perform(() => changeAreas(chart, state(), opacity.valueAsNumber / 100), opacity);
  maximum.onchange = () =>
    update(
      () => ({ radar: { max: maximum.value === '' ? null : maximum.valueAsNumber } }),
      maximum,
    );
  points.oninput = () =>
    perform(() => {
      const store = state().points;
      if (store) resizeData(chart, store, points.valueAsNumber, example.range);
    }, points);
  radius.oninput = () =>
    update(
      (options) => ({
        series: (options.series ?? [options])
          .filter(
            (s) =>
              s.type === 'bar' ||
              s.type === 'histogram' ||
              s.type === 'rangeBar' ||
              s.type === 'candlestick' ||
              s.type === 'waterfall',
          )
          .map((s) => ({
            id: s.id!,
            style: { borderRadius: radius.valueAsNumber },
          })),
      }),
      radius,
    );
  legend.onchange = () => update(() => ({ legend: { enabled: legend.checked } }));
  animation.onchange = () => update(() => ({ animation: animation.checked }));
  grid.onchange = () =>
    update((options) =>
      (options.series ?? [options])[0]?.type === 'radar'
        ? { radar: { grid: grid.checked } }
        : {
            axes: {
              x: {
                grid:
                  grid.checked &&
                  (horizontal(options) ||
                    (options.series ?? [options]).some((s) => s.type === 'scatter')),
              },
              y: { grid: grid.checked && !horizontal(options) },
            },
          },
    );

  function syncDisplay(reseed = false) {
    const { options, points: store } = state();
    const all = options.series ?? [options];
    const lines = all.filter((s) => s.type === 'line' || s.type === 'radar');
    const curved = all.filter((s) => s.type === 'line' || s.type === 'rangeArea');
    const heatmap = all[0]?.type === 'heatmap' || all[0]?.type === 'calendar';
    const geoMap = all[0]?.type === 'map';
    const radar = all[0]?.type === 'radar';
    const streaming = Boolean(options.stream);
    const hasZoom = Boolean(options.zoom);
    const hasPresets = zoomPresets.childElementCount > 0 && hasZoom;
    if (lastOptions === undefined || reseed) {
      lastOptions = options;
      seedStreamState(options);
      windowX = undefined;
      zoomReading.textContent = 'Full view';
    } else if (options !== lastOptions) {
      lastOptions = options;
      if (options.stream) {
        bufferedCount = Math.min(options.stream.maxPoints, bufferedCount);
        updateStreamReading();
      }
    }
    const bars = all.filter(
      (s) =>
        s.type === 'bar' ||
        s.type === 'histogram' ||
        s.type === 'rangeBar' ||
        s.type === 'candlestick' ||
        s.type === 'waterfall',
    );
    const line = lines[0];
    const curveHost = curved[0];
    const bar = bars[0];
    const editable = all.every((s) => s.id);
    const canRotate =
      editable &&
      all.every(
        (s) =>
          (s.type === 'bar' ||
            s.type === 'rangeBar' ||
            s.type === 'waterfall' ||
            s.type === 'boxplot') &&
          !s.encode &&
          !s.axis,
      );
    const stacked = editable && all.every((s) => s.stack && s.stack === all[0]!.stack);
    const percent = all[0]!.stackMode === 'percent';
    const rotated = horizontal(options);
    const canSwitchAxis = Boolean(store?.axisLabels) && lines.length === all.length;
    const time = options.axes?.x?.type === 'time';
    streamControls.hidden = !streaming;
    get('.stream-window').hidden = !streaming;
    if (streaming && options.stream) streamWindow.value = String(options.stream.maxPoints);
    zoomPresets.hidden = !hasPresets;
    zoomReading.hidden = !hasZoom;
    button('reset-zoom').hidden = !hasZoom;
    get('.x-axis').hidden = !canSwitchAxis;
    button('category').setAttribute('aria-pressed', String(!time));
    button('time').setAttribute('aria-pressed', String(time));
    const scatter = all.filter((s) => s.type === 'scatter');
    const markers = scatter.length > 0;
    get('.variants').hidden =
      !canRotate &&
      !line &&
      !curveHost &&
      !stacked &&
      !markers &&
      !streaming &&
      !hasZoom &&
      !options.brush;
    get('.marker-shape').hidden =
      get('.marker-size').hidden =
      get('.marker-opacity').hidden =
        !markers;
    if (markers) {
      const shapes = scatter.map((s) => s.style?.shape ?? 'circle');
      shape.value = shapes.every((v) => v === shapes[0]) ? shapes[0]! : 'mixed';
      const setMarker = (input: HTMLInputElement, values: number[], suffix: string) => {
        const first = values[0]!;
        const reading = values.every((v) => v === first) ? first + suffix : 'Mixed';
        input.value = String(first);
        input.setAttribute('aria-valuetext', reading);
        input.parentElement!.querySelector('.reading')!.textContent = reading;
      };
      const bubble = scatter.some((s) => s.encode?.size);
      const label = bubble ? 'Max radius' : 'Point radius';
      get('.marker-size span').textContent = label;
      markerSize.setAttribute('aria-label', label);
      const sizes = scatter.map((s) => s.style?.radius ?? (s.encode?.size ? 20 : 4));
      markerSize.max = String(Math.max(bubble ? 36 : 16, ...sizes));
      setMarker(markerSize, sizes, ' px');
      setMarker(
        markerOpacity,
        scatter.map((s) => Math.round(100 * (s.style?.opacity ?? 1))),
        '%',
      );
    }
    get('.orientation').hidden = !canRotate;
    button('vertical').setAttribute('aria-pressed', String(!rotated));
    button('horizontal').setAttribute('aria-pressed', String(rotated));
    get('.stacking').hidden = !stacked;
    button('normal').setAttribute('aria-pressed', String(!percent));
    button('percent').setAttribute('aria-pressed', String(percent));
    get('.curves').hidden = radar || !editable || !curveHost;
    get('.area-fill').hidden = !line;
    curve.value = curveHost?.step ? 'step' : curveHost?.smooth ? 'smooth' : 'linear';
    const fills = lines.filter((s) => s.area);
    fill.checked = fills.length > 0 && fills.length === lines.length;
    fill.indeterminate = fills.length > 0 && !fill.checked;
    get('.area-opacity').hidden = !fills.length;
    if (fills.length) {
      // The line compiler defaults to 15% for area: true and omitted opacity.
      const percentages = fills.map(({ area }) =>
        Math.round(100 * (typeof area === 'object' ? (area.style?.opacity ?? 0.15) : 0.15)),
      );
      const first = percentages[0]!;
      const reading = percentages.every((p) => p === first) ? first + '%' : 'Mixed';
      opacity.value = String(first);
      opacity.setAttribute('aria-valuetext', reading);
      get('.area-opacity .reading').textContent = reading;
    }
    get('.bar-radius').hidden = !bar || !editable;
    const size = bar?.style?.borderRadius ?? 0;
    radius.max = String(Math.max(24, size));
    radius.value = String(size);
    get('.bar-radius .reading').textContent = size + ' px';
    get('.radar-max').hidden = !radar;
    if (radar) maximum.value = String(options.radar?.max ?? '');
    points.min = radar ? '3' : '2';
    get('.points').hidden = !store || store.labels.length <= Number(points.min);
    if (store) {
      points.max = String(store.labels.length);
      points.value = String(store.visible);
      get('.points .reading').textContent = points.value;
    }
    const setting = typeof options.legend === 'object' ? options.legend.enabled : options.legend;
    const pie = all.some((s) => s.type === 'pie');
    const gauge = all.some((s) => s.type === 'gauge');
    const internalLegendTypes = new Set([
      'gantt',
      'parallel',
      'network',
      'timeline',
      'waffle',
      'streamgraph',
      'marimekko',
    ]);
    const isPartialRadialBar = (s: (typeof all)[number]) =>
      s.type === 'radialBar' && Math.abs((s.endAngle ?? 360) - (s.startAngle ?? 0)) <= 300;
    const hasNoLegend = all.every(
      (s) =>
        s.type === 'chord' || s.type === 'venn' || s.type === 'contour' || isPartialRadialBar(s),
    );
    const hasInternalLegend = all.some(
      (s) => internalLegendTypes.has(s.type) || (s.type === 'radialBar' && !isPartialRadialBar(s)),
    );
    legend.parentElement!.hidden = hasNoLegend;
    legend.checked =
      typeof setting === 'boolean'
        ? setting
        : heatmap ||
          geoMap ||
          pie ||
          hasInternalLegend ||
          all.filter((s) => s.name !== undefined || s.id).length > 1;
    grid.parentElement!.hidden =
      pie ||
      heatmap ||
      geoMap ||
      gauge ||
      all.some(
        (s) =>
          s.type === 'treemap' ||
          s.type === 'sunburst' ||
          s.type === 'sankey' ||
          s.type === 'funnel' ||
          s.type === 'polarBar' ||
          s.type === 'bullet' ||
          s.type === 'calendar' ||
          s.type === 'gantt' ||
          s.type === 'tree' ||
          s.type === 'parallel' ||
          s.type === 'network' ||
          s.type === 'chord' ||
          s.type === 'pack' ||
          s.type === 'icicle' ||
          s.type === 'timeline' ||
          s.type === 'radialBar' ||
          s.type === 'waffle' ||
          s.type === 'streamgraph' ||
          s.type === 'marimekko' ||
          s.type === 'venn',
      );
    grid.checked = radar
      ? options.radar?.grid !== false
      : options.axes?.y?.grid !== false || Boolean(options.axes?.x?.grid);
    animation.checked = options.animation !== false;
    get('.description').textContent =
      canSwitchAxis && time
        ? 'Scroll or pinch to zoom. Drag to pan.'
        : stacked && percent
          ? 'Hover for counts. Hide a series in the legend to recalculate each share.'
          : example.description;
  }

  return { sync: syncDisplay, stopStream };
}
