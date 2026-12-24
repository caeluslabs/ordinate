import { familyCompiler } from '../compile/series/family.js';
import { builtin } from '../registry/builtin.js';
import type { Registration } from '../api/ordinate-api.js';
import { barSeriesCompiler } from '../compile/series/bar.js';
import { boxplotSeriesCompiler } from '../compile/series/boxplot.js';
import { bulletSeriesCompiler } from '../compile/series/bullet.js';
import { calendarSeriesCompiler } from '../compile/series/calendar.js';
import { candlestickSeriesCompiler } from '../compile/series/candlestick.js';
import { chordSeriesCompiler } from '../compile/series/chord.js';
import { densitySeriesCompiler } from '../compile/series/density.js';
import { dumbbellSeriesCompiler } from '../compile/series/dumbbell.js';
import { errorBarSeriesCompiler } from '../compile/series/error-bar.js';
import { funnelSeriesCompiler, polarBarSeriesCompiler } from '../compile/series/funnel-polar.js';
import { ganttSeriesCompiler } from '../compile/series/gantt.js';
import { gaugeSeriesCompiler } from '../compile/series/gauge.js';
import { hexbinSeriesCompiler } from '../compile/series/hexbin.js';
import { histogramSeriesCompiler } from '../compile/series/histogram.js';
import { lineSeriesCompiler } from '../compile/series/line.js';
import { heatmapSeriesCompiler } from '../compile/series/heatmap.js';
import { networkSeriesCompiler } from '../compile/series/network.js';
import { parallelSeriesCompiler } from '../compile/series/parallel.js';
import { radarSeriesCompiler } from '../compile/series/radar.js';
import { rangeAreaSeriesCompiler } from '../compile/series/range-area.js';
import { rangeBarSeriesCompiler } from '../compile/series/range-bar.js';
import { scatterSeriesCompiler } from '../compile/series/scatter.js';
import { timelineSeriesCompiler } from '../compile/series/timeline.js';
import { violinSeriesCompiler } from '../compile/series/violin.js';
import { pieSeriesCompiler } from '../compile/series/pie.js';
import { waterfallSeriesCompiler } from '../compile/series/waterfall.js';

export type { Registration } from '../api/ordinate-api.js';

/** Bar chart series compiler registration for `Chart.use(bar)`. */
export const bar: Registration = /* @__PURE__ */ builtin('series', 'bar', barSeriesCompiler);

/** Line & area chart series compiler registration for `Chart.use(line)`. */
export const line: Registration = /* @__PURE__ */ builtin('series', 'line', lineSeriesCompiler);

/** Pie & donut chart series compiler registration for `Chart.use(pie)`. */
export const pie: Registration = /* @__PURE__ */ builtin('series', 'pie', pieSeriesCompiler);

/** Scatter plot registration for `Chart.use(scatter)`. */
export const scatter: Registration = /* @__PURE__ */ builtin(
  'series',
  'scatter',
  scatterSeriesCompiler,
);

export const heatmap: Registration = /* @__PURE__ */ builtin(
  'series',
  'heatmap',
  heatmapSeriesCompiler,
);
export const radar: Registration = /* @__PURE__ */ builtin('series', 'radar', radarSeriesCompiler);

/** Histogram series registration for `Chart.use(histogram)`. */
export const histogram: Registration = /* @__PURE__ */ builtin(
  'series',
  'histogram',
  histogramSeriesCompiler,
);

/** Floating range-bar series registration for `Chart.use(rangeBar)`. */
export const rangeBar: Registration = /* @__PURE__ */ builtin(
  'series',
  'rangeBar',
  rangeBarSeriesCompiler,
);

/** Min/max band range-area series registration for `Chart.use(rangeArea)`. */
export const rangeArea: Registration = /* @__PURE__ */ builtin(
  'series',
  'rangeArea',
  rangeAreaSeriesCompiler,
);

/** OHLC candlestick series registration for `Chart.use(candlestick)`. */
export const candlestick: Registration = /* @__PURE__ */ builtin(
  'series',
  'candlestick',
  candlestickSeriesCompiler,
);

/** Cumulative waterfall series registration for `Chart.use(waterfall)`. */
export const waterfall: Registration = /* @__PURE__ */ builtin(
  'series',
  'waterfall',
  waterfallSeriesCompiler,
);

/** Statistical box-and-whisker series registration for `Chart.use(boxplot)`. */
export const boxplot: Registration = /* @__PURE__ */ builtin(
  'series',
  'boxplot',
  boxplotSeriesCompiler,
);

/** Polar KPI dial series registration for `Chart.use(gauge)`. */
export const gauge: Registration = /* @__PURE__ */ builtin('series', 'gauge', gaugeSeriesCompiler);

/** Proportional stage funnel series registration for `Chart.use(funnel)`. */
export const funnel: Registration = /* @__PURE__ */ builtin(
  'series',
  'funnel',
  funnelSeriesCompiler,
);

/** Radial polar bar series registration for `Chart.use(polarBar)`. */
export const polarBar: Registration = /* @__PURE__ */ builtin(
  'series',
  'polarBar',
  polarBarSeriesCompiler,
);
/** Qualitative KPI bullet chart registration for `Chart.use(bullet)`. */
export const bullet: Registration = /* @__PURE__ */ builtin(
  'series',
  'bullet',
  bulletSeriesCompiler,
);
/** UTC calendar heatmap registration for `Chart.use(calendar)`. */
export const calendar: Registration = /* @__PURE__ */ builtin(
  'series',
  'calendar',
  calendarSeriesCompiler,
);
/** Timeline Gantt chart registration for `Chart.use(gantt)`. */
export const gantt: Registration = /* @__PURE__ */ builtin('series', 'gantt', ganttSeriesCompiler);
/** Composable Cartesian error bar registration for `Chart.use(errorBar)`. */
export const errorBar: Registration = /* @__PURE__ */ builtin(
  'series',
  'errorBar',
  errorBarSeriesCompiler,
);
/** Cartesian KDE violin plot registration for `Chart.use(violin)`. */
export const violin: Registration = /* @__PURE__ */ builtin(
  'series',
  'violin',
  violinSeriesCompiler,
);
/** Cartesian Gaussian KDE density curve registration for `Chart.use(density)`. */
export const density: Registration = /* @__PURE__ */ builtin(
  'series',
  'density',
  densitySeriesCompiler,
);
/** Cartesian dumbbell comparison chart registration for `Chart.use(dumbbell)`. */
export const dumbbell: Registration = /* @__PURE__ */ builtin(
  'series',
  'dumbbell',
  dumbbellSeriesCompiler,
);
/** Multi-axis parallel coordinates registration for `Chart.use(parallel)`. */
export const parallel: Registration = /* @__PURE__ */ builtin(
  'series',
  'parallel',
  parallelSeriesCompiler,
);
/** 2D hexagonal binning density chart registration for `Chart.use(hexbin)`. */
export const hexbin: Registration = /* @__PURE__ */ builtin(
  'series',
  'hexbin',
  hexbinSeriesCompiler,
);
/** Force-directed / circular network graph registration for `Chart.use(network)`. */
export const network: Registration = /* @__PURE__ */ builtin(
  'series',
  'network',
  networkSeriesCompiler,
);
/** Circular flow chord diagram registration for `Chart.use(chord)`. */
export const chord: Registration = /* @__PURE__ */ builtin('series', 'chord', chordSeriesCompiler);
/** Chronological milestone timeline chart registration for `Chart.use(timeline)`. */
export const timeline: Registration = /* @__PURE__ */ builtin(
  'series',
  'timeline',
  timelineSeriesCompiler,
);
const packSeriesCompiler = /* @__PURE__ */ familyCompiler('pack');
/** Nested circle packing hierarchy registration for `Chart.use(pack)`. */
export const pack: Registration = /* @__PURE__ */ builtin('series', 'pack', packSeriesCompiler);
const icicleSeriesCompiler = /* @__PURE__ */ familyCompiler('icicle');
/** Contiguous level partition icicle chart registration for `Chart.use(icicle)`. */
export const icicle: Registration = /* @__PURE__ */ builtin(
  'series',
  'icicle',
  icicleSeriesCompiler,
);
const treeSeriesCompiler = /* @__PURE__ */ familyCompiler('tree');
/** Tidy node-link tree diagram registration for `Chart.use(tree)`. */
export const tree: Registration = /* @__PURE__ */ builtin('series', 'tree', treeSeriesCompiler);
const treemapSeriesCompiler = /* @__PURE__ */ familyCompiler('treemap');
export const treemap: Registration = /* @__PURE__ */ builtin(
  'series',
  'treemap',
  treemapSeriesCompiler,
);
const sunburstSeriesCompiler = /* @__PURE__ */ familyCompiler('sunburst');
export const sunburst: Registration = /* @__PURE__ */ builtin(
  'series',
  'sunburst',
  sunburstSeriesCompiler,
);
const sankeySeriesCompiler = /* @__PURE__ */ familyCompiler('sankey');
export const sankey: Registration = /* @__PURE__ */ builtin(
  'series',
  'sankey',
  sankeySeriesCompiler,
);
