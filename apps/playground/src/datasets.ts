import type {
  Chart,
  ChartOptions,
  FullOptions,
  NumericData,
  PieData,
  PointData,
  SeriesOption,
} from '@caelushq/ordinate';
import type { Example, ExampleRow } from './examples.js';

export type Preview = Chart<ExampleRow, string>;
export type Options = ChartOptions<ExampleRow>;
type Series = SeriesOption<ExampleRow>;
type Value = number | null;
export type Label = string | number | Date;

interface Column {
  name: string;
  values: NumericData;
  percent?: boolean;
  percentStack?: boolean;
}

// A projection of the chart's current data. All writes create fresh arrays:
// the engine shares data references with getOption() and our undo snapshots.
export interface Grid {
  labels: readonly Label[];
  labelTitle: string;
  columns: Column[];
  slices: boolean;
  count: number;
  save(chart: Preview, labels: readonly Label[], values: NumericData[]): void;
  add(chart: Preview, values: NumericData): void;
  remove(chart: Preview, index: number): void;
}

const nameOf = (series: Series, i: number) => series.name ?? series.id ?? `Series ${i + 1}`;

function nextNumber(names: readonly string[], prefix: string): number {
  let n = names.length + 1;
  while (names.includes(prefix + n)) n++;
  return n;
}

function removeSeries(chart: Preview, index: number, field?: string) {
  const options = chart.getOption();
  if (!options.series || options.series.length < 2) return;
  const series = options.series.filter((_, i) => index !== i);
  const data =
    field && options.data
      ? options.data.map((row) => {
          const next = { ...row };
          delete next[field];
          return next;
        })
      : options.data;
  chart.replace({ ...options, ...(data && { data }), series: [series[0]!, ...series.slice(1)] });
}

function pieGrid(data: PieData | NumericData, categories?: readonly Label[]): Grid {
  const named = typeof data[0] === 'object' && data[0] !== null;
  const labels = named
    ? (data as PieData).map((item) => item.name)
    : (categories ?? data.map((_, i) => String(i)));
  const column = named ? (data as PieData).map((item) => item.value) : (data as NumericData);
  function write(chart: Preview, keys: readonly Label[], values: NumericData) {
    if (named) {
      chart.update({ data: keys.map((name, i) => ({ name: String(name), value: values[i]! })) });
    } else {
      chart.update({ labels: keys, data: values });
    }
  }
  return {
    labels,
    labelTitle: 'Slice',
    slices: true,
    count: data.length,
    columns: [{ name: 'Value', values: column }],
    save(chart, labels, values) {
      write(chart, labels, values[0]!);
    },
    add(chart, values) {
      const prefix = named ? 'Device ' : 'Slice ';
      const name = prefix + nextNumber(labels.map(String), prefix);
      write(chart, [...labels, name], [...column, values[0]!]);
    },
    remove(chart, index) {
      write(
        chart,
        labels.filter((_, i) => i !== index),
        column.filter((_, i) => i !== index),
      );
    },
  };
}

function seriesId(series: readonly Series[], prefix = 'dataset-'): string {
  return (
    prefix +
    nextNumber(
      series.map((s) => s.id ?? ''),
      prefix,
    )
  );
}

function recordGrid(series: readonly Series[], rows: readonly ExampleRow[]): Grid | undefined {
  const first = series[0]!;
  if (first.type === 'pie' || !first.encode) return;
  const labelKey = first.encode.x;
  const fields: string[] = [];
  const columns: Column[] = [];
  for (const item of series) {
    if (item.type === 'pie' || !item.encode || item.encode.x !== labelKey || item.data) return;
    const field = item.encode.y;
    if (fields.includes(field) || field === labelKey) return;
    fields.push(field);
    columns.push({
      name: nameOf(item, columns.length),
      values: rows.map((row) => row[field] as Value),
      percent: item.axis?.y === 'y2',
    });
  }
  return {
    labels: rows.map((row) => row[labelKey] as Label),
    labelTitle: labelKey,
    columns,
    slices: false,
    count: series.length,
    save(chart, labels, values) {
      chart.update({
        data: labels.map((label, i) => {
          const next = { ...rows[i], [labelKey]: label };
          fields.forEach((field, j) => {
            next[field] = values[j]![i];
          });
          return next;
        }),
      });
    },
    add(chart, values) {
      const id = seriesId(series, 'margin');
      const field =
        'margin' +
        nextNumber(
          Object.keys(rows[0] ?? {}).filter((key) => key.startsWith('margin')),
          'margin',
        );
      chart.update({
        data: rows.map((row, i) => ({ ...row, [field]: values[i] })),
        series: [
          {
            type: 'line',
            id,
            name: 'Margin ' + field.slice(6),
            encode: { x: labelKey, y: field },
            axis: { y: 'y2' },
            style: { strokeWidth: 2.5 },
            smooth: true,
          },
        ],
      });
    },
    remove: (chart, index) => removeSeries(chart, index, fields[index]),
  };
}

const seriesKeys = new Set([
  'type',
  'id',
  'name',
  'data',
  'color',
  'style',
  'states',
  'axis',
  'orientation',
  'stack',
  'stackMode',
  'smooth',
  'step',
  'area',
  'decimation',
]);

function asSeries(current: Options): FullOptions<ExampleRow> {
  if (current.series) return current;
  if (current.type === 'pie' || current.encode) throw new Error('Expected positional data.');
  // Split the validated shorthand into series and chart options before adding
  // a second series. Keep edited titles, axes and palettes at chart level.
  const common: ExampleRow = {};
  const fields: ExampleRow = {};
  for (const [key, value] of Object.entries(current)) {
    const target = seriesKeys.has(key) ? fields : common;
    target[key] = value;
  }
  const base = { ...fields, name: current.name ?? 'Series 1' } as Series;
  return { ...common, series: [base] };
}
function appendSeries(chart: Preview, options: Options, data: NumericData | PointData): void {
  const current = asSeries(options);
  const template = current.series[0];
  if (template.type === 'pie' || template.encode) throw new Error('Expected positional data.');
  const names = current.series.map(nameOf);
  const name =
    template.type === 'bar' && names.every((n) => /^\d{4}$/.test(n))
      ? String(Math.max(...names.map(Number)) + 1)
      : 'Series ' + nextNumber(names, 'Series ');
  const added = { ...template, id: seriesId(current.series), name, data };
  delete added.color;
  if (added.style) {
    added.style = { ...added.style };
    if (added.type === 'bar' && 'fill' in added.style) delete added.style.fill;
    if (added.type === 'line') delete added.style.stroke;
  }
  if (options.series) chart.update({ series: [added] });
  else chart.replace({ ...current, series: [template, added] });
}

export function dataGrid(options: Options): Grid | undefined {
  if (options.type === 'pie' && !options.encode) return pieGrid(options.data, options.labels);
  if (options.series && options.data && options.axes?.['y2'])
    return recordGrid(options.series, options.data);
  const series: readonly Series[] = options.series ?? [options];
  const first = series[0]!.data;
  if (
    !first ||
    !series.every((s) => s.type !== 'pie' && !s.encode && s.data.length === first.length)
  )
    return;
  const points = Array.isArray(first[0]);
  const labels = points
    ? (first as PointData).map((p) => p[0])
    : (options.labels ?? first.map((_, i) => String(i)));
  const columns: Column[] = [];
  for (const item of series) {
    if (points !== Array.isArray(item.data![0])) return;
    if (points && !(item.data as PointData).every(([x], i) => x.valueOf() === labels[i]!.valueOf()))
      return;
    columns.push({
      name: nameOf(item, columns.length),
      values: points ? (item.data as PointData).map((p) => p[1]) : (item.data as NumericData),
      percentStack: item.stackMode === 'percent',
    });
  }
  function pack(keys: readonly Label[], values: NumericData): NumericData | PointData {
    return points ? keys.map((x, i) => [x, values[i]!] as const) : values;
  }
  return {
    labels,
    labelTitle: labels[0] instanceof Date ? 'Date (UTC)' : points ? 'X' : 'Label',
    columns,
    slices: false,
    count: series.length,
    save(chart, keys, values) {
      const labels = !points && (options.labels || keys !== this.labels) ? { labels: keys } : {};
      if (options.series) {
        if (series.some((s) => !s.id)) {
          const next = series.map((s, i) => {
            if (s.type === 'pie' || s.encode) throw new Error('Expected positional data.');
            return { ...s, data: pack(keys, values[i]!) };
          });
          chart.replace({ ...options, ...labels, series: [next[0]!, ...next.slice(1)] });
        } else {
          chart.update({
            ...labels,
            series: series.map((s, i) => ({ id: s.id!, data: pack(keys, values[i]!) })),
          });
        }
      } else {
        chart.update({ ...labels, data: pack(keys, values[0]!) });
      }
    },
    add: (chart, values) => appendSeries(chart, options, pack(labels, values)),
    remove: removeSeries,
  };
}

function sampler(grid: Grid, range: Example['range'], index?: number) {
  const column = index === undefined ? undefined : grid.columns[index];
  const percent = column?.percent ?? grid.columns.some((c) => c.percent !== undefined);
  const source = column ?? grid.columns[0]!;
  const [lower, max] = percent ? [25, 55] : range;
  const min = grid.slices || source.percentStack ? Math.max(0, lower) : lower;
  const sample = () => (min + Math.floor(Math.random() * (max - min + 1))) / (percent ? 100 : 1);
  return { min, max, sample, source };
}

export function randomValues(grid: Grid, range: Example['range'], index?: number): NumericData {
  const { min, max, sample, source } = sampler(grid, range, index);
  if (grid.slices && index === undefined) return [sample()];
  const values = source.values.map((v) => (v === null ? null : sample()));
  // Signed examples should still illustrate both directions after a random draw.
  if (
    min < 0 &&
    max > 0 &&
    (!values.some((v) => v !== null && v < 0) || !values.some((v) => v !== null && v > 0))
  ) {
    const first = values.findIndex((v) => v !== null);
    const second = values.findIndex((v, i) => i > first && v !== null);
    if (second >= 0) {
      values[first] = min;
      values[second] = max;
    }
  }
  return values;
}

// Retain hidden rows in editor history only. The chart, exports and Code all see
// exactly the visible rows. Key columns by series ID so removals cannot shift data.
export interface PointStore {
  visible: number;
  labels: readonly Label[];
  axisLabels?: { category: readonly Label[]; time: readonly Label[] };
  values: ReadonlyMap<string, NumericData>;
}

export function pointStore(
  options: Options,
  previous?: PointStore,
  example?: Example,
): PointStore | undefined {
  const grid = dataGrid(options);
  if (!grid || grid.slices || grid.labels.length < 2 || grid.labels.length > 60) return;
  const series = options.series ?? [options];
  const length = grid.labels.length;
  const retained = series.some((item) => item.id && previous?.values.has(item.id))
    ? previous
    : undefined;
  // Keep both sets of x labels with the same data, including any hidden rows.
  const axes =
    retained?.axisLabels ??
    (example?.timeLabels && example.pointLabels
      ? { category: example.pointLabels, time: example.timeLabels }
      : undefined);
  const mode = options.axes?.x?.type === 'time' ? 'time' : 'category';
  const source = axes?.[mode] ?? retained?.labels ?? example?.pointLabels;
  const labels = [...grid.labels, ...(source?.slice(length) ?? [])];
  const values = new Map<string, NumericData>();
  for (const [i, item] of series.entries()) {
    if (!item.id) return;
    const existing = retained?.values.get(item.id);
    values.set(item.id, [...grid.columns[i]!.values, ...(existing?.slice(length) ?? [])]);
  }
  return {
    visible: length,
    labels,
    ...(axes &&
      options.labels &&
      length <= axes[mode].length && {
        axisLabels: { ...axes, [mode]: labels },
      }),
    values,
  };
}

export function resizeData(
  chart: Preview,
  store: PointStore,
  count: number,
  range: Example['range'],
) {
  const options = chart.getOption();
  const grid = dataGrid(options)!;
  const labels = store.labels.slice(0, count);
  const values = (options.series ?? [options]).map((item, i) => {
    const saved = store.values.get(item.id!)!;
    if (saved.length >= count) return saved.slice(0, count);
    const more = Array.from({ length: count - saved.length }, sampler(grid, range, i).sample);
    return [...saved, ...more];
  });
  grid.save(chart, labels, values);
}
