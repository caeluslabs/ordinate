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
      (s.type === 'bar' ||
        s.type === 'rangeBar' ||
        s.type === 'waterfall' ||
        s.type === 'boxplot') &&
      s.orientation === 'horizontal',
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
  const points = get<HTMLInputElement>('.points input');
  const radius = get<HTMLInputElement>('.bar-radius input');
  const legend = toggle('legend');
  const grid = toggle('grid');
  const animation = toggle('animation');
  const update = (makePatch: (options: Options) => Patch, field?: HTMLElement) =>
    perform(() => chart.update(makePatch(state().options)), field);

  button('reset-zoom').onclick = () => chart.update({ zoom: state().options.zoom });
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

  return function syncDisplay() {
    const { options, points: store } = state();
    const all = options.series ?? [options];
    const lines = all.filter((s) => s.type === 'line' || s.type === 'radar');
    const curved = all.filter((s) => s.type === 'line' || s.type === 'rangeArea');
    const heatmap = all[0]?.type === 'heatmap';
    const radar = all[0]?.type === 'radar';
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
    button('reset-zoom').hidden = !options.zoom;
    get('.x-axis').hidden = !canSwitchAxis;
    button('category').setAttribute('aria-pressed', String(!time));
    button('time').setAttribute('aria-pressed', String(time));
    const scatter = all.filter((s) => s.type === 'scatter');
    const markers = scatter.length > 0;
    get('.variants').hidden = !canRotate && !line && !curveHost && !stacked && !markers;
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
    legend.checked =
      typeof setting === 'boolean'
        ? setting
        : heatmap || pie || all.filter((s) => s.name !== undefined || s.id).length > 1;
    grid.parentElement!.hidden = pie || heatmap || gauge;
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
  };
}
