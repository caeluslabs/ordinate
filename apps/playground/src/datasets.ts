import type {
  BoxplotSummary,
  BulletItem,
  CalendarDatum,
  CandlestickDatum,
  Chart,
  ChartOptions,
  ChordData,
  DumbbellDatum,
  FullOptions,
  GanttTask,
  GaugeItem,
  HierarchyNode,
  MapData,
  MarimekkoColumn,
  NetworkData,
  ParallelDatum,
  SankeyData,
  NumericData,
  PieData,
  PointData,
  RangePointData,
  SeriesOption,
  StreamgraphData,
  TimelineEvent,
  VennSet,
  ViolinData,
  WaterfallItem,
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
  field?: string | undefined;
  coordinate?:
    | 'X'
    | 'Y'
    | 'Size'
    | 'Low'
    | 'High'
    | 'Start'
    | 'End'
    | 'Open'
    | 'Close'
    | 'Min'
    | 'Q1'
    | 'Median'
    | 'Q3'
    | 'Max';
  dataset?: number;
  percent?: boolean;
  percentStack?: boolean;
  range?: readonly [number, number];
}

// A projection of the chart's current data. All writes create fresh arrays:
// the engine shares data references with getOption() and our undo snapshots.
export interface Grid {
  labels: readonly Label[];
  labelTitle: string;
  columns: Column[];
  slices: boolean;
  structure?: { kind: 'branch' | 'flow'; names: string[]; indices: number[] };
  heatmap?: boolean;
  colorScale?: boolean;
  pointList?: boolean;
  pinnedFirst?: boolean;
  canAdd?: boolean;
  minCount?: number;
  note?: string;
  itemLabel?: string;
  histogram?: boolean;
  range?: boolean;
  dumbbell?: boolean;
  candlestick?: boolean;
  waterfall?: boolean;
  boxplot?: boolean;
  gauge?: boolean;
  radar?: boolean;
  radarMax?: number | undefined;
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

function pieGrid(
  data: PieData | NumericData,
  categories: readonly Label[] | undefined,
  writeData: (chart: Preview, keys: readonly Label[], values: NumericData, named: boolean) => void,
  addPrefix?: string,
  itemLabel?: string,
): Grid {
  const named = typeof data[0] === 'object' && data[0] !== null;
  const labels = named
    ? (data as PieData).map((item) => item.name)
    : (categories ?? data.map((_, i) => String(i)));
  const column = named ? (data as PieData).map((item) => item.value) : (data as NumericData);
  const write = (chart: Preview, keys: readonly Label[], values: NumericData) =>
    writeData(chart, keys, values, named);
  return {
    labels,
    labelTitle: itemLabel ? itemLabel[0]!.toUpperCase() + itemLabel.slice(1) : 'Slice',
    slices: true,
    ...(itemLabel !== undefined && { itemLabel }),
    count: data.length,
    columns: [{ name: 'Value', values: column }],
    save(chart, labels, values) {
      write(chart, labels, values[0]!);
    },
    add(chart, values) {
      const prefix = addPrefix ?? (named ? 'Device ' : 'Slice ');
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
  if (
    first.type === 'pie' ||
    first.type === 'histogram' ||
    first.type === 'rangeBar' ||
    first.type === 'rangeArea' ||
    first.type === 'candlestick' ||
    first.type === 'waterfall' ||
    first.type === 'boxplot' ||
    first.type === 'gauge' ||
    first.type === 'funnel' ||
    first.type === 'polarBar' ||
    first.type === 'map' ||
    first.type === 'bullet' ||
    first.type === 'calendar' ||
    first.type === 'gantt' ||
    first.type === 'errorBar' ||
    first.type === 'tree' ||
    first.type === 'violin' ||
    first.type === 'density' ||
    first.type === 'dumbbell' ||
    first.type === 'parallel' ||
    first.type === 'hexbin' ||
    first.type === 'network' ||
    first.type === 'chord' ||
    first.type === 'pack' ||
    first.type === 'icicle' ||
    first.type === 'timeline' ||
    first.type === 'radialBar' ||
    first.type === 'waffle' ||
    first.type === 'ohlc' ||
    first.type === 'streamgraph' ||
    first.type === 'marimekko' ||
    first.type === 'contour' ||
    first.type === 'venn' ||
    !first.encode
  )
    return;
  const labelKey = first.encode.x;
  const fields: string[] = [];
  const columns: Column[] = [];
  for (const item of series) {
    if (
      item.type === 'pie' ||
      item.type === 'histogram' ||
      item.type === 'rangeBar' ||
      item.type === 'rangeArea' ||
      item.type === 'candlestick' ||
      item.type === 'waterfall' ||
      item.type === 'boxplot' ||
      item.type === 'gauge' ||
      item.type === 'funnel' ||
      item.type === 'polarBar' ||
      item.type === 'map' ||
      item.type === 'bullet' ||
      item.type === 'calendar' ||
      item.type === 'gantt' ||
      item.type === 'errorBar' ||
      item.type === 'tree' ||
      item.type === 'violin' ||
      item.type === 'density' ||
      item.type === 'dumbbell' ||
      item.type === 'parallel' ||
      item.type === 'hexbin' ||
      item.type === 'network' ||
      item.type === 'chord' ||
      item.type === 'pack' ||
      item.type === 'icicle' ||
      item.type === 'timeline' ||
      item.type === 'radialBar' ||
      item.type === 'waffle' ||
      item.type === 'ohlc' ||
      item.type === 'streamgraph' ||
      item.type === 'marimekko' ||
      item.type === 'contour' ||
      item.type === 'venn' ||
      !item.encode ||
      item.encode.x !== labelKey ||
      item.data
    )
      return;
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
  'dataKey',
  'color',
  'style',
  'states',
  'axis',
  'encode',
  'orientation',
  'stack',
  'stackMode',
  'smooth',
  'step',
  'area',
  'decimation',
  'bins',
  'min',
  'max',
  'startAngle',
  'endAngle',
  'innerRadius',
  'outerRadius',
  'projection',
  'year',
  'layout',
  'bandwidth',
  'dimensions',
  'radius',
  'dataLabels',
  'drilldown',
  'draggable',
  'rows',
  'columns',
  'offset',
  'levels',
]);

function asSeries(current: Options): FullOptions<ExampleRow> {
  if (current.series) return current;
  if (current.type === 'pie' || (current.encode && current.type !== 'scatter'))
    throw new Error('Expected a supported Cartesian series.');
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
function withValues(
  series: Exclude<
    Series,
    {
      type:
        | 'pie'
        | 'scatter'
        | 'rangeBar'
        | 'rangeArea'
        | 'candlestick'
        | 'waterfall'
        | 'boxplot'
        | 'gauge'
        | 'treemap'
        | 'sunburst'
        | 'sankey'
        | 'funnel'
        | 'polarBar'
        | 'map'
        | 'bullet'
        | 'calendar'
        | 'gantt'
        | 'errorBar'
        | 'tree'
        | 'violin'
        | 'density'
        | 'dumbbell'
        | 'parallel'
        | 'hexbin'
        | 'network'
        | 'chord'
        | 'pack'
        | 'icicle'
        | 'timeline'
        | 'radialBar'
        | 'waffle'
        | 'ohlc'
        | 'streamgraph'
        | 'marimekko'
        | 'contour'
        | 'venn';
    }
  >,
  data: NumericData | PointData,
): Series {
  if (series.encode) throw new Error('Expected positional data.');
  if (series.type === 'heatmap') {
    if (!data.every((v): v is number | null => v === null || typeof v === 'number'))
      throw new Error('Expected numeric cells.');
    return { ...series, data };
  }
  if (series.type === 'histogram') {
    if (!data.every((n): n is number => typeof n === 'number'))
      throw new Error('Enter a finite value for each sample.');
    return { ...series, data };
  }
  if (series.type !== 'radar') return { ...series, data };
  if (!data.every((n): n is number => typeof n === 'number'))
    throw new Error('Enter a score for each axis.');
  return { ...series, data };
}
function appendSeries(chart: Preview, options: Options, data: NumericData | PointData): void {
  const current = asSeries(options);
  const template = current.series[0];
  if (
    template.type === 'pie' ||
    template.type === 'scatter' ||
    template.type === 'rangeBar' ||
    template.type === 'rangeArea' ||
    template.type === 'candlestick' ||
    template.type === 'waterfall' ||
    template.type === 'boxplot' ||
    template.type === 'treemap' ||
    template.type === 'sunburst' ||
    template.type === 'sankey' ||
    template.type === 'gauge' ||
    template.type === 'funnel' ||
    template.type === 'polarBar' ||
    template.type === 'map' ||
    template.type === 'bullet' ||
    template.type === 'calendar' ||
    template.type === 'gantt' ||
    template.type === 'errorBar' ||
    template.type === 'tree' ||
    template.type === 'violin' ||
    template.type === 'density' ||
    template.type === 'dumbbell' ||
    template.type === 'parallel' ||
    template.type === 'hexbin' ||
    template.type === 'network' ||
    template.type === 'chord' ||
    template.type === 'pack' ||
    template.type === 'icicle' ||
    template.type === 'timeline' ||
    template.type === 'radialBar' ||
    template.type === 'waffle' ||
    template.type === 'ohlc' ||
    template.type === 'streamgraph' ||
    template.type === 'marimekko' ||
    template.type === 'contour' ||
    template.type === 'venn' ||
    template.encode
  )
    throw new Error('Expected positional data.');
  const names = current.series.map(nameOf);
  const name =
    template.type === 'bar' && names.every((n) => /^\d{4}$/.test(n))
      ? String(Math.max(...names.map(Number)) + 1)
      : 'Series ' + nextNumber(names, 'Series ');
  const added = { ...withValues(template, data), id: seriesId(current.series), name };
  delete added.color;
  if (added.style) {
    added.style = { ...added.style };
    if ((added.type === 'bar' || added.type === 'histogram') && 'fill' in added.style)
      delete added.style.fill;
    if (added.type === 'line' || added.type === 'radar') delete added.style.stroke;
  }
  if (options.series) chart.update({ series: [added] });
  else chart.replace({ ...current, series: [template, added] });
}

// One block per dataset. Keep each record's other fields when editing a coordinate.
function scatterGrid(options: Options, series: readonly Series[]): Grid | undefined {
  const columns: Column[] = [];
  const blocks: { start: number; write: (values: NumericData[]) => Series }[] = [];
  let length = 0;
  for (const [dataset, item] of series.entries()) {
    if (item.type !== 'scatter' || !item.data) return;
    const start = columns.length;
    const name = nameOf(item, dataset);
    length = Math.max(length, item.data.length);
    const column = (
      coordinate: NonNullable<Column['coordinate']>,
      values: NumericData,
      field?: string,
    ) => columns.push({ name, coordinate, dataset, values, field });
    if (item.encode) {
      const { x, y, size } = item.encode;
      const rows = item.data;
      if (
        x === y ||
        size === x ||
        size === y ||
        item.dataKey ||
        (options.series && options.dataKey)
      )
        return;
      column(
        'X',
        rows.map((row) => row[x] as number),
        x,
      );
      column(
        'Y',
        rows.map((row) => row[y] as number),
        y,
      );
      if (size)
        column(
          'Size',
          rows.map((row) => row[size] as number),
          size,
        );
      blocks.push({
        start,
        write: ([xs, ys, sizes]) => ({
          ...item,
          data: xs!.map((value, i) => ({
            ...rows[i],
            [x]: value,
            [y]: ys![i],
            ...(size && { [size]: sizes![i] }),
          })),
        }),
      });
    } else {
      column(
        'X',
        item.data.map((p) => p[0]),
      );
      column(
        'Y',
        item.data.map((p) => p[1]),
      );
      blocks.push({
        start,
        write: ([xs, ys]) => ({ ...item, data: xs!.map((x, i) => [x!, ys![i]!] as const) }),
      });
    }
  }
  return {
    labels: Array.from({ length }, (_, i) => i + 1),
    labelTitle: 'Point',
    columns,
    slices: false,
    count: series.length,
    save(chart, _labels, values) {
      const next = blocks.map(({ start, write }, i) =>
        write(values.slice(start, blocks[i + 1]?.start)),
      );
      if (!options.series) chart.update({ data: next[0]!.data! });
      else if (series.every((s) => s.id))
        chart.update({ series: next.map((s) => ({ id: s.id!, data: s.data! })) });
      else chart.replace({ ...options, series: [next[0]!, ...next.slice(1)] });
    },
    add(chart, ys) {
      const template = blocks.find((b) => columns[b.start]!.values.length === length)!;
      const start = template.start;
      const end = blocks[blocks.indexOf(template) + 1]?.start;
      const values = columns
        .slice(start, end)
        .map((c) =>
          c.coordinate === 'Y'
            ? ys
            : c.values.map(c.coordinate === 'Size' ? sampleSize : xSampler(c.values).sample),
        );
      const added = {
        ...template.write(values),
        id: seriesId(series),
        name: 'Series ' + nextNumber(series.map(nameOf), 'Series '),
      };
      delete added.color;
      if (added.style) {
        added.style = { ...added.style };
        if ('fill' in added.style) delete added.style.fill;
      }
      if (options.series) chart.update({ series: [added] });
      else {
        const current = asSeries(options);
        chart.replace({ ...current, series: [current.series[0], added] });
      }
    },
    remove: removeSeries,
  };
}

// A projection of rangeBar / rangeArea positional data into editable Low/High columns.
function rangeGrid(options: Options, series: readonly Series[]): Grid | undefined {
  const first = series[0];
  if (
    !first ||
    (first.type !== 'rangeBar' && first.type !== 'rangeArea') ||
    first.encode ||
    !first.data ||
    first.data.length === 0
  ) {
    return;
  }
  const labels = (first.data as RangePointData).map((p) => p[0]);
  const columns: Column[] = [];
  const pack = (los: NumericData, his: NumericData): RangePointData =>
    labels.map((x, i) => [x, los[i]!, his[i]!] as readonly [Label, number, number]);
  for (const [dataset, item] of series.entries()) {
    if (
      (item.type !== 'rangeBar' && item.type !== 'rangeArea') ||
      item.encode ||
      !item.data ||
      item.data.length !== labels.length
    ) {
      return;
    }
    const pts = item.data as RangePointData;
    if (!pts.every(([x], i) => x.valueOf() === labels[i]!.valueOf())) return;
    const name = nameOf(item, dataset);
    columns.push(
      { name, coordinate: 'Low', dataset, values: pts.map((p) => p[1]) },
      { name, coordinate: 'High', dataset, values: pts.map((p) => p[2]) },
    );
  }
  return {
    labels,
    range: true,
    labelTitle: 'Label',
    columns,
    slices: false,
    count: series.length,
    save(chart, keys, values) {
      const packed = series.map((_, i) =>
        keys.map((x, r) => [x, values[i * 2]![r]!, values[i * 2 + 1]![r]!] as const),
      );
      if (!options.series) {
        chart.update({ data: packed[0]! });
      } else if (series.every((s) => s.id)) {
        chart.update({
          series: series.map((s, i) => ({ id: s.id!, data: packed[i]! })),
        });
      } else {
        const next = series.map((s, i) => ({ ...s, data: packed[i]! }) as Series);
        chart.replace({ ...options, series: [next[0]!, ...next.slice(1)] });
      }
    },
    add(chart, lowValues) {
      const current = asSeries(options);
      const template = current.series[0];
      if ((template.type !== 'rangeBar' && template.type !== 'rangeArea') || template.encode)
        return;
      const his = lowValues.map((lo) => {
        const base = typeof lo === 'number' ? lo : 20;
        return Math.max(34, base + 8 + Math.floor(Math.random() * 14));
      });
      const added = {
        ...template,
        id: seriesId(current.series),
        name: 'Series ' + nextNumber(current.series.map(nameOf), 'Series '),
        data: pack(lowValues, his),
      };
      delete added.color;
      if (added.style) {
        added.style = { ...added.style };
        delete added.style.fill;
        delete added.style.stroke;
      }
      if (options.series) chart.update({ series: [added] });
      else chart.replace({ ...current, series: [template, added] });
    },
    remove: removeSeries,
  };
}

// A projection of candlestick OHLC tuples into editable Open/High/Low/Close columns.
function candlestickGrid(options: Options, series: readonly Series[]): Grid | undefined {
  const first = series[0];
  if (
    !first ||
    (first.type !== 'candlestick' && first.type !== 'ohlc') ||
    first.encode ||
    !first.data ||
    first.data.length === 0
  ) {
    return;
  }
  const labels = (first.data as readonly CandlestickDatum[]).map((p) => p[0]);
  const columns: Column[] = [];
  for (const [dataset, item] of series.entries()) {
    if (
      (item.type !== 'candlestick' && item.type !== 'ohlc') ||
      item.encode ||
      !item.data ||
      item.data.length !== labels.length
    ) {
      return;
    }
    const pts = item.data as readonly CandlestickDatum[];
    if (!pts.every(([x], i) => x.valueOf() === labels[i]!.valueOf())) return;
    const name = nameOf(item, dataset);
    columns.push(
      { name, coordinate: 'Open', dataset, values: pts.map((p) => p[1]) },
      { name, coordinate: 'High', dataset, values: pts.map((p) => p[2]) },
      { name, coordinate: 'Low', dataset, values: pts.map((p) => p[3]) },
      { name, coordinate: 'Close', dataset, values: pts.map((p) => p[4]) },
    );
  }
  return {
    labels,
    candlestick: true,
    labelTitle: 'Label',
    columns,
    slices: false,
    count: series.length,
    save(chart, keys, values) {
      const packed = series.map((_, i) =>
        keys.map(
          (x, r) =>
            [
              x,
              values[i * 4]![r]!,
              values[i * 4 + 1]![r]!,
              values[i * 4 + 2]![r]!,
              values[i * 4 + 3]![r]!,
            ] as const,
        ),
      );
      if (!options.series) {
        chart.update({ data: packed[0]! });
      } else if (series.every((s) => s.id)) {
        chart.update({
          series: series.map((s, i) => ({ id: s.id!, data: packed[i]! })),
        });
      } else {
        const next = series.map((s, i) => ({ ...s, data: packed[i]! }) as Series);
        chart.replace({ ...options, series: [next[0]!, ...next.slice(1)] });
      }
    },
    add(chart, opens) {
      const current = asSeries(options);
      const template = current.series[0];
      if ((template.type !== 'candlestick' && template.type !== 'ohlc') || template.encode) return;
      const packed: CandlestickDatum[] = labels.map((x, r) => {
        const o = typeof opens[r] === 'number' ? Math.max(31, Math.min(41, opens[r]!)) : 35;
        const c = 31 + Math.floor(Math.random() * 11);
        const lo = 21 + Math.floor(Math.random() * 8);
        const hi = 44 + Math.floor(Math.random() * 12);
        return [x, o, hi, lo, c];
      });
      const added = {
        ...template,
        id: seriesId(current.series),
        name: 'Series ' + nextNumber(current.series.map(nameOf), 'Series '),
        data: packed,
      };
      delete added.color;
      if (options.series) chart.update({ series: [added] });
      else chart.replace({ ...current, series: [template, added] });
    },
    remove: removeSeries,
  };
}

// A projection of waterfall item arrays into editable step values (with total rows preserved).
function waterfallGrid(options: Options, series: readonly Series[]): Grid | undefined {
  const first = series[0];
  if (
    !first ||
    first.type !== 'waterfall' ||
    first.encode ||
    !first.data ||
    first.data.length === 0 ||
    typeof first.data[0] !== 'object' ||
    first.data[0] === null
  ) {
    return;
  }
  const firstItems = first.data as readonly WaterfallItem[];
  const labels = firstItems.map((it, i) => it.name ?? String(i));
  const columns: Column[] = [];
  for (const [dataset, item] of series.entries()) {
    if (
      item.type !== 'waterfall' ||
      item.encode ||
      !item.data ||
      item.data.length !== labels.length
    ) {
      return;
    }
    const items = item.data as readonly WaterfallItem[];
    columns.push({
      name: nameOf(item, dataset),
      values: items.map((it) => (it.total ? null : (it.value ?? null))),
    });
  }
  const pack = (keys: readonly Label[], vals: NumericData) =>
    keys.map((name, r) =>
      vals[r] === null
        ? { name: String(name), total: true }
        : { name: String(name), value: vals[r]! },
    );
  return {
    labels,
    waterfall: true,
    labelTitle: 'Step',
    columns,
    slices: false,
    count: series.length,
    save(chart, keys, values) {
      if (!options.series) {
        chart.update({ data: pack(keys, values[0]!) });
      } else if (series.every((s) => s.id)) {
        chart.update({
          series: series.map((s, i) => ({
            id: s.id!,
            data: pack(keys, values[i]!),
          })),
        });
      } else {
        const next = series.map(
          (s, i) =>
            ({
              ...s,
              data: pack(keys, values[i]!),
            }) as Series,
        );
        chart.replace({ ...options, series: [next[0]!, ...next.slice(1)] });
      }
    },
    add(chart, values) {
      const current = asSeries(options);
      const template = current.series[0];
      if (template.type !== 'waterfall' || template.encode) return;
      const added = {
        ...template,
        id: seriesId(current.series),
        name: 'Series ' + nextNumber(current.series.map(nameOf), 'Series '),
        data: pack(labels, values),
      };
      delete added.color;
      if (options.series) chart.update({ series: [added] });
      else chart.replace({ ...current, series: [template, added] });
    },
    remove: removeSeries,
  };
}

// A projection of BoxplotSummary arrays into editable Min/Q1/Median/Q3/Max columns.
function boxplotGrid(options: Options, series: readonly Series[]): Grid | undefined {
  const first = series[0];
  if (
    !first ||
    first.type !== 'boxplot' ||
    first.encode ||
    !first.data ||
    first.data.length === 0 ||
    Array.isArray(first.data[0]) ||
    typeof first.data[0] !== 'object'
  ) {
    return;
  }
  const labels = options.labels ?? first.data.map((_, i) => String(i));
  const columns: Column[] = [];
  for (const [dataset, item] of series.entries()) {
    if (
      item.type !== 'boxplot' ||
      item.encode ||
      !item.data ||
      item.data.length !== labels.length
    ) {
      return;
    }
    const items = item.data as readonly BoxplotSummary[];
    const name = nameOf(item, dataset);
    columns.push(
      { name, coordinate: 'Min', dataset, values: items.map((s) => s.min) },
      { name, coordinate: 'Q1', dataset, values: items.map((s) => s.q1) },
      { name, coordinate: 'Median', dataset, values: items.map((s) => s.median) },
      { name, coordinate: 'Q3', dataset, values: items.map((s) => s.q3) },
      { name, coordinate: 'Max', dataset, values: items.map((s) => s.max) },
    );
  }
  const pack = (
    mins: NumericData,
    q1s: NumericData,
    meds: NumericData,
    q3s: NumericData,
    maxs: NumericData,
    existing?: readonly BoxplotSummary[],
  ): readonly BoxplotSummary[] =>
    mins.map((min, r) => {
      const outliers = existing?.[r]?.outliers;
      return {
        min: min!,
        q1: q1s[r]!,
        median: meds[r]!,
        q3: q3s[r]!,
        max: maxs[r]!,
        ...(outliers?.length ? { outliers } : {}),
      };
    });

  return {
    labels,
    boxplot: true,
    labelTitle: 'Category',
    columns,
    slices: false,
    count: series.length,
    save(chart, keys, values) {
      const packed = series.map((s, i) =>
        pack(
          values[i * 5]!,
          values[i * 5 + 1]!,
          values[i * 5 + 2]!,
          values[i * 5 + 3]!,
          values[i * 5 + 4]!,
          s.type === 'boxplot' ? (s.data as readonly BoxplotSummary[]) : undefined,
        ),
      );
      if (!options.series) {
        chart.update({ labels: keys, data: packed[0]! });
      } else if (series.every((s) => s.id)) {
        chart.update({
          labels: keys,
          series: series.map((s, i) => ({ id: s.id!, data: packed[i]! })),
        });
      } else {
        const next = series.map((s, i) => ({ ...s, data: packed[i]! }) as Series);
        chart.replace({ ...options, labels: keys, series: [next[0]!, ...next.slice(1)] });
      }
    },
    add(chart, mins) {
      const current = asSeries(options);
      const template = current.series[0];
      if (template.type !== 'boxplot' || template.encode) return;
      const packed: readonly BoxplotSummary[] = labels.map((_, r) => {
        const min = typeof mins[r] === 'number' ? Math.max(8, Math.min(14, mins[r]!)) : 10;
        const q1 = 16 + Math.floor(Math.random() * 5);
        const median = 22 + Math.floor(Math.random() * 5);
        const q3 = 28 + Math.floor(Math.random() * 5);
        const max = 35 + Math.floor(Math.random() * 12);
        return { min, q1, median, q3, max };
      });
      const added = {
        ...template,
        id: seriesId(current.series),
        name: 'Series ' + nextNumber(current.series.map(nameOf), 'Series '),
        data: packed,
      };
      delete added.color;
      if (options.series) chart.update({ series: [added] });
      else chart.replace({ ...current, series: [template, added] });
    },
    remove: removeSeries,
  };
}

// A projection of single-KPI gauge series into editable value rows.
function gaugeGrid(options: Options, series: readonly Series[]): Grid | undefined {
  const first = series[0];
  if (!first || first.type !== 'gauge' || !first.data || first.data.length !== 1) return;
  const parseItem = (el: number | GaugeItem, fallback: string) =>
    typeof el === 'number'
      ? { name: fallback, value: el }
      : { name: el.name ?? fallback, value: el.value };
  const firstItem = parseItem(first.data[0]!, first.name ?? 'Value');
  const labels: readonly Label[] = [firstItem.name];
  const columns: Column[] = [];
  for (const [dataset, item] of series.entries()) {
    if (item.type !== 'gauge' || item.data.length !== 1) return;
    const parsed = parseItem(item.data[0]!, item.name ?? 'Value');
    columns.push({ name: nameOf(item, dataset), values: [parsed.value] });
  }
  return {
    labels,
    gauge: true,
    labelTitle: 'Metric',
    columns,
    slices: false,
    count: series.length,
    save(chart, keys, values) {
      const label = String(keys[0]!);
      if (!options.series) {
        chart.update({ data: [{ name: label, value: values[0]![0]! }] });
      } else if (series.every((s) => s.id)) {
        chart.update({
          series: series.map((s, i) => ({
            id: s.id!,
            data: [{ name: label, value: values[i]![0]! }],
          })),
        });
      } else {
        const next = series.map(
          (s, i) => ({ ...s, data: [{ name: label, value: values[i]![0]! }] }) as Series,
        );
        chart.replace({ ...options, series: [next[0]!, ...next.slice(1)] });
      }
    },
    add(chart, values) {
      const current = asSeries(options);
      const template = current.series[0];
      if (template.type !== 'gauge') return;
      const added = {
        ...template,
        id: seriesId(current.series),
        name: 'Series ' + nextNumber(current.series.map(nameOf), 'Series '),
        data: [{ name: String(labels[0]!), value: values[0]! }],
      };
      delete added.color;
      if (added.style) {
        added.style = { ...added.style };
        delete added.style.fill;
      }
      if (options.series) chart.update({ series: [added] });
      else chart.replace({ ...current, series: [template, added] });
    },
    remove: removeSeries,
  };
}

// The table edits weights in traversal order. Keep the original tree or graph
// as the source of truth so an edit preserves nesting, IDs and link order.
function treeGrid(root: HierarchyNode, write: (chart: Preview, data: HierarchyNode) => void): Grid {
  const branches = root.children ?? [root];
  const labels: string[] = [];
  const weights: number[] = [];
  const indices: number[] = [];
  function visit(node: HierarchyNode, group: number, path: string) {
    const label = path + node.name;
    if (node.children) {
      for (const child of node.children) visit(child, group, label + ' › ');
    } else {
      labels.push(label);
      weights.push(node.value);
      indices.push(group);
    }
  }
  branches.forEach((branch, i) => visit(branch, i, ''));
  const names = branches.map((branch) => branch.name);
  return {
    labels,
    labelTitle: 'Path',
    slices: false,
    structure: { kind: 'branch', names, indices },
    columns: [{ name: 'Value', values: weights }],
    count: branches.length,
    save(chart, _, values) {
      let i = 0;
      function update(node: HierarchyNode): HierarchyNode {
        if (node.children) return { ...node, children: node.children.map(update) };
        return { ...node, value: values[0]![i++]! };
      }
      write(chart, update(root));
    },
    add(chart, values) {
      const n = nextNumber(names, 'Group ');
      const branch = root.children?.some((node) => node.children)
        ? { name: 'Group ' + n, children: [{ name: 'Item ' + n, value: values[0]! }] }
        : { name: 'Group ' + n, value: values[0]! };
      write(chart, { name: root.children ? root.name : 'Root', children: [...branches, branch] });
    },
    remove(chart, index) {
      if (branches.length > 1)
        write(chart, { name: root.name, children: branches.filter((_, i) => i !== index) });
    },
  };
}

function flowGrid(data: SankeyData, write: (chart: Preview, data: SankeyData) => void): Grid {
  const { nodes, links } = data;
  const names = nodes.map((node) => node.name ?? node.id);
  const indices = new Map(nodes.map((node, i) => [node.id, i]));
  return {
    labels: links.map(
      ({ source, target }) => names[indices.get(source)!] + ' → ' + names[indices.get(target)!],
    ),
    labelTitle: 'Flow',
    slices: false,
    structure: { kind: 'flow', names, indices: links.map((link) => indices.get(link.source)!) },
    count: links.length,
    columns: [{ name: 'Weight', values: links.map((link) => link.value) }],
    save(chart, _, values) {
      const next = links.map((link, i) => ({ ...link, value: values[0]![i]! }));
      write(chart, { nodes, links: next });
    },
    add(chart, values) {
      // A fresh destination cannot introduce a cycle. Prefer an existing junction.
      const inputs = new Set(links.map((link) => link.target));
      const source =
        links.find((link) => inputs.has(link.source))?.source ?? links[0]?.source ?? 'Source';
      const target =
        'Node ' +
        nextNumber(
          nodes.map((node) => node.id),
          'Node ',
        );
      write(chart, {
        nodes: [...(nodes.length ? nodes : [{ id: source }]), { id: target }],
        links: [...links, { source, target, value: values[0]! }],
      });
    },
    remove(chart, index) {
      if (links.length <= 1) return;
      const next = links.filter((_, i) => i !== index);
      const connected = new Set(next.flatMap((link) => [link.source, link.target]));
      write(chart, { nodes: nodes.filter((node) => connected.has(node.id)), links: next });
    },
  };
}

function mapGrid(data: MapData, write: (chart: Preview, data: MapData) => void): Grid {
  const { features } = data.geo;
  const valueMap = new Map((data.values ?? []).map((v) => [v.id, v]));
  const ids = features.map((f, i) =>
    f.id !== undefined ? String(f.id) : String(f.properties?.['name'] ?? i),
  );
  const names = features.map((f, i) => {
    const propName = f.properties?.['name'];
    return typeof propName === 'string' && propName.length > 0 ? propName : ids[i]!;
  });
  const values: Value[] = ids.map((id) => valueMap.get(id)?.value ?? null);
  return {
    labels: names,
    labelTitle: 'Region',
    slices: false,
    colorScale: true,
    itemLabel: 'region',
    note: 'Edit values for each region. Leave a cell blank for missing data.',
    structure: { kind: 'branch', names, indices: features.map((_, i) => i) },
    columns: [{ name: 'Value', values }],
    count: features.length,
    save(chart, _, nextValues) {
      write(chart, {
        geo: data.geo,
        values: ids.map((id, i) => ({ id, value: nextValues[0]![i] ?? null })),
      });
    },
    add(chart, nextValues) {
      const n = nextNumber(ids, 'Region ');
      const id = 'Region ' + n;
      const band = Math.max(0, n - 7);
      const lon0 = -45 + (band % 3) * 45;
      const lat0 = -68 - Math.floor(band / 3) * 8;
      const feature = {
        type: 'Feature' as const,
        id,
        properties: { name: id },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [
            [
              [lon0, lat0],
              [lon0 + 40, lat0],
              [lon0 + 40, lat0 - 6],
              [lon0, lat0 - 6],
              [lon0, lat0],
            ] as const,
          ],
        },
      };
      write(chart, {
        geo: { ...data.geo, features: [...features, feature] },
        values: [
          ...ids.map((existingId, i) => ({ id: existingId, value: values[i] ?? null })),
          { id, value: nextValues[0] ?? 50 },
        ],
      });
    },
    remove(chart, index) {
      if (features.length <= 1) return;
      const removedId = ids[index];
      write(chart, {
        geo: { ...data.geo, features: features.filter((_, i) => i !== index) },
        values: ids
          .filter((id) => id !== removedId)
          .map((id) => ({ id, value: valueMap.get(id)?.value ?? null })),
      });
    },
  };
}

function bulletGrid(
  data: readonly BulletItem[],
  write: (chart: Preview, data: readonly BulletItem[]) => void,
): Grid {
  const names = data.map((d) => d.name);
  return {
    labels: names,
    labelTitle: 'Metric',
    slices: false,
    itemLabel: 'metric',
    note: 'Edit KPI values. Add or remove one metric at a time.',
    structure: { kind: 'branch', names, indices: data.map((_, i) => i) },
    columns: [{ name: 'Value', values: data.map((d) => d.value) }],
    count: data.length,
    save(chart, keys, values) {
      write(
        chart,
        data.map((d, i) => ({
          ...d,
          name: String(keys[i]!),
          value: Math.max(0, values[0]![i] ?? 0),
        })),
      );
    },
    add(chart, values) {
      const name = 'KPI ' + nextNumber(names, 'KPI ');
      write(chart, [
        ...data,
        { name, value: Math.max(0, values[0] ?? 50), target: 75, ranges: [50, 75, 100] },
      ]);
    },
    remove(chart, index) {
      if (data.length > 1)
        write(
          chart,
          data.filter((_, i) => i !== index),
        );
    },
  };
}

function calendarGrid(
  data: readonly CalendarDatum[],
  write: (chart: Preview, data: readonly CalendarDatum[]) => void,
): Grid {
  const norm = data.map((d) =>
    Array.isArray(d)
      ? { date: String(d[0] instanceof Date ? d[0].toISOString().slice(0, 10) : d[0]), value: d[1] }
      : {
          date: String(
            (d as { date: string | Date }).date instanceof Date
              ? (d as { date: Date }).date.toISOString().slice(0, 10)
              : (d as { date: string }).date,
          ),
          value: (d as { value: number | null }).value,
        },
  );
  const dates = norm.map((d) => d.date);
  return {
    labels: dates,
    labelTitle: 'Date',
    slices: false,
    colorScale: true,
    itemLabel: 'day',
    note: 'Edit daily counts. Leave a cell blank for missing data.',
    structure: { kind: 'branch', names: dates, indices: norm.map((_, i) => i) },
    columns: [{ name: 'Count', values: norm.map((d) => d.value) }],
    count: norm.length,
    save(chart, _, values) {
      write(
        chart,
        norm.map((d, i) => [d.date, values[0]![i] ?? null] as const),
      );
    },
    add(chart, values) {
      const last = norm.at(-1)?.date ?? '2026-01-01';
      const nextMs = Date.parse(last) + 86_400_000;
      const iso = new Date(nextMs).toISOString().slice(0, 10);
      write(chart, [
        ...norm.map((d) => [d.date, d.value] as const),
        [iso, Math.max(0, values[0] ?? 4)] as const,
      ]);
    },
    remove(chart, index) {
      if (norm.length > 1)
        write(
          chart,
          norm.filter((_, i) => i !== index).map((d) => [d.date, d.value] as const),
        );
    },
  };
}

function ganttGrid(
  data: readonly GanttTask[],
  write: (chart: Preview, data: readonly GanttTask[]) => void,
): Grid {
  const names = data.map((t) => t.name);
  const ids = data.map((t) => t.id);
  const groupIdx = new Map<string, number>();
  const groupNames: string[] = [];
  const indices = data.map((t) => {
    const key = t.group ?? t.id;
    let idx = groupIdx.get(key);
    if (idx === undefined) {
      idx = groupIdx.size;
      groupIdx.set(key, idx);
      groupNames.push(key);
    }
    return idx;
  });
  const isMilestone = (t: GanttTask) => t.start === t.end && t.progress === undefined;
  return {
    labels: names,
    labelTitle: 'Task',
    slices: false,
    itemLabel: 'task',
    note: 'Edit task progress percentages (0–100%). Leave milestone cells blank.',
    structure: { kind: 'branch', names: groupNames, indices },
    columns: [
      {
        name: 'Progress (%)',
        values: data.map((t) => (isMilestone(t) ? null : Math.round((t.progress ?? 0) * 100))),
      },
    ],
    count: data.length,
    save(chart, _, values) {
      write(
        chart,
        data.map((t, i) => {
          const pct = values[0]![i];
          if (isMilestone(t) && (pct === null || pct === undefined || pct === 0)) return t;
          return {
            ...t,
            progress: Math.min(1, Math.max(0, (pct ?? 0) / 100)),
          };
        }),
      );
    },
    add(chart, values) {
      const n = nextNumber(ids, 'task-');
      const id = 'task-' + n;
      const name = 'Task ' + n;
      const lastEnd = data.reduce(
        (m, t) => Math.max(m, Date.parse(String(t.end))),
        Date.UTC(2026, 2, 1),
      );
      const start = new Date(lastEnd).toISOString().slice(0, 10);
      const end = new Date(lastEnd + 7 * 86_400_000).toISOString().slice(0, 10);
      write(chart, [
        ...data,
        { id, name, start, end, progress: Math.min(1, Math.max(0, (values[0] ?? 50) / 100)) },
      ]);
    },
    remove(chart, index) {
      if (data.length <= 1) return;
      const removed = ids[index];
      write(
        chart,
        data
          .filter((_, i) => i !== index)
          .map((t) =>
            t.dependsOn ? { ...t, dependsOn: t.dependsOn.filter((d) => d !== removed) } : t,
          ),
      );
    },
  };
}

function errorBarComposedGrid(options: Options): Grid | undefined {
  if (!options.series || !options.data || options.series.length < 2) return;
  const rows = options.data;
  const series = options.series;
  const bar = series[0];
  const eb = series[1];
  if (!bar || bar.type !== 'bar' || !bar.encode || !eb || eb.type !== 'errorBar' || !eb.encode)
    return;
  const xKey = bar.encode.x;
  const yKey = bar.encode.y;
  const loKey = eb.encode.low;
  const hiKey = eb.encode.high;
  const labels = rows.map((r) => r[xKey] as Label);
  const cols: Column[] = [
    { name: nameOf(bar, 0), dataset: 0, values: rows.map((r) => r[yKey] as Value) },
  ];
  const extra = series.slice(2);
  extra.forEach((s, i) => {
    if (s.type === 'bar' && s.encode) {
      cols.push({
        name: nameOf(s, i + 2),
        dataset: i + 2,
        values: rows.map((r) => r[s.encode!.y] as Value),
      });
    }
  });
  const defaultHalf =
    rows.reduce((sum, r) => sum + (Number(r[hiKey]) - Number(r[loKey]) || 12) / 2, 0) /
    Math.max(1, rows.length);
  return {
    labels,
    labelTitle: xKey,
    slices: false,
    pinnedFirst: true,
    columns: cols,
    count: cols.length,
    save(chart, keys, values) {
      chart.update({
        data: keys.map((key, i) => {
          const r = rows[i];
          const mean = values[0]![i] ?? 0;
          const half = r ? (Number(r[hiKey]) - Number(r[loKey]) || 12) / 2 : defaultHalf;
          const next: ExampleRow = {
            ...(r ?? {}),
            [xKey]: key,
            [yKey]: mean,
            [loKey]: mean - half,
            [hiKey]: mean + half,
          };
          extra.forEach((s, j) => {
            if (s.type === 'bar' && s.encode) next[s.encode.y] = values[j + 1]![i];
          });
          return next;
        }),
      });
    },
    add(chart, values) {
      const n = nextNumber(
        series.map((s) => s.id ?? ''),
        'series',
      );
      const id = 'series' + n;
      const field = 'v' + n;
      chart.update({
        data: rows.map((r, i) => ({ ...r, [field]: values[i] })),
        series: [{ type: 'bar', id, name: 'Series ' + n, encode: { x: xKey, y: field } }],
      });
    },
    remove(chart, index) {
      if (index < 2 || cols.length <= 1) return;
      const target = series[index];
      const field = target?.type === 'bar' ? target.encode?.y : undefined;
      removeSeries(chart, index, field);
    },
  };
}

function violinGrid(
  data: ViolinData,
  categories: readonly Label[] | undefined,
  write: (chart: Preview, labels: readonly Label[], data: ViolinData) => void,
): Grid {
  const names = categories?.map(String) ?? data.map((_, i) => `Group ${i + 1}`);
  const medians = data.map((group) => {
    const s = [...group].sort((a, b) => a - b);
    const m = Math.floor((s.length - 1) / 2);
    return Number((s[m] ?? 0).toFixed(1));
  });
  return {
    labels: names,
    labelTitle: 'Group',
    slices: false,
    itemLabel: 'group',
    note: 'Edit group medians to shift each distribution. Add or remove one group at a time.',
    structure: { kind: 'branch', names, indices: data.map((_, i) => i) },
    columns: [{ name: 'Median', values: medians }],
    count: data.length,
    save(chart, keys, values) {
      write(
        chart,
        keys,
        data.map((group, i) => {
          const target = values[0]![i] ?? medians[i]!;
          const delta = target - medians[i]!;
          return group.map((v) => Number((v + delta).toFixed(1)));
        }),
      );
    },
    add(chart, values) {
      const name = 'Group ' + nextNumber(names, 'Group ');
      const center = values[0] ?? 45;
      const sample = [-12, -8, -5, -3, -1, 0, 2, 4, 7, 11].map((d) =>
        Number((center + d).toFixed(1)),
      );
      write(chart, [...names, name], [...data, sample]);
    },
    remove(chart, index) {
      if (data.length <= 1) return;
      write(
        chart,
        names.filter((_, i) => i !== index),
        data.filter((_, i) => i !== index),
      );
    },
  };
}

function densityGrid(options: Options): Grid | undefined {
  const list = options.series ?? [options];
  if (!list.every((s) => s.type === 'density' && !s.encode && Array.isArray(s.data))) return;
  const maxLen = list.reduce(
    (m, s) => Math.max(m, s.type === 'density' && s.data ? s.data.length : 0),
    0,
  );
  const labels = Array.from({ length: maxLen }, (_, i) => String(i + 1));
  const cols: Column[] = list.map((s, i) => ({
    name: nameOf(s, i),
    dataset: i,
    values: (s.type === 'density' && s.data ? (s.data as readonly number[]) : []).slice(),
  }));
  return {
    labels,
    labelTitle: 'Sample',
    slices: false,
    columns: cols,
    count: list.length,
    save(chart, _, values) {
      if (options.series) {
        if (list.every((s) => s.id)) {
          chart.update({
            series: list.map((s, i) => ({
              id: s.id!,
              data: values[i]!.filter((v): v is number => v !== null),
            })),
          });
        } else {
          const next = list.map(
            (s, i) => ({ ...s, data: values[i]!.filter((v): v is number => v !== null) }) as Series,
          );
          chart.replace({ ...options, series: [next[0]!, ...next.slice(1)] });
        }
      } else {
        chart.update({ data: values[0]!.filter((v): v is number => v !== null) });
      }
    },
    add(chart, values) {
      const n = nextNumber(
        list.map((s, i) => nameOf(s, i)),
        'Series ',
      );
      const id = 'density' + n;
      const clean = values.filter((v): v is number => v !== null);
      if (options.series) {
        chart.update({ series: [{ type: 'density', id, name: 'Series ' + n, data: clean }] });
      } else {
        const base = asSeries(options);
        chart.replace({
          ...base,
          series: [base.series[0]!, { type: 'density', id, name: 'Series ' + n, data: clean }],
        });
      }
    },
    remove(chart, index) {
      removeSeries(chart, index);
    },
  };
}

function dumbbellGrid(options: Options): Grid | undefined {
  const list = options.series ?? [options];
  const first = list[0];
  if (!first || first.type !== 'dumbbell' || first.encode || !first.data.length) return;
  const parseRows = (data: readonly DumbbellDatum[]) =>
    data.map((d, i) =>
      Array.isArray(d)
        ? { name: String(d[0]), start: Number(d[1]), end: Number(d[2]) }
        : {
            name: String((d as { name: unknown }).name ?? i + 1),
            start: (d as { start: number }).start,
            end: (d as { end: number }).end,
          },
    );
  const firstRows = parseRows(first.data);
  const names = firstRows.map((r) => r.name);
  const columns: Column[] = [];
  for (const [dataset, item] of list.entries()) {
    if (item.type !== 'dumbbell' || item.encode || item.data.length !== names.length) return;
    const rows = parseRows(item.data);
    const name = nameOf(item, dataset);
    columns.push(
      { name, dataset, coordinate: 'Start', values: rows.map((r) => r.start) },
      { name, dataset, coordinate: 'End', values: rows.map((r) => r.end) },
    );
  }
  const pack = (keys: readonly Label[], starts: NumericData, ends: NumericData): DumbbellDatum[] =>
    keys.map((k, i) => [String(k), starts[i] ?? 0, ends[i] ?? 0]);
  return {
    labels: names,
    labelTitle: 'Category',
    slices: false,
    dumbbell: true,
    columns,
    count: list.length,
    save(chart, keys, values) {
      const packed = list.map((_, i) => pack(keys, values[i * 2]!, values[i * 2 + 1]!));
      if (!options.series) {
        chart.update({ data: packed[0]! });
      } else if (list.every((s) => s.id)) {
        chart.update({
          series: list.map((s, i) => ({ id: s.id!, data: packed[i]! })),
        });
      } else {
        const next = list.map((s, i) => ({ ...s, data: packed[i]! }) as Series);
        chart.replace({ ...options, series: [next[0]!, ...next.slice(1)] });
      }
    },
    add(chart, values) {
      const current = asSeries(options);
      const template = current.series[0];
      if (template.type !== 'dumbbell' || template.encode) return;
      const addedData: DumbbellDatum[] = names.map((name, i) => {
        const s = values[i] ?? 45;
        return [name, s, s + 12];
      });
      const added = {
        ...template,
        id: seriesId(current.series, 'dumbbell'),
        name: 'Series ' + nextNumber(current.series.map(nameOf), 'Series '),
        data: addedData,
      };
      delete added.color;
      if (added.style) {
        added.style = { ...added.style };
        delete added.style.fill;
        delete added.style.stroke;
      }
      if (options.series) chart.update({ series: [added] });
      else chart.replace({ ...current, series: [template, added] });
    },
    remove: removeSeries,
  };
}

function parallelGrid(
  dims: readonly (
    | string
    | { readonly key: string; readonly name?: string; readonly min?: number; readonly max?: number }
  )[],
  data: readonly ParallelDatum[],
  write: (chart: Preview, data: readonly ParallelDatum[]) => void,
): Grid {
  const names = data.map((d, i) => d.name ?? `Item ${i + 1}`);
  const keys = dims.map((d) => (typeof d === 'string' ? d : d.key));
  const titles = dims.map((d) => (typeof d === 'string' ? d : (d.name ?? d.key)));
  const ranges: (readonly [number, number])[] = dims.map((d, ki) => {
    const key = keys[ki]!;
    if (typeof d === 'object' && d.min !== undefined && d.max !== undefined) {
      return [d.min, d.max] as const;
    }
    const vals = data.map((item) => item.values[key] ?? 0);
    return [Math.min(...vals), Math.max(...vals)] as const;
  });
  const groupIdx = new Map<string, number>();
  const groupNames: string[] = [];
  const indices = data.map((d, i) => {
    const key = d.group ?? d.name ?? `Item ${i + 1}`;
    let idx = groupIdx.get(key);
    if (idx === undefined) {
      idx = groupIdx.size;
      groupIdx.set(key, idx);
      groupNames.push(key);
    }
    return idx;
  });
  return {
    labels: names,
    labelTitle: 'Item',
    slices: false,
    itemLabel: 'item',
    note: 'Edit dimension values for each item. Add or remove one item at a time.',
    structure: { kind: 'branch', names: groupNames, indices },
    columns: keys.map((key, ki) => ({
      name: titles[ki]!,
      range: ranges[ki]!,
      values: data.map((d) => d.values[key] ?? 0),
    })),
    count: data.length,
    save(chart, _, values) {
      write(
        chart,
        data.map((d, i) => {
          const nextVals: Record<string, number> = { ...d.values };
          keys.forEach((key, ki) => {
            nextVals[key] = values[ki]![i] ?? nextVals[key] ?? 0;
          });
          return { ...d, values: nextVals };
        }),
      );
    },
    add(chart) {
      const name = 'Item ' + nextNumber(names, 'Item ');
      const nextVals: Record<string, number> = {};
      keys.forEach((key, ki) => {
        const [lo, hi] = ranges[ki]!;
        const v = lo + Math.random() * (hi - lo);
        nextVals[key] = hi - lo >= 20 ? Math.round(v) : Number(v.toFixed(1));
      });
      write(chart, [...data, { name, group: 'Custom', values: nextVals }]);
    },
    remove(chart, index) {
      if (data.length > 1)
        write(
          chart,
          data.filter((_, i) => i !== index),
        );
    },
  };
}

function hexbinGrid(data: PointData, write: (chart: Preview, data: PointData) => void): Grid {
  const labels = data.map((_, i) => String(i + 1));
  return {
    labels,
    labelTitle: 'Point',
    slices: false,
    pointList: true,
    itemLabel: 'point',
    note: 'Edit X and Y coordinates for each sample point.',
    columns: [
      {
        name: 'Cluster',
        coordinate: 'X',
        values: data.map((p) => (typeof p[0] === 'number' ? p[0] : 0)),
      },
      {
        name: 'Cluster',
        coordinate: 'Y',
        values: data.map((p) => (typeof p[1] === 'number' ? p[1] : 0)),
      },
    ],
    count: data.length,
    save(chart, _, values) {
      write(
        chart,
        data.map((p, i) => [values[0]![i] ?? p[0], values[1]![i] ?? p[1]] as const),
      );
    },
    add(chart, values) {
      write(chart, [...data, [values[0] ?? 50, values[1] ?? 50] as const]);
    },
    remove(chart, index) {
      if (data.length > 1)
        write(
          chart,
          data.filter((_, i) => i !== index),
        );
    },
  };
}

function networkGrid(data: NetworkData, write: (chart: Preview, data: NetworkData) => void): Grid {
  const names = data.nodes.map((n) => n.name ?? n.id);
  const ids = data.nodes.map((n) => n.id);
  const groupIdx = new Map<string, number>();
  const groupNames: string[] = [];
  const indices = data.nodes.map((n) => {
    const key = n.group ?? n.id;
    let idx = groupIdx.get(key);
    if (idx === undefined) {
      idx = groupIdx.size;
      groupIdx.set(key, idx);
      groupNames.push(key);
    }
    return idx;
  });
  return {
    labels: names,
    labelTitle: 'Node',
    slices: false,
    minCount: 2,
    itemLabel: 'node',
    note: 'Edit node weights. Add or remove one node at a time (minimum 2).',
    structure: { kind: 'branch', names: groupNames, indices },
    columns: [{ name: 'Weight', values: data.nodes.map((n) => n.value ?? 1) }],
    count: data.nodes.length,
    save(chart, _, values) {
      write(chart, {
        nodes: data.nodes.map((n, i) => ({ ...n, value: Math.max(1, values[0]![i] ?? 1) })),
        links: data.links,
      });
    },
    add(chart, values) {
      const n = nextNumber(ids, 'node-');
      const id = 'node-' + n;
      const name = 'Node ' + n;
      const anchor = ids[data.nodes.length % ids.length];
      write(chart, {
        nodes: [...data.nodes, { id, name, value: Math.max(1, values[0] ?? 8) }],
        links: anchor ? [...data.links, { source: anchor, target: id, value: 4 }] : data.links,
      });
    },
    remove(chart, index) {
      if (data.nodes.length <= 2) return;
      const removed = ids[index];
      write(chart, {
        nodes: data.nodes.filter((_, i) => i !== index),
        links: data.links.filter((l) => l.source !== removed && l.target !== removed),
      });
    },
  };
}

function chordGrid(data: ChordData, write: (chart: Preview, data: ChordData) => void): Grid {
  const names = [...data.names];
  const rowTotals = data.matrix.map((row) => row.reduce((a, b) => a + b, 0));
  return {
    labels: names,
    labelTitle: 'Region',
    slices: false,
    minCount: 2,
    itemLabel: 'region',
    note: 'Edit outgoing flow totals. Add or remove one region at a time (minimum 2).',
    structure: { kind: 'branch', names, indices: names.map((_, i) => i) },
    columns: [{ name: 'Flow', values: rowTotals }],
    count: names.length,
    save(chart, _, values) {
      const nextMatrix = data.matrix.map((row, i) => {
        const oldTotal = rowTotals[i] || 1;
        const target = Math.max(1, Math.round(values[0]![i] ?? oldTotal));
        const scaled = row.map((v, j) =>
          j === i ? 0 : Math.max(0, Math.round((v / oldTotal) * target)),
        );
        const diff = target - scaled.reduce((a, b) => a + b, 0);
        const fixIdx = scaled.findIndex((_, j) => j !== i);
        if (diff !== 0 && fixIdx >= 0) scaled[fixIdx] = Math.max(0, scaled[fixIdx]! + diff);
        return scaled;
      });
      write(chart, { names: data.names, matrix: nextMatrix });
    },
    add(chart, values) {
      const name = 'Region ' + nextNumber(names, 'Region ');
      const w = Math.max(2, Math.round((values[0] ?? 20) / Math.max(1, names.length)));
      const nextMatrix = data.matrix.map((row) => [...row, w]);
      nextMatrix.push([...names.map(() => w), 0]);
      write(chart, { names: [...data.names, name], matrix: nextMatrix });
    },
    remove(chart, index) {
      if (names.length <= 2) return;
      write(chart, {
        names: data.names.filter((_, i) => i !== index),
        matrix: data.matrix
          .filter((_, i) => i !== index)
          .map((row) => row.filter((_, j) => j !== index)),
      });
    },
  };
}

function timelineGrid(
  data: readonly TimelineEvent[],
  write: (chart: Preview, data: readonly TimelineEvent[]) => void,
): Grid {
  const firstYear = data[0] ? new Date(Date.parse(String(data[0].date))).getUTCFullYear() : 2026;
  const baseYear = Number.isFinite(firstYear) ? firstYear : 2026;
  const yearStart = Date.UTC(baseYear, 0, 1);
  const toDay = (d: string | number | Date) =>
    Math.max(1, Math.min(365, Math.round((Date.parse(String(d)) - yearStart) / 86_400_000) + 1));
  const fromDay = (day: number) =>
    new Date(yearStart + (Math.max(1, Math.min(365, Math.round(day))) - 1) * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const names = data.map((e) => e.title);
  const groupIdx = new Map<string, number>();
  const groupNames: string[] = [];
  const indices = data.map((e) => {
    const key = e.group ?? e.title;
    let idx = groupIdx.get(key);
    if (idx === undefined) {
      idx = groupIdx.size;
      groupIdx.set(key, idx);
      groupNames.push(key);
    }
    return idx;
  });
  return {
    labels: names,
    labelTitle: 'Milestone',
    slices: false,
    itemLabel: 'milestone',
    note: `Edit milestone day of year (1–365 in ${baseYear}). Add or remove one milestone at a time.`,
    structure: { kind: 'branch', names: groupNames, indices },
    columns: [{ name: 'Day', values: data.map((e) => toDay(e.date)) }],
    count: data.length,
    save(chart, _, values) {
      write(
        chart,
        data.map((e, i) => ({
          ...e,
          date: fromDay(values[0]![i] ?? toDay(e.date)),
        })),
      );
    },
    add(chart, values) {
      const n = nextNumber(names, 'Milestone ');
      const lastDay = data.reduce((m, e) => Math.max(m, toDay(e.date)), 1);
      const nextDay = Math.min(365, Math.max(1, lastDay + 20));
      write(chart, [
        ...data,
        {
          id: 'm' + (Date.now() % 100000) + '-' + n,
          date: fromDay(values[0] ? Math.min(365, Math.max(nextDay, values[0])) : nextDay),
          title: 'Milestone ' + n,
          group: 'GA',
        },
      ]);
    },
    remove(chart, index) {
      if (data.length <= 1) return;
      write(
        chart,
        data.filter((_, i) => i !== index),
      );
    },
  };
}

function streamgraphGrid(
  data: StreamgraphData,
  write: (chart: Preview, data: StreamgraphData) => void,
): Grid {
  const names = data.series.map((s) => s.name);
  return {
    labels: names,
    labelTitle: 'Stream',
    slices: false,
    itemLabel: 'stream',
    note: 'Edit average stream volume. Add or remove one stream at a time.',
    structure: { kind: 'branch', names, indices: data.series.map((_, i) => i) },
    columns: [
      {
        name: 'Average',
        values: data.series.map((s) =>
          Math.round(s.values.reduce((a, b) => a + b, 0) / Math.max(1, s.values.length)),
        ),
      },
    ],
    count: data.series.length,
    save(chart, _, values) {
      write(chart, {
        labels: data.labels,
        series: data.series.map((s, i) => {
          const oldAvg = s.values.reduce((a, b) => a + b, 0) / Math.max(1, s.values.length) || 1;
          const nextAvg = Math.max(1, values[0]![i] ?? oldAvg);
          const ratio = nextAvg / oldAvg;
          return { name: s.name, values: s.values.map((v) => Math.max(1, Math.round(v * ratio))) };
        }),
      });
    },
    add(chart, values) {
      const n = nextNumber(names, 'Stream ');
      const base = Math.max(8, Math.round(values[0] ?? 20));
      write(chart, {
        labels: data.labels,
        series: [
          ...data.series,
          {
            name: 'Stream ' + n,
            values: data.labels.map((_, t) => Math.max(4, Math.round(base + Math.sin(t + n) * 6))),
          },
        ],
      });
    },
    remove(chart, index) {
      if (data.series.length <= 1) return;
      write(chart, { labels: data.labels, series: data.series.filter((_, i) => i !== index) });
    },
  };
}

function marimekkoGrid(
  data: readonly MarimekkoColumn[],
  write: (chart: Preview, data: readonly MarimekkoColumn[]) => void,
): Grid {
  const names = data.map((c) => c.name);
  const segNames = data[0]?.segments.map((s) => s.name) ?? ['Tier 1'];
  return {
    labels: names,
    labelTitle: 'Column',
    slices: false,
    itemLabel: 'column',
    note: 'Edit column totals (segments scale proportionally). Add or remove one column at a time.',
    structure: { kind: 'branch', names: segNames, indices: data.map((_, i) => i) },
    columns: [
      {
        name: 'Total',
        values: data.map((c) => c.segments.reduce((a, s) => a + s.value, 0)),
      },
    ],
    count: data.length,
    save(chart, _, values) {
      write(
        chart,
        data.map((c, i) => {
          const oldTotal = c.segments.reduce((a, s) => a + s.value, 0) || 1;
          const nextTotal = Math.max(c.segments.length, Math.round(values[0]![i] ?? oldTotal));
          const scaled = c.segments.map((s) => (s.value / oldTotal) * nextTotal);
          const nextVals = scaled.map((v) => Math.max(1, Math.round(v)));
          let diff = nextTotal - nextVals.reduce((a, b) => a + b, 0);
          for (let k = nextVals.length - 1; diff !== 0 && k >= 0; k--) {
            if (diff > 0) {
              nextVals[k]! += diff;
              diff = 0;
            } else if (nextVals[k]! > 1) {
              const take = Math.min(nextVals[k]! - 1, -diff);
              nextVals[k]! -= take;
              diff += take;
            }
          }
          return {
            name: c.name,
            segments: c.segments.map((s, si) => ({ name: s.name, value: nextVals[si]! })),
          };
        }),
      );
    },
    add(chart, values) {
      const n = nextNumber(names, 'Region ');
      const per = Math.max(4, Math.round((values[0] ?? 45) / segNames.length));
      write(chart, [
        ...data,
        {
          name: 'Region ' + n,
          segments: segNames.map((name, k) => ({
            name,
            value: Math.max(2, per + (k === 0 ? 4 : -k)),
          })),
        },
      ]);
    },
    remove(chart, index) {
      if (data.length <= 1) return;
      write(
        chart,
        data.filter((_, i) => i !== index),
      );
    },
  };
}

function vennGrid(
  data: readonly VennSet[],
  write: (chart: Preview, data: readonly VennSet[]) => void,
): Grid {
  const labels = data.map((d) => d.label ?? d.sets.join(' & '));
  const baseNames = [...new Set(data.flatMap((d) => d.sets))];
  const existing = new Set(data.map((d) => [...d.sets].sort().join(' & ')));
  const candidates: string[][] = [];
  for (let i = 0; i < baseNames.length; i++) {
    for (let j = i + 1; j < baseNames.length; j++) {
      candidates.push([baseNames[i]!, baseNames[j]!].sort());
    }
  }
  if (baseNames.length === 3) candidates.push([...baseNames].sort());
  const nextCandidate = candidates.find((c) => !existing.has(c.join(' & ')));
  return {
    labels,
    labelTitle: 'Region',
    slices: false,
    canAdd: Boolean(nextCandidate),
    itemLabel: 'intersection',
    note: 'Edit set and intersection sizes. Add available intersections or remove regions.',
    structure: {
      kind: 'branch',
      names: baseNames,
      indices: data.map((d) => Math.max(0, baseNames.indexOf(d.sets[0]!))),
    },
    columns: [{ name: 'Count', values: data.map((d) => d.value) }],
    count: data.length,
    save(chart, _, values) {
      write(
        chart,
        data.map((d, i) => ({ ...d, value: Math.max(1, values[0]![i] ?? d.value) })),
      );
    },
    add(chart, values) {
      if (!nextCandidate) return;
      write(chart, [
        ...data,
        { sets: nextCandidate, value: Math.max(3, Math.round(values[0] ?? 10)) },
      ]);
    },
    remove(chart, index) {
      if (data.length <= 1) return;
      write(
        chart,
        data.filter((_, i) => i !== index),
      );
    },
  };
}

export function dataGrid(options: Options): Grid | undefined {
  const series: readonly Series[] = options.series ?? [options];
  const single = series.length === 1 ? series[0] : undefined;
  if (
    single &&
    (single.type === 'pie' ||
      single.type === 'funnel' ||
      single.type === 'polarBar' ||
      single.type === 'radialBar' ||
      single.type === 'waffle') &&
    !single.encode
  ) {
    const itemLabel =
      single.type === 'funnel'
        ? 'stage'
        : single.type === 'radialBar' || single.type === 'waffle'
          ? 'segment'
          : undefined;
    const isNamed = typeof single.data[0] === 'object' && single.data[0] !== null;
    const addPrefix =
      single.type === 'funnel'
        ? 'Stage '
        : single.type === 'radialBar' || single.type === 'waffle'
          ? 'Segment '
          : single.type === 'pie' && isNamed
            ? 'Device '
            : 'Slice ';
    return pieGrid(
      single.data,
      options.labels,
      (chart, keys, values, named) => {
        const nextData = named
          ? keys.map((name, i) => ({ name: String(name), value: values[i]! }))
          : values;
        const nextLabels = named ? {} : { labels: keys };
        if (options.series) {
          chart.replace({
            ...options,
            ...nextLabels,
            series: [{ ...single, data: nextData } as Series],
          });
        } else {
          chart.update({ ...nextLabels, data: nextData });
        }
      },
      addPrefix,
      itemLabel,
    );
  }
  if (
    single?.type === 'treemap' ||
    single?.type === 'sunburst' ||
    single?.type === 'tree' ||
    single?.type === 'pack' ||
    single?.type === 'icicle'
  )
    return treeGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'bullet')
    return bulletGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'calendar')
    return calendarGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'gantt')
    return ganttGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'violin')
    return violinGrid(single.data, options.labels, (chart, labels, data) => {
      if (options.series) chart.replace({ ...options, labels, series: [{ ...single, data }] });
      else chart.update({ labels, data });
    });
  if (series.every((s) => s.type === 'density')) return densityGrid(options);
  if (series.every((s) => s.type === 'dumbbell')) return dumbbellGrid(options);
  if (single?.type === 'parallel')
    return parallelGrid(single.dimensions, single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if ((single?.type === 'hexbin' || single?.type === 'contour') && !single.encode)
    return hexbinGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'streamgraph')
    return streamgraphGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'marimekko')
    return marimekkoGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'venn')
    return vennGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'network')
    return networkGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'chord')
    return chordGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'timeline')
    return timelineGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (series.some((s) => s.type === 'errorBar')) return errorBarComposedGrid(options);
  if (single?.type === 'sankey')
    return flowGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (single?.type === 'map')
    return mapGrid(single.data, (chart, data) => {
      if (options.series) chart.replace({ ...options, series: [{ ...single, data }] });
      else chart.update({ data });
    });
  if (series.some((s) => s.type === 'boxplot'))
    return boxplotGrid(options, asSeries(options).series);
  if (series.some((s) => s.type === 'gauge')) return gaugeGrid(options, asSeries(options).series);
  if (series.some((s) => s.type === 'candlestick' || s.type === 'ohlc'))
    return candlestickGrid(options, asSeries(options).series);
  if (series.some((s) => s.type === 'waterfall'))
    return waterfallGrid(options, asSeries(options).series);
  if (series.some((s) => s.type === 'rangeBar' || s.type === 'rangeArea'))
    return rangeGrid(options, asSeries(options).series);
  if (series.some((s) => s.type === 'scatter'))
    return scatterGrid(options, asSeries(options).series);
  if (options.series && options.data && options.axes?.['y2'])
    return recordGrid(options.series, options.data);
  const first = series[0]!.data;
  if (
    !first ||
    !('length' in first) ||
    !series.every(
      (s) =>
        s.type !== 'pie' &&
        s.type !== 'rangeBar' &&
        s.type !== 'rangeArea' &&
        s.type !== 'candlestick' &&
        s.type !== 'waterfall' &&
        s.type !== 'boxplot' &&
        s.type !== 'gauge' &&
        s.type !== 'treemap' &&
        s.type !== 'sunburst' &&
        s.type !== 'sankey' &&
        s.type !== 'funnel' &&
        s.type !== 'polarBar' &&
        s.type !== 'map' &&
        s.type !== 'bullet' &&
        s.type !== 'calendar' &&
        s.type !== 'gantt' &&
        s.type !== 'errorBar' &&
        s.type !== 'tree' &&
        s.type !== 'violin' &&
        s.type !== 'density' &&
        s.type !== 'dumbbell' &&
        s.type !== 'parallel' &&
        s.type !== 'hexbin' &&
        s.type !== 'network' &&
        s.type !== 'chord' &&
        s.type !== 'pack' &&
        s.type !== 'icicle' &&
        s.type !== 'timeline' &&
        s.type !== 'radialBar' &&
        s.type !== 'waffle' &&
        s.type !== 'ohlc' &&
        s.type !== 'streamgraph' &&
        s.type !== 'marimekko' &&
        s.type !== 'contour' &&
        s.type !== 'venn' &&
        !s.encode &&
        s.data.length === first.length,
    )
  )
    return;
  const points = Array.isArray(first[0]);
  const histogram = series.every((s) => s.type === 'histogram');
  const labels = points
    ? (first as PointData).map((p) => p[0])
    : histogram
      ? first.map((_, i) => i + 1)
      : (options.labels ?? first.map((_, i) => String(i)));
  const columns: Column[] = [];
  for (const item of series) {
    if (points !== Array.isArray((item.data as PointData)[0])) return;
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
    heatmap: series[0]?.type === 'heatmap',
    histogram,
    radar: series[0]?.type === 'radar',
    radarMax: options.radar?.max,
    labelTitle:
      series[0]?.type === 'heatmap'
        ? 'Column'
        : histogram
          ? 'Sample'
          : series[0]?.type === 'radar'
            ? 'Axis'
            : labels[0] instanceof Date
              ? 'Date (UTC)'
              : points
                ? 'X'
                : 'Label',
    columns,
    slices: false,
    count: series.length,
    save(chart, keys, values) {
      const labels =
        !points && !histogram && (options.labels || keys !== this.labels) ? { labels: keys } : {};
      if (options.series) {
        if (series.some((s) => !s.id)) {
          const next = series.map((s, i) => {
            if (
              s.type === 'pie' ||
              s.type === 'scatter' ||
              s.type === 'rangeBar' ||
              s.type === 'rangeArea' ||
              s.type === 'candlestick' ||
              s.type === 'waterfall' ||
              s.type === 'boxplot' ||
              s.type === 'treemap' ||
              s.type === 'sunburst' ||
              s.type === 'sankey' ||
              s.type === 'funnel' ||
              s.type === 'polarBar' ||
              s.type === 'gauge' ||
              s.type === 'map' ||
              s.type === 'bullet' ||
              s.type === 'calendar' ||
              s.type === 'gantt' ||
              s.type === 'errorBar' ||
              s.type === 'tree' ||
              s.type === 'violin' ||
              s.type === 'density' ||
              s.type === 'dumbbell' ||
              s.type === 'parallel' ||
              s.type === 'hexbin' ||
              s.type === 'network' ||
              s.type === 'chord' ||
              s.type === 'pack' ||
              s.type === 'icicle' ||
              s.type === 'timeline' ||
              s.type === 'radialBar' ||
              s.type === 'waffle' ||
              s.type === 'ohlc' ||
              s.type === 'streamgraph' ||
              s.type === 'marimekko' ||
              s.type === 'contour' ||
              s.type === 'venn' ||
              s.encode
            )
              throw new Error('Expected positional data.');
            return withValues(s, pack(keys, values[i]!));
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

function xSampler(values: NumericData) {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value === null) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return { min, max, sample: () => Number((min + Math.random() * (max - min)).toFixed(2)) };
}

const sampleSize = () => 1 + Math.floor(Math.random() * 100);

function sampler(grid: Grid, range: Example['range'], index?: number) {
  const column = index === undefined ? undefined : grid.columns[index];
  const percent = column?.percent ?? grid.columns.some((c) => c.percent !== undefined);
  // A new scatter dataset uses the longest existing column as its row count.
  const source = column ?? grid.columns.find((c) => c.values.length === grid.labels.length)!;
  if (column?.coordinate === 'X') return { source, ...xSampler(column.values) };
  if (column?.coordinate === 'Size') return { source, min: 1, max: 100, sample: sampleSize };
  if (column?.range) {
    const [lo, hi] = column.range;
    const sample = () => {
      const v = lo + Math.random() * (hi - lo);
      return hi - lo >= 20 ? Math.round(v) : Number(v.toFixed(1));
    };
    return { source, min: lo, max: hi, sample };
  }
  if (grid.radar) {
    const max = grid.radarMax ?? 100;
    const min = max * 0.35;
    return {
      source,
      min,
      max,
      sample: () => Math.min(max, Number((max * (0.35 + Math.random() * 0.6)).toPrecision(2))),
    };
  }
  const [lower, max] = percent ? [25, 55] : range;
  const min = grid.slices || source.percentStack ? Math.max(0, lower) : lower;
  if (grid.candlestick) {
    const coord = column?.coordinate;
    const [lo, hi] = coord === 'Low' ? [21, 29] : coord === 'High' ? [43, 58] : [31, 41];
    const sample = () => lo + Math.floor(Math.random() * (hi - lo + 1));
    return { min: lo, max: hi, sample, source };
  }
  if (grid.boxplot) {
    const coord = column?.coordinate;
    const [lo, hi] =
      coord === 'Min'
        ? [8, 14]
        : coord === 'Q1'
          ? [16, 20]
          : coord === 'Median'
            ? [22, 26]
            : coord === 'Q3'
              ? [28, 32]
              : [35, 48];
    const sample = () => lo + Math.floor(Math.random() * (hi - lo + 1));
    return { min: lo, max: hi, sample, source };
  }
  if (grid.range) {
    const mid = Math.floor((min + max) / 2);
    const isHigh = column?.coordinate === 'High';
    const lo = isHigh ? mid + 1 : min;
    const hi = isHigh ? max : mid - 1;
    const sample = () => lo + Math.floor(Math.random() * (hi - lo + 1));
    return { min: lo, max: hi, sample, source };
  }
  if (grid.dumbbell) {
    const mid = Math.floor((min + max) / 2);
    const isEnd = column?.coordinate === 'End';
    const lo = isEnd ? mid + 1 : min;
    const hi = isEnd ? max : mid;
    const sample = () => lo + Math.floor(Math.random() * (hi - lo + 1));
    return { min: lo, max: hi, sample, source };
  }
  const sample = () => (min + Math.floor(Math.random() * (max - min + 1))) / (percent ? 100 : 1);
  return { min, max, sample, source };
}

export function randomValues(grid: Grid, range: Example['range'], index?: number): NumericData {
  const { min, max, sample, source } = sampler(grid, range, index);
  const column = index === undefined ? undefined : grid.columns[index];
  if (grid.structure && !column?.range && !grid.colorScale) {
    const weight = () => Math.max(1, sample());
    if (index === undefined) return [weight()];
    return source.values.map((v) => (v === null ? null : weight()));
  }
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

function columnKeys(options: Options, grid: Grid) {
  const series = options.series ?? [options];
  return grid.columns.map(({ coordinate, dataset }, i) => {
    const id = series[dataset ?? i]?.id;
    return id && coordinate ? coordinate + ':' + id : id;
  });
}

export function pointStore(
  options: Options,
  previous?: PointStore,
  example?: Example,
): PointStore | undefined {
  const grid = dataGrid(options);
  if (!grid || grid.slices || grid.structure || grid.labels.length < 2 || grid.labels.length > 60)
    return;
  if (grid.columns.some((c) => c.values.length !== grid.labels.length)) return;
  // The slider restores numeric columns only. Preserve extra fields on custom records.
  for (const s of options.series ?? [options]) {
    if (s.type !== 'scatter' || !s.encode || !s.data) continue;
    const { x, y, size } = s.encode;
    if (s.data.some((row) => Object.keys(row).some((k) => k !== x && k !== y && k !== size)))
      return;
  }
  const keys = columnKeys(options, grid);
  const length = grid.labels.length;
  const retained = keys.some((key) => key && previous?.values.has(key)) ? previous : undefined;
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
  for (const [i, key] of keys.entries()) {
    if (!key) return;
    const existing = retained?.values.get(key);
    values.set(key, [...grid.columns[i]!.values, ...(existing?.slice(length) ?? [])]);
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
  const values = columnKeys(options, grid).map((key, i) => {
    const saved = store.values.get(key!)!;
    if (saved.length >= count) return saved.slice(0, count);
    const more = Array.from({ length: count - saved.length }, sampler(grid, range, i).sample);
    return [...saved, ...more];
  });
  grid.save(chart, labels, values);
}
