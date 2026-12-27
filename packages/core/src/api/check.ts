import { Chart, OrdinateError, defineOptions, linkCharts, token, type ErrorCode, type Plugin, type Registration, type ServerRenderOptions, type ServerScene, type Usable } from './ordinate-api.js';
import { animate } from '../entries/components.js';
import { svg } from '../entries/renderers.js';
Chart.use(svg);
new Chart('#c', {type:'bar', data:[1]}, {renderer:'svg'});
// @ts-expect-error renderer names belong in the constructor's init argument
new Chart('#c', {type:'bar', data:[1], renderer:'svg'});
new Chart('#c', {type:'scatter',data:[[0,1]]}, {renderer:'webgl'});
// @ts-expect-error unknown renderer
new Chart('#c', {type:'bar', data:[1]}, {renderer:'gpu'});
Chart.use(animate);
// @ts-expect-error a registration is not an animation configuration
new Chart('#c', {type:'bar', data:[1], animation:animate});
const data = [{month:'Jan', revenue:100, margin:.4}];
new Chart('#c', {type:'bar', labels:['Jan'], data:[100]});
new Chart('#c', {type:'bar', data, encode:{x:'month',y:'revenue'}});
new Chart('#c', {type:'pie', data:[{name:'A',value:2}]});
new Chart('#c', {series:[{type:'bar',data:[1,2]}]});
new Chart('#c',{type:'scatter',data:[[1,2],[3,4]]});
// @ts-expect-error scatter points already supply x, so shorthand labels cannot be applied
new Chart('#c',{type:'scatter',labels:['A'],data:[[1,2]]});
const points = [[1, 2], [-3, 4]] as const;
const scatter = new Chart('#c',{type:'scatter',id:'sample',data:points,style:{shape:'square',radius:6,opacity:.7}});
scatter.update({series:[{id:'sample',style:{shape:'diamond'}}]});
defineOptions({data,series:[{type:'scatter',encode:{x:'revenue',y:'margin',color:'month'}}]});
// @ts-expect-error scatter requires two coordinates
new Chart('#c',{type:'scatter',data:[1,2]});
// @ts-expect-error scatter x must be numeric
new Chart('#c',{type:'scatter',data:[['A',2]]});
// @ts-expect-error unknown field
new Chart('#c',{type:'scatter',data,encode:{x:'revenue',y:'missing'}});
// @ts-expect-error line smoothing cannot apply to independent points
new Chart('#c',{type:'scatter',data:points,smooth:true});
// @ts-expect-error no stacking points
new Chart('#c',{series:[{type:'scatter',data:points,stack:'a'}]});
// @ts-expect-error unsupported marker
new Chart('#c',{type:'scatter',data:points,style:{shape:'star'}});
const c = new Chart('#c', {data, dataKey:'month', axes:{y2:{position:'right'}}, series:[{id:'rev',type:'bar',encode:{x:'month',y:'revenue'}},{id:'margin',type:'line',encode:{x:'month',y:'margin'},axis:{y:'y2'}}]});
c.update({data, series:[{id:'rev', color:token('accent-1')}]});
c.update({theme:null, tooltip:undefined});
const brand: import('./ordinate-api.js').ThemeRegistration = {
  kind: 'theme', id: 'brand', definition: { palette: ['#123456'], tokens: { text: '#ffffff' } }
};
Chart.use(brand);
c.update({theme:'brand'});
c.on('click',{series:'rev'}, e=>console.log(e.datum));
// @ts-expect-error unknown field
new Chart('#c',{data,series:[{type:'bar',encode:{x:'month',y:'typo'}}]});
// @ts-expect-error unknown shorthand field
new Chart('#c',{type:'bar',data,encode:{x:'month',y:'typo'}});
// @ts-expect-error conflicting syntax
new Chart('#c',{type:'bar',data:[1],series:[{type:'line',data:[1]}]});
// @ts-expect-error invalid axis
new Chart('#c',{data,axes:{y2:{}},series:[{type:'line',encode:{x:'month',y:'margin'},axis:{y:'bad'}}]});
// @ts-expect-error invalid series selector
c.on('click',{series:'bad'},()=>{});
// @ts-expect-error invalid token
token('bad');
// @ts-expect-error incompatible series options
new Chart('#c',{type:'bar',data:[1],smooth:true});
defineOptions({data,series:[{type:'bar',encode:{x:'month',y:'revenue'}}]});
const named = [{name:'A',value:2}];
new Chart('#c',{type:'pie',data:named,encode:{name:'name',value:'value'}});
const opt = defineOptions({data,axes:{y2:{}},series:[{id:'rev',type:'line',encode:{x:'month',y:'margin'},axis:{y:'y2'}}]});
const d = new Chart('#c',opt);
d.on('click',{series:'rev'},()=>{});
// @ts-expect-error unknown scope after helper
 d.on('click',{series:'bad'},()=>{});
// @ts-expect-error wrong dataKey
new Chart('#c',{data,dataKey:'id',series:[{type:'bar',encode:{x:'month',y:'revenue'}}]});
// @ts-expect-error no shorthand data
new Chart('#c',{type:'line',encode:{x:'a',y:'b'}});

// ---- v0.4 additions ----
const donut = new Chart('#c', { type: 'pie', id: 'd', data: [4, 6], innerRadius: '60%', style: { borderRadius: 8 }, states: { hover: { borderRadius: 12 } } });
donut.update({ series: [{ id: 'd', innerRadius: 0, style: { borderRadius: null } }] });
// @ts-expect-error corner radius uses CSS pixels
new Chart('#c', { type: 'pie', data: [4, 6], style: { borderRadius: '10%' } });
new Chart('#c', { type: 'line', data: [1, 2], subtitle: 'FY26', step: 'after' });
new Chart('#c', { type: 'line', data: [1, 2], smooth: 0.4 });
new Chart('#c', { type: 'line', data: [1, 2], smooth: true });
new Chart('#c', { type: 'line', data: [{ x: 'Jan', y: 10, regime: 'normal' }], encode: { x: 'x', y: 'y', color: 'regime' } });
defineOptions({ data: [{ x: 'Jan', y: 10, regime: 'alert' }], series: [{ type: 'line', encode: { x: 'x', y: 'y', color: 'regime' }, smooth: true, area: true }] });
new Chart('#c', {
  type: 'bar',
  data: [1],
  subtitle: { text: 'FY26', align: 'left' },
  animation: {
    easing: 'cubicOut',
    stagger: 30,
    enter: { duration: 600, delay: 0 },
    update: { easing: 'cubicInOut' },
    exit: { duration: 200, easing: 'quadIn' },
  },
  axes: { y: { grid: { style: { lineDash: [4, 4] } } } },
});
c.update({ series: [{ id: 'margin', step: 'middle' }] });
c.update({ animation: { enter: null } });
// @ts-expect-error smooth and step are mutually exclusive
new Chart('#c', { type: 'line', data: [1], smooth: true, step: 'after' });
// @ts-expect-error step belongs to line series only
new Chart('#c', { type: 'bar', data: [1], step: 'after' });
// @ts-expect-error unknown easing
new Chart('#c', { type: 'bar', data: [1], animation: { easing: 'bounce' } });
// @ts-expect-error unknown step position
new Chart('#c', { type: 'line', data: [1], step: 'start' });
// @ts-expect-error there is no top-level grid; grid lives on axes
new Chart('#c', { type: 'bar', data: [1], grid: true });
// @ts-expect-error off() was removed; on() returns the unsubscribe function
c.off('click', () => {});
const err = new OrdinateError('invalid-option', 'bad', { path: 'axes.y.min' });
const code: ErrorCode = err.code;
void code;
// @ts-expect-error unknown error code
new OrdinateError('not-a-code', 'bad');

new Chart('#c', { type: 'line', data: [1, 2, 3], decimation: 'off' });
c.update({ series: [{ id: 'margin', decimation: 'auto' }] });
void c.export('svg', { fullResolution: true });
void c.export('png', { fullResolution: true, scale: 2 });
// @ts-expect-error unknown decimation mode
new Chart('#c', { type: 'line', data: [1, 2], decimation: 'lttb' });
// @ts-expect-error decimation belongs to line series only
new Chart('#c', { type: 'bar', data: [1, 2], decimation: 'off' });

declare const reg: Registration;
declare const plug: Plugin;
declare const usable: Usable;
Chart.use(reg);
Chart.use(plug);
Chart.use([reg, plug, usable]);
// @ts-expect-error Chart.use rejects non-Registration/Plugin values
Chart.use('not-a-plugin');
// @ts-expect-error Chart.use rejects plain objects without kind/install
Chart.use({ id: 'incomplete' });

const sales = [{price:12,rating:4,orders:35}];
const bubbles = new Chart('#c',{type:'scatter',id:'sales',data:sales,encode:{x:'price',y:'rating',size:'orders'},style:{radius:22}});
bubbles.update({series:[{id:'sales',encode:{size:null}}]});
defineOptions({data:sales,series:[{type:'scatter',encode:{x:'price',y:'rating',size:'orders'}}]});
// @ts-expect-error unknown size field
new Chart('#c',{type:'scatter',data:sales,encode:{x:'price',y:'rating',size:'typo'}});
// @ts-expect-error size is only available on scatter
new Chart('#c',{type:'bar',data:sales,encode:{x:'price',y:'rating',size:'orders'}});

const dimensions = ['Quality', 'Service', 'Value'];
const zoomable = new Chart('#c', { type: 'line', data: [[1, 5], [2, 6]], zoom: true });
zoomable.update({ zoom: { axes: ['x'], wheel: true, pan: false } });
zoomable.update({ zoom: { slider: true } });
zoomable.update({ zoom: { slider: { height: 32 } } });
zoomable.update({ zoom: { slider: null } });
// @ts-expect-error zoom slider accepts boolean or { height? }
zoomable.update({ zoom: { slider: 'bottom' } });
// @ts-expect-error zoom slider height must be a number
zoomable.update({ zoom: { slider: { height: '28px' } } });
// @ts-expect-error unknown zoom slider option
zoomable.update({ zoom: { slider: { width: 100 } } });
zoomable.setZoom({ x: [1.2, 1.8] });
zoomable.resetZoom();
const unsubZoom = zoomable.on('zoom', (e) => {
  const _r: Readonly<Record<string, readonly [number, number]>> = e.ranges;
  const _reset: boolean = e.reset;
  void _r; void _reset;
});
void unsubZoom;
// @ts-expect-error zoom requires a list of axis references
zoomable.update({ zoom: { axes: 'x' } });
// @ts-expect-error setZoom rejects undeclared axis IDs
zoomable.setZoom({ z: [0, 1] });
// @ts-expect-error setZoom requires a [min, max] tuple
zoomable.setZoom({ x: 1 });
// @ts-expect-error zoom is not a scoped data event
c.on('zoom', { series: 'rev' }, () => {});

const streamNum = new Chart('#c', { type: 'line', data: [1, 2, 3], stream: { maxPoints: 100 } });
streamNum.append(4);
streamNum.append([5, 6, null]);
const streamPts = new Chart('#c', { type: 'line', id: 'p', data: [[0, 1], [1, 2]], stream: { maxPoints: 50 } });
streamPts.append([2, 3]);
streamPts.append([[3, 4], [4, null]]);
streamPts.append('p', [5, 6]);
const streamRec = new Chart('#c', {
  data,
  stream: { maxPoints: 100 },
  series: [{ id: 'rev', type: 'bar', encode: { x: 'month', y: 'revenue' } }],
});
streamRec.append('rev', { month: 'Feb', revenue: 200, margin: 0.5 });
streamRec.append('rev', [{ month: 'Mar', revenue: 300, margin: 0.6 }]);
// @ts-expect-error stream requires maxPoints
new Chart('#c', { type: 'line', data: [1], stream: {} });
// @ts-expect-error stream.maxPoints must be a number
new Chart('#c', { type: 'line', data: [1], stream: { maxPoints: '100' } });
// @ts-expect-error unknown series ID for append
streamRec.append('bad', { month: 'Feb', revenue: 200, margin: 0.5 });
// @ts-expect-error invalid record field for append
streamRec.append('rev', { month: 'Feb', typo: 1 });

const heatmap = new Chart('#c', { type: 'heatmap', labels: dimensions, data: [-1, null, 0] });
heatmap.update({ palette: ['#eff6ff', '#1d4ed8'] });
defineOptions({ labels: dimensions, series: [{ type: 'heatmap', name: 'Mon', data: [0, 1, 2] }] });
// @ts-expect-error heatmap shorthand needs column labels
new Chart('#c', { type: 'heatmap', data: [1] });
// @ts-expect-error cells are scalar values
new Chart('#c', { type: 'heatmap', labels: ['A'], data: [[1, 2]] });
// @ts-expect-error heatmap uses a shared palette
new Chart('#c', { type: 'heatmap', labels: ['A'], color: 'blue', data: [1] });

const radar = new Chart('#c', { type: 'radar', labels: dimensions, data: [80, 60, 95], area: true });
radar.update({ radar: { max: 100, grid: false } });
defineOptions({ labels: dimensions, series: [{ type: 'radar', data: [1, 2, 3] }, { type: 'radar', data: [2, 3, 4] }] });
// @ts-expect-error radar requires numeric scores
new Chart('#c', { type: 'radar', labels: dimensions, data: [1, null, 3] });
// @ts-expect-error radar has no Cartesian axis binding
new Chart('#c', { type: 'radar', labels: dimensions, data: [1, 2, 3], axis: { x: 'x' } });
// @ts-expect-error radar takes positional scores
new Chart('#c', { type: 'radar', labels: dimensions, data: [1, 2, 3], encode: { x: 'a', y: 'b' } });
// @ts-expect-error shorthand radar needs shared labels for the spokes
new Chart('#c', { type: 'radar', data: [1, 2, 3] });

new Chart('#c', { type: 'line', data: [1, 10, 100], axes: { y: { type: 'log', min: 1, max: 1000 } } });
new Chart('#c', { type: 'scatter', data: [[1, 10], [100, 1000]], axes: { x: { type: 'log' }, y: { type: 'log' } } });
// @ts-expect-error unknown axis type
new Chart('#c', { type: 'line', data: [1, 10], axes: { y: { type: 'sqrt' } } });

const samples = [{ latency: 12 }, { latency: 28 }, { latency: 41 }];
const hist = new Chart('#c', {
  type: 'histogram', id: 'h', data: [12, 18, 22, 31, 45], bins: 8,
  style: { borderRadius: 2 }, states: { hover: { borderRadius: 4 } },
});
hist.update({ series: [{ id: 'h', bins: [0, 15, 30, 50] }] });
hist.update({ series: [{ id: 'h', bins: null }] });
hist.on('click', { series: 'h' }, (e) => console.log(e.datum));
new Chart('#c', { type: 'histogram', data: samples, encode: { value: 'latency' } });
defineOptions({
  data: samples, axes: { x2: { position: 'top' } },
  series: [{ type: 'histogram', encode: { value: 'latency' }, bins: [0, 20, 50], axis: { x: 'x2' } }],
});
// @ts-expect-error histogram bins supply x boundaries, so shorthand labels cannot be applied
new Chart('#c', { type: 'histogram', labels: ['A'], data: [1, 2, 3] });
// @ts-expect-error histogram aggregates observations into bins without per-row dataKey
new Chart('#c', { type: 'histogram', data: samples, dataKey: 'latency', encode: { value: 'latency' } });
// @ts-expect-error histogram cannot be stacked
new Chart('#c', { series: [{ type: 'histogram', data: [1, 2, 3], stack: 'a' }] });
// @ts-expect-error histogram does not support horizontal orientation
new Chart('#c', { type: 'histogram', data: [1, 2, 3], orientation: 'horizontal' });
// @ts-expect-error histogram does not support curve smoothing
new Chart('#c', { type: 'histogram', data: [1, 2, 3], smooth: true });
// @ts-expect-error histogram does not support area fill
new Chart('#c', { type: 'histogram', data: [1, 2, 3], area: true });
// @ts-expect-error histogram does not support innerRadius
new Chart('#c', { type: 'histogram', data: [1, 2, 3], innerRadius: '50%' });
// @ts-expect-error histogram positional observations must be finite numbers without null gaps
new Chart('#c', { type: 'histogram', data: [1, null, 2] });
// @ts-expect-error unknown encode.value field
new Chart('#c', { type: 'histogram', data: samples, encode: { value: 'missing' } });
// @ts-expect-error histogram encodes a value field rather than x/y coordinates
new Chart('#c', { type: 'histogram', data: [{ x: 1, y: 2 }], encode: { x: 'x', y: 'y' } });

// ---- rangeBar & rangeArea ----
const ranges = [{ month: 'Jan', lo: 10, hi: 28, region: 'N' }];
const rb = new Chart('#c', {
  type: 'rangeBar', id: 'rb',
  data: [['Jan', 10, 28], ['Feb', null, null], ['Mar', 14, 32]],
  orientation: 'horizontal', style: { borderRadius: 4 }, states: { hover: { borderRadius: 8 } },
});
rb.update({ series: [{ id: 'rb', orientation: 'vertical', style: { borderRadius: null } }] });
rb.on('click', { series: 'rb' }, (e) => console.log(e.datum));
new Chart('#c', { type: 'rangeBar', data: ranges, dataKey: 'month', encode: { x: 'month', low: 'lo', high: 'hi', color: 'region' } });
const ra = new Chart('#c', {
  type: 'rangeArea', id: 'ra',
  data: [['Jan', 10, 28], ['Feb', null, null], ['Mar', 14, 32]],
  smooth: true, style: { opacity: 0.25 },
});
ra.update({ series: [{ id: 'ra', step: 'after', smooth: null }] });
new Chart('#c', { type: 'rangeArea', data: ranges, dataKey: 'month', encode: { x: 'month', low: 'lo', high: 'hi' }, smooth: 0.4 });
defineOptions({
  data: ranges,
  series: [
    { type: 'rangeBar', encode: { x: 'month', low: 'lo', high: 'hi' } },
    { type: 'rangeArea', encode: { x: 'month', low: 'lo', high: 'hi' }, step: 'middle' },
  ],
});
// @ts-expect-error rangeBar supplies x in tuples so labels cannot be applied
new Chart('#c', { type: 'rangeBar', labels: ['A'], data: [['A', 1, 2]] });
// @ts-expect-error rangeArea supplies x in tuples so labels cannot be applied
new Chart('#c', { type: 'rangeArea', labels: ['A'], data: [['A', 1, 2]] });
// @ts-expect-error rangeBar cannot be stacked
new Chart('#c', { series: [{ type: 'rangeBar', data: [['A', 1, 2]], stack: 'a' }] });
// @ts-expect-error rangeBar does not support stackMode
new Chart('#c', { type: 'rangeBar', data: [['A', 1, 2]], stackMode: 'normal' });
// @ts-expect-error rangeBar does not support smooth
new Chart('#c', { type: 'rangeBar', data: [['A', 1, 2]], smooth: true });
// @ts-expect-error rangeBar does not support step
new Chart('#c', { type: 'rangeBar', data: [['A', 1, 2]], step: 'after' });
// @ts-expect-error rangeBar does not support area
new Chart('#c', { type: 'rangeBar', data: [['A', 1, 2]], area: true });
// @ts-expect-error rangeBar does not support decimation
new Chart('#c', { type: 'rangeBar', data: [['A', 1, 2]], decimation: 'off' });
// @ts-expect-error rangeBar does not support bins
new Chart('#c', { type: 'rangeBar', data: [['A', 1, 2]], bins: 4 });
// @ts-expect-error rangeArea cannot be stacked
new Chart('#c', { series: [{ type: 'rangeArea', data: [['A', 1, 2]], stack: 'a' }] });
// @ts-expect-error rangeArea does not support area
new Chart('#c', { type: 'rangeArea', data: [['A', 1, 2]], area: true });
// @ts-expect-error rangeArea does not support orientation
new Chart('#c', { type: 'rangeArea', data: [['A', 1, 2]], orientation: 'horizontal' });
// @ts-expect-error rangeArea does not support decimation
new Chart('#c', { type: 'rangeArea', data: [['A', 1, 2]], decimation: 'auto' });
// @ts-expect-error rangeArea does not support innerRadius
new Chart('#c', { type: 'rangeArea', data: [['A', 1, 2]], innerRadius: '50%' });
// @ts-expect-error rangeArea does not support bins
new Chart('#c', { type: 'rangeArea', data: [['A', 1, 2]], bins: 5 });
// @ts-expect-error rangeArea smooth and step are mutually exclusive
new Chart('#c', { type: 'rangeArea', data: [['A', 1, 2]], smooth: true, step: 'after' });
// @ts-expect-error rangeArea does not support encode.color
new Chart('#c', { type: 'rangeArea', data: ranges, encode: { x: 'month', low: 'lo', high: 'hi', color: 'region' } });
// @ts-expect-error partial null range tuple is disallowed
new Chart('#c', { type: 'rangeBar', data: [['A', 1, null]] });
// @ts-expect-error range tuple requires 3 elements
new Chart('#c', { type: 'rangeArea', data: [['A', 1]] });
// @ts-expect-error unknown encode.high field
new Chart('#c', { type: 'rangeBar', data: ranges, encode: { x: 'month', low: 'lo', high: 'missing' } });

// ---- candlestick & waterfall ----
const candles = [{ day: 'Mon', o: 100, h: 112, l: 96, c: 108 }];
const cs = new Chart('#c', {
  type: 'candlestick', id: 'cs',
  data: [['Mon', 100, 112, 96, 108], ['Tue', 108, 115, 104, 105]],
  style: { risingColor: '#16a34a', fallingColor: '#dc2626', wickWidth: 2, borderRadius: 2 },
  zoom: true,
});
cs.update({ series: [{ id: 'cs', style: { wickWidth: null } }] });
new Chart('#c', {
  type: 'candlestick', data: candles, dataKey: 'day',
  encode: { x: 'day', open: 'o', high: 'h', low: 'l', close: 'c' },
  axis: { x: 'x', y: 'y' },
});
defineOptions({
  data: candles,
  series: [{ type: 'candlestick', encode: { x: 'day', open: 'o', high: 'h', low: 'l', close: 'c' } }],
});
// @ts-expect-error candlestick supplies x in tuples so labels cannot be applied
new Chart('#c', { type: 'candlestick', labels: ['Mon'], data: [['Mon', 10, 12, 9, 11]] });
// @ts-expect-error candlestick tuple requires 5 elements
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9]] });
// @ts-expect-error candlestick does not support orientation
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], orientation: 'horizontal' });
// @ts-expect-error candlestick cannot be stacked
new Chart('#c', { series: [{ type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], stack: 'a' }] });
// @ts-expect-error candlestick does not support stackMode
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], stackMode: 'normal' });
// @ts-expect-error candlestick does not support smooth
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], smooth: true });
// @ts-expect-error candlestick does not support step
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], step: 'after' });
// @ts-expect-error candlestick does not support area
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], area: true });
// @ts-expect-error candlestick does not support decimation
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], decimation: 'off' });
// @ts-expect-error candlestick does not support innerRadius
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], innerRadius: '50%' });
// @ts-expect-error candlestick does not support outerRadius
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], outerRadius: '80%' });
// @ts-expect-error candlestick does not support bins
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 12, 9, 11]], bins: 4 });
// @ts-expect-error unknown candlestick encode field
new Chart('#c', { type: 'candlestick', data: candles, encode: { x: 'day', open: 'o', high: 'h', low: 'l', close: 'missing' } });

const wfRows = [{ step: 'Start', delta: 100, isTotal: false }, { step: 'Net', delta: 0, isTotal: true }];
new Chart('#c', { type: 'waterfall', labels: ['Start', 'Tax', 'Gap'], data: [100, -20, null] });
const wf = new Chart('#c', {
  type: 'waterfall', id: 'wf',
  data: [{ name: 'Start', value: 100 }, { name: 'Tax', value: -20 }, { name: 'Gap', value: null }, { name: 'Net', total: true }],
  orientation: 'horizontal',
  style: { positiveColor: '#16a34a', negativeColor: '#dc2626', totalColor: '#2563eb', borderRadius: 4, connector: { stroke: '#94a3b8', lineDash: [2, 2] } },
});
wf.update({ series: [{ id: 'wf', orientation: 'vertical', style: { connector: false } }] });
new Chart('#c', { type: 'waterfall', data: wfRows, dataKey: 'step', encode: { x: 'step', y: 'delta', total: 'isTotal' } });
defineOptions({ data: wfRows, series: [{ type: 'waterfall', encode: { x: 'step', y: 'delta' } }] });
// @ts-expect-error waterfall cannot be stacked
new Chart('#c', { series: [{ type: 'waterfall', data: [10, -5], stack: 'a' }] });
// @ts-expect-error waterfall does not support stackMode
new Chart('#c', { type: 'waterfall', data: [10, -5], stackMode: 'percent' });
// @ts-expect-error waterfall does not support smooth
new Chart('#c', { type: 'waterfall', data: [10, -5], smooth: true });
// @ts-expect-error waterfall does not support step
new Chart('#c', { type: 'waterfall', data: [10, -5], step: 'before' });
// @ts-expect-error waterfall does not support area
new Chart('#c', { type: 'waterfall', data: [10, -5], area: true });
// @ts-expect-error waterfall does not support decimation
new Chart('#c', { type: 'waterfall', data: [10, -5], decimation: 'auto' });
// @ts-expect-error waterfall does not support innerRadius
new Chart('#c', { type: 'waterfall', data: [10, -5], innerRadius: 10 });
// @ts-expect-error waterfall does not support outerRadius
new Chart('#c', { type: 'waterfall', data: [10, -5], outerRadius: '90%' });
// @ts-expect-error waterfall does not support bins
new Chart('#c', { type: 'waterfall', data: [10, -5], bins: 5 });
// @ts-expect-error unknown waterfall encode field
new Chart('#c', { type: 'waterfall', data: wfRows, encode: { x: 'step', y: 'missing' } });

// ---- boxplot & gauge ----
const bpRows = [{ group: 'A', lo: 10, q1: 15, med: 20, q3: 28, hi: 35 }];
const bp = new Chart('#c', {
  type: 'boxplot', id: 'bp', labels: ['A', 'B'],
  data: [[10, 14, 18, 22, 30, 48], [12, 16, 20, 24, 28]],
  orientation: 'horizontal',
  style: { boxWidth: 24, medianColor: '#ffffff', whiskerWidth: 1.5, outlierRadius: 3 },
});
bp.update({ series: [{ id: 'bp', orientation: 'vertical', style: { boxWidth: null } }] });
new Chart('#c', {
  type: 'boxplot', labels: ['A', 'B'],
  data: [{ min: 10, q1: 15, median: 20, q3: 25, max: 32, outliers: [4, 42] }, { min: 12, q1: 18, median: 22, q3: 29, max: 35 }],
});
new Chart('#c', {
  type: 'boxplot', data: bpRows, dataKey: 'group',
  encode: { x: 'group', min: 'lo', q1: 'q1', median: 'med', q3: 'q3', max: 'hi' },
  axis: { x: 'x', y: 'y' },
});
defineOptions({
  data: bpRows,
  series: [{ type: 'boxplot', encode: { x: 'group', min: 'lo', q1: 'q1', median: 'med', q3: 'q3', max: 'hi' } }],
});
// @ts-expect-error boxplot cannot be stacked
new Chart('#c', { series: [{ type: 'boxplot', data: [[1, 2, 3]], stack: 'a' }] });
// @ts-expect-error boxplot does not support stackMode
new Chart('#c', { type: 'boxplot', data: [[1, 2, 3]], stackMode: 'normal' });
// @ts-expect-error boxplot does not support smooth
new Chart('#c', { type: 'boxplot', data: [[1, 2, 3]], smooth: true });
// @ts-expect-error boxplot does not support step
new Chart('#c', { type: 'boxplot', data: [[1, 2, 3]], step: 'after' });
// @ts-expect-error boxplot does not support area
new Chart('#c', { type: 'boxplot', data: [[1, 2, 3]], area: true });
// @ts-expect-error boxplot does not support decimation
new Chart('#c', { type: 'boxplot', data: [[1, 2, 3]], decimation: 'off' });
// @ts-expect-error boxplot does not support innerRadius
new Chart('#c', { type: 'boxplot', data: [[1, 2, 3]], innerRadius: '50%' });
// @ts-expect-error boxplot does not support outerRadius
new Chart('#c', { type: 'boxplot', data: [[1, 2, 3]], outerRadius: '80%' });
// @ts-expect-error boxplot does not support bins
new Chart('#c', { type: 'boxplot', data: [[1, 2, 3]], bins: 4 });
// @ts-expect-error unknown boxplot encode field
new Chart('#c', { type: 'boxplot', data: bpRows, encode: { x: 'group', min: 'lo', q1: 'q1', median: 'med', q3: 'q3', max: 'missing' } });

const g = new Chart('#c', { type: 'gauge', id: 'g', data: [72] });
g.update({ series: [{ id: 'g', data: [{ name: 'CPU', value: 84 }], min: 0, max: 100, startAngle: -135, endAngle: 135, style: { borderRadius: 6, pointer: true, valueText: false } }] });
new Chart('#c', {
  type: 'gauge',
  data: [{ name: 'CPU', value: 72 }],
  min: 0, max: 100, startAngle: -120, endAngle: 120,
  innerRadius: '72%', outerRadius: '92%',
  style: { trackColor: '#e2e8f0', borderRadius: 4, pointer: true, valueText: true },
});
// @ts-expect-error gauge does not support axis
new Chart('#c', { type: 'gauge', data: [72], axis: { x: 'x' } });
// @ts-expect-error gauge cannot be stacked
new Chart('#c', { series: [{ type: 'gauge', data: [72], stack: 'a' }] });
// @ts-expect-error gauge does not support stackMode
new Chart('#c', { type: 'gauge', data: [72], stackMode: 'percent' });
// @ts-expect-error gauge does not support smooth
new Chart('#c', { type: 'gauge', data: [72], smooth: true });
// @ts-expect-error gauge does not support step
new Chart('#c', { type: 'gauge', data: [72], step: 'after' });
// @ts-expect-error gauge does not support area
new Chart('#c', { type: 'gauge', data: [72], area: true });
// @ts-expect-error gauge does not support orientation
new Chart('#c', { type: 'gauge', data: [72], orientation: 'horizontal' });
// @ts-expect-error gauge does not support decimation
new Chart('#c', { type: 'gauge', data: [72], decimation: 'off' });
// @ts-expect-error gauge does not support bins
new Chart('#c', { type: 'gauge', data: [72], bins: 5 });
// @ts-expect-error gauge does not support encode
new Chart('#c', { type: 'gauge', data: [{ name: 'CPU', value: 72 }], encode: { x: 'name', y: 'value' } });
// @ts-expect-error gauge does not support dataKey
new Chart('#c', { type: 'gauge', data: [{ name: 'CPU', value: 72 }], dataKey: 'name' });

const serverOpts: ServerRenderOptions = {
  width: 640,
  height: 360,
  background: '#ffffff',
  fullResolution: true,
  minimal: false,
  measurer: { measure: (text, font) => ({ width: text.length * font.size * 0.6, height: font.size }) },
};
void serverOpts;
// @ts-expect-error server width must be a number
const badServerOpts: ServerRenderOptions = { width: '640' };
void badServerOpts;
declare const ssrScene: ServerScene;
const ssrSvg: string = ssrScene.toSvg({ background: token('background') });
void ssrSvg;
// @ts-expect-error ServerScene dimensions are readonly
ssrScene.width = 100;

const csvExport: Promise<string> = c.export('csv');
const jsonExport: Promise<string> = c.export('json');
void [csvExport, jsonExport];
// @ts-expect-error data exports use the visible window and have no image options
void c.export('csv', {fullResolution:true});

new Chart('#c', {type:'bar',data:[2],dataLabels:true});
const dlChart = new Chart('#c', {
  type:'bar',
  data:[2, 4],
  dataLabels:{
    position:'outside',
    show:'both',
    format:{maximumFractionDigits:1},
    style:{color:token('text'),background:'transparent',fontSize:12,fontFamily:'sans-serif',fontWeight:600},
  },
});
dlChart.update({dataLabels:{position:'top',style:{background:null}}});
dlChart.update({dataLabels:null});
new Chart('#c', {type:'pie',data:[1, 3],dataLabels:{position:'outside',show:'percent',format:(v)=>`${v}`}});
new Chart('#c', {type:'line',data:[1, 2],dataLabels:{position:'inside',show:'value'}});
new Chart('#c', {type:'scatter',data:[[1, 2]],dataLabels:{position:'top'}});
// @ts-expect-error invalid dataLabels position
new Chart('#c', {type:'bar',data:[2],dataLabels:{position:'left'}});
// @ts-expect-error invalid dataLabels show mode
new Chart('#c', {type:'bar',data:[2],dataLabels:{show:'label'}});
// @ts-expect-error unknown dataLabels property
new Chart('#c', {type:'bar',data:[2],dataLabels:{offset:4}});
// @ts-expect-error unknown dataLabels style property
new Chart('#c', {type:'bar',data:[2],dataLabels:{style:{fill:'red'}}});
// @ts-expect-error pie and point labels are not available on gauge
new Chart('#c', {type:'gauge',data:[2],dataLabels:true});
// @ts-expect-error custom data labels are not available on gauge
new Chart('#c', {type:'gauge',data:[2],dataLabels:{position:'top'}});

const tree = {name:'Root',children:[{name:'A',value:1}]};
const treeChart = new Chart('#c',{series:[{id:'sales',type:'treemap',data:tree,drilldown:true}]});
treeChart.update({series:[{id:'sales',data:{name:'sales',value:5},drilldown:false}]});
treeChart.drillTo(['A'], 'sales');
treeChart.drillTo([]);
treeChart.drillUp('sales');
treeChart.drillUp();
const unsubDrill = treeChart.on('drilldown', (e) => {
  const _sid: string = e.seriesId;
  const _p: readonly string[] = e.path;
  const _n: string = e.node.name;
  void [_sid, _p, _n];
});
void unsubDrill;
const shortTree = new Chart('#c',{type:'treemap',data:tree,drilldown:true});
shortTree.update({drilldown:null});
new Chart('#c',{type:'sunburst',data:tree,drilldown:true});
// @ts-expect-error replace the entire tree when updating series data
treeChart.update({series:[{id:'sales',data:{name:'incomplete'}}]});
new Chart('#c',{type:'sunburst',data:tree});
new Chart('#c',{type:'sankey',data:{nodes:[{id:'a'},{id:'b'}],links:[{source:'a',target:'b',value:2}]}});
const dragSankey = new Chart('#c',{type:'sankey',data:{nodes:[{id:'a'},{id:'b'}],links:[{source:'a',target:'b',value:2}]},draggable:true});
dragSankey.update({draggable:false});
dragSankey.update({draggable:null});
// @ts-expect-error draggable is not available on treemap
new Chart('#c',{type:'treemap',data:tree,draggable:true});
// @ts-expect-error draggable is not available on sunburst
new Chart('#c',{type:'sunburst',data:tree,draggable:true});
// @ts-expect-error draggable is not available on bar
new Chart('#c',{type:'bar',data:[1,2],draggable:true});
// @ts-expect-error draggable is not available on pie
new Chart('#c',{type:'pie',data:[1,2],draggable:true});
// @ts-expect-error drilldown is not available on sankey
new Chart('#c',{type:'sankey',data:{nodes:[{id:'a'},{id:'b'}],links:[{source:'a',target:'b',value:2}]},drilldown:true});
// @ts-expect-error drilldown is not available on bar
new Chart('#c',{type:'bar',data:[1,2],drilldown:true});
// @ts-expect-error drilldown is not available on pie
new Chart('#c',{type:'pie',data:[1,2],drilldown:true});
// @ts-expect-error drilldown is not a scoped data event
treeChart.on('drilldown',{series:'sales'},()=>{});
// @ts-expect-error a branch cannot also be a leaf
new Chart('#c',{type:'treemap',data:{...tree,value:2}});
// @ts-expect-error sunburst needs nested data
new Chart('#c',{type:'sunburst',data:[1]});
// @ts-expect-error link weights are required
new Chart('#c',{type:'sankey',data:{nodes:[],links:[{source:'a',target:'b'}]}});

new Chart('#c',{type:'line',data:[4],brush:'xy',axisPointer:'cross'}).on('brush',e=>void e.items);
// @ts-expect-error brush selects along physical axes
new Chart('#c',{type:'line',data:[4],brush:'radial'});
// @ts-expect-error pointer mode must be x, y or cross
new Chart('#c',{type:'line',data:[4],axisPointer:true});
// @ts-expect-error pie has no Cartesian axes
new Chart('#c',{type:'pie',data:[4],brush:'x'});
// @ts-expect-error a hierarchy uses its own coordinate system
new Chart('#c',{type:'sunburst',data:tree,axisPointer:'cross'});

const funnelRows = [{stage:'Visit', count:100, group:'top'}];
const funnelChart = new Chart('#c',{type:'funnel',id:'f',labels:['Visit','Trial'],data:[100,40]});
funnelChart.update({series:[{id:'f',data:[120,50]}]});
new Chart('#c',{type:'funnel',data:[{name:'Visit',value:100},{name:'Paid',value:20}]});
new Chart('#c',{type:'funnel',data:funnelRows,encode:{name:'stage',value:'count',color:'group'}});
const polarBarChart = new Chart('#c',{type:'polarBar',id:'pb',labels:['N','E','S','W'],data:[10,20,15,25],innerRadius:'20%',outerRadius:'88%',style:{borderRadius:4}});
polarBarChart.update({series:[{id:'pb',innerRadius:'30%'}]});
new Chart('#c',{type:'polarBar',data:[{name:'N',value:10},{name:'E',value:20}]});
new Chart('#c',{type:'polarBar',data:funnelRows,encode:{name:'stage',value:'count',color:'group'}});
// @ts-expect-error funnel does not support axes
new Chart('#c',{type:'funnel',data:[100,40],axis:{x:'x'}});
// @ts-expect-error funnel does not support stacking
new Chart('#c',{series:[{type:'funnel',data:[100,40],stack:'a'}]});
// @ts-expect-error funnel does not support smooth
new Chart('#c',{type:'funnel',data:[100,40],smooth:true});
// @ts-expect-error funnel does not support brush
new Chart('#c',{type:'funnel',data:[100,40],brush:'x'});
// @ts-expect-error funnel does not support axisPointer
new Chart('#c',{type:'funnel',data:[100,40],axisPointer:'cross'});
// @ts-expect-error funnel does not support innerRadius
new Chart('#c',{type:'funnel',data:[100,40],innerRadius:'20%'});
// @ts-expect-error unknown funnel encode field
new Chart('#c',{type:'funnel',data:funnelRows,encode:{name:'stage',value:'missing'}});
// @ts-expect-error polarBar does not support axes
new Chart('#c',{type:'polarBar',data:[10,20],axis:{y:'y'}});
// @ts-expect-error polarBar does not support brush
new Chart('#c',{type:'polarBar',data:[10,20],brush:'xy'});
// @ts-expect-error unknown polarBar encode field
new Chart('#c',{type:'polarBar',data:funnelRows,encode:{name:'stage',value:'missing'}});

const linkA = new Chart('#a',{type:'line',data:[1,2,3],zoom:true,brush:'x',axisPointer:'cross'});
const linkB = new Chart('#b',{data:[{x:1,y:2}],axes:{y2:{position:'right'}},series:[{id:'s',type:'bar',encode:{x:'x',y:'y'},axis:{y:'y2'}}],zoom:true,brush:'x',axisPointer:'x'});
const unlink: () => void = linkCharts([linkA, linkB], {axisPointer:true,zoom:true,brush:false});
const unlinkDefault: () => void = linkCharts([linkA, linkB]);
void [unlink, unlinkDefault];
// @ts-expect-error non-chart objects cannot be linked
linkCharts([{}]);
// @ts-expect-error unknown linkCharts option
linkCharts([linkA, linkB], {tooltip:true});

const geoCollection = {
  type: 'FeatureCollection' as const,
  features: [
    {
      type: 'Feature' as const,
      id: 'A',
      properties: { name: 'Alpha' },
      geometry: { type: 'Polygon' as const, coordinates: [[[0,0],[10,0],[10,10],[0,10],[0,0]]] as const },
    },
  ],
} as const;
const mapChart = new Chart('#c', {
  type: 'map',
  id: 'm',
  projection: 'mercator',
  palette: ['#dbeafe', '#1e40af'],
  data: { geo: geoCollection, values: [{ id: 'A', value: 42 }] },
  states: { hover: { stroke: '#0f172a', strokeWidth: 2 } },
});
mapChart.update({ series: [{ id: 'm', projection: 'equirectangular' }] });
defineOptions({ series: [{ type: 'map', data: { geo: geoCollection } }] });
// @ts-expect-error map does not support axes
new Chart('#c', { type: 'map', data: { geo: geoCollection }, axis: { x: 'x' } });
// @ts-expect-error map does not support stack
new Chart('#c', { series: [{ type: 'map', data: { geo: geoCollection }, stack: 'a' }] });
// @ts-expect-error map does not support brush
new Chart('#c', { type: 'map', data: { geo: geoCollection }, brush: 'xy' });
// @ts-expect-error map does not support axisPointer
new Chart('#c', { type: 'map', data: { geo: geoCollection }, axisPointer: 'cross' });
// @ts-expect-error map does not support drilldown
new Chart('#c', { type: 'map', data: { geo: geoCollection }, drilldown: true });
// @ts-expect-error map does not support draggable
new Chart('#c', { type: 'map', data: { geo: geoCollection }, draggable: true });
// @ts-expect-error invalid map projection
new Chart('#c', { type: 'map', data: { geo: geoCollection }, projection: 'albers' });

// ---- bullet, calendar, gantt, errorBar, tree ----
const bulletChart = new Chart('#c', {
  type: 'bullet',
  id: 'kpi',
  orientation: 'horizontal',
  data: [{ name: 'Revenue', value: 270, target: 250, ranges: [150, 225, 300] }],
  style: { barWidth: 16, targetColor: '#0f172a', rangeColors: ['#e2e8f0', '#cbd5e1', '#94a3b8'], borderRadius: 2 },
});
bulletChart.update({ series: [{ id: 'kpi', orientation: 'vertical' }] });
// @ts-expect-error bullet does not support axes
new Chart('#c', { type: 'bullet', data: [{ name: 'A', value: 5, ranges: [10] }], axis: { x: 'x' } });
// @ts-expect-error bullet does not support stack
new Chart('#c', { series: [{ type: 'bullet', data: [{ name: 'A', value: 5, ranges: [10] }], stack: 's' }] });
// @ts-expect-error bullet does not support brush
new Chart('#c', { type: 'bullet', data: [{ name: 'A', value: 5, ranges: [10] }], brush: 'x' });

const calChart = new Chart('#c', {
  type: 'calendar',
  id: 'cal',
  year: 2026,
  data: [['2026-01-01', 4], { date: '2026-01-02', value: null }],
  style: { cellGap: 2, borderRadius: 2 },
});
calChart.update({ series: [{ id: 'cal', year: 2025 }] });
// @ts-expect-error calendar does not support axes
new Chart('#c', { type: 'calendar', data: [['2026-01-01', 1]], axis: { x: 'x' } });
// @ts-expect-error calendar does not support axisPointer
new Chart('#c', { type: 'calendar', data: [['2026-01-01', 1]], axisPointer: 'x' });

const ganttChart = new Chart('#c', {
  type: 'gantt',
  id: 'plan',
  data: [
    { id: 't1', name: 'Design', start: '2026-01-01', end: '2026-01-10', progress: 0.8, group: 'Prep' },
    { id: 't2', name: 'Build', start: '2026-01-10', end: '2026-01-25', dependsOn: ['t1'] },
  ],
  style: { borderRadius: 4, barHeight: 20, progressColor: '#1d4ed8', dependencyColor: '#64748b' },
});
ganttChart.update({ series: [{ id: 'plan', style: { barHeight: 18 } }] });
// @ts-expect-error gantt does not support brush
new Chart('#c', { type: 'gantt', data: [{ id: 'a', name: 'A', start: '2026-01-01', end: '2026-01-02' }], brush: 'x' });
// @ts-expect-error gantt does not support orientation
new Chart('#c', { type: 'gantt', data: [{ id: 'a', name: 'A', start: '2026-01-01', end: '2026-01-02' }], orientation: 'vertical' });

const ebRows = [{ grp: 'A', mean: 40, lo: 34, hi: 46 }];
const ebChart = new Chart('#c', {
  type: 'errorBar',
  id: 'eb',
  labels: ['A', 'B'],
  data: [[ 'A', 40, 34, 46 ], { x: 'B', value: 55, low: 48, high: 62 }],
  style: { capWidth: 10, whiskerWidth: 1.5 },
  brush: 'x',
  axisPointer: 'x',
});
ebChart.update({ series: [{ id: 'eb', orientation: 'horizontal' }] });
defineOptions({
  data: ebRows,
  series: [
    { type: 'bar', encode: { x: 'grp', y: 'mean' } },
    { type: 'errorBar', encode: { x: 'grp', y: 'mean', low: 'lo', high: 'hi' } },
  ],
});
// @ts-expect-error errorBar does not support stack
new Chart('#c', { series: [{ type: 'errorBar', data: [['A', 1, 0, 2]], stack: 's' }] });
// @ts-expect-error unknown errorBar encode field
new Chart('#c', { type: 'errorBar', data: ebRows, encode: { x: 'grp', y: 'mean', low: 'missing', high: 'hi' } });

const treeData = { name: 'Root', children: [{ name: 'A', value: 1 }, { name: 'B', value: 2 }] };
const treeDiagChart = new Chart('#c', { type: 'tree', id: 'org', layout: 'vertical', data: treeData });
treeDiagChart.update({ series: [{ id: 'org', layout: 'horizontal' }] });
// @ts-expect-error tree does not support drilldown
new Chart('#c', { type: 'tree', data: treeData, drilldown: true });
// @ts-expect-error tree does not support brush
new Chart('#c', { type: 'tree', data: treeData, brush: 'x' });
// @ts-expect-error invalid tree layout
new Chart('#c', { type: 'tree', data: treeData, layout: 'radial' });

const violinChart = new Chart('#c', {
  type: 'violin',
  id: 'vn',
  labels: ['A', 'B'],
  data: [[1, 2, 3, 4], [2, 5, 6, 7]],
  bandwidth: 0.8,
  style: { boxWidth: 6, medianColor: '#fff', showBox: true },
  brush: 'x',
  axisPointer: 'x',
});
violinChart.update({ series: [{ id: 'vn', orientation: 'horizontal' }] });
// @ts-expect-error violin does not support stack
new Chart('#c', { series: [{ type: 'violin', data: [[1, 2, 3]], stack: 's' }] });

const densRows = [{ latency: 12 }, { latency: 18 }, { latency: 25 }];
const densChart = new Chart('#c', {
  type: 'density',
  id: 'dn',
  data: [10, 12, 15, 20, 22],
  bandwidth: 2,
  area: true,
  brush: 'x',
  axisPointer: 'x',
});
densChart.update({ series: [{ id: 'dn', area: false }] });
defineOptions({ data: densRows, series: [{ type: 'density', encode: { value: 'latency' } }] });
// @ts-expect-error density does not support stack
new Chart('#c', { series: [{ type: 'density', data: [1, 2, 3], stack: 's' }] });
// @ts-expect-error unknown density encode field
new Chart('#c', { type: 'density', data: densRows, encode: { value: 'missing' } });

const dbRows = [{ team: 'A', y24: 40, y25: 62 }];
const dbChart = new Chart('#c', {
  type: 'dumbbell',
  id: 'db',
  labels: ['A', 'B'],
  data: [['A', 40, 62], { name: 'B', start: 50, end: 71 }],
  style: { startColor: '#94a3b8', endColor: '#2563eb', lineColor: '#cbd5e1', lineWidth: 2, dotRadius: 5 },
  brush: 'x',
  axisPointer: 'x',
});
dbChart.update({ series: [{ id: 'db', orientation: 'vertical' }] });
defineOptions({ data: dbRows, series: [{ type: 'dumbbell', encode: { x: 'team', start: 'y24', end: 'y25' } }] });
// @ts-expect-error dumbbell does not support stack
new Chart('#c', { series: [{ type: 'dumbbell', data: [['A', 1, 2]], stack: 's' }] });
// @ts-expect-error unknown dumbbell encode field
new Chart('#c', { type: 'dumbbell', data: dbRows, encode: { x: 'team', start: 'y24', end: 'missing' } });

const parChart = new Chart('#c', {
  type: 'parallel',
  id: 'pc',
  dimensions: ['mpg', { key: 'hp', name: 'Power', min: 50, max: 300 }],
  data: [{ name: 'A', group: 'Compact', values: { mpg: 35, hp: 140 } }],
  style: { lineWidth: 2, axisColor: '#64748b' },
});
parChart.update({ series: [{ id: 'pc', dimensions: ['mpg', 'hp'] }] });
// @ts-expect-error parallel does not support brush
new Chart('#c', { type: 'parallel', dimensions: ['a', 'b'], data: [{ values: { a: 1, b: 2 } }], brush: 'x' });
// @ts-expect-error parallel does not support axisPointer
new Chart('#c', { type: 'parallel', dimensions: ['a', 'b'], data: [{ values: { a: 1, b: 2 } }], axisPointer: 'x' });
// @ts-expect-error parallel does not support stack
new Chart('#c', { series: [{ type: 'parallel', dimensions: ['a', 'b'], data: [{ values: { a: 1, b: 2 } }], stack: 's' }] });

const hbRows = [{ cx: 1, cy: 2 }, { cx: 3, cy: 4 }];
const hbChart = new Chart('#c', {
  type: 'hexbin',
  id: 'hb',
  radius: 14,
  data: [[1, 2], [2, 3], [3, 4]],
  style: { colorRange: ['#dbeafe', '#1d4ed8'] },
  brush: 'x',
  axisPointer: 'x',
});
hbChart.update({ series: [{ id: 'hb', radius: 18 }] });
defineOptions({ data: hbRows, series: [{ type: 'hexbin', encode: { x: 'cx', y: 'cy' } }] });
// @ts-expect-error hexbin does not support stack
new Chart('#c', { series: [{ type: 'hexbin', data: [[1, 2]], stack: 's' }] });
// @ts-expect-error unknown hexbin encode field
new Chart('#c', { type: 'hexbin', data: hbRows, encode: { x: 'cx', y: 'missing' } });

const netData = {
  nodes: [{ id: 'a', name: 'A', group: 'G1', value: 10 }, { id: 'b', name: 'B', group: 'G2' }],
  links: [{ source: 'a', target: 'b', value: 4 }],
};
const netChart = new Chart('#c', {
  type: 'network',
  id: 'net',
  layout: 'force',
  data: netData,
  style: { nodeRadius: 10, linkColor: '#94a3b8', linkWidth: 1.5 },
});
netChart.update({ series: [{ id: 'net', layout: 'circular' }] });
// @ts-expect-error network does not support brush
new Chart('#c', { type: 'network', data: netData, brush: 'x' });
// @ts-expect-error network does not support axisPointer
new Chart('#c', { type: 'network', data: netData, axisPointer: 'x' });
// @ts-expect-error network does not support stack
new Chart('#c', { series: [{ type: 'network', data: netData, stack: 's' }] });

const chordData = { names: ['A', 'B', 'C'], matrix: [[0, 10, 5], [8, 0, 4], [3, 6, 0]] };
const chordChart = new Chart('#c', {
  type: 'chord',
  id: 'ch',
  data: chordData,
  style: { padAngle: 0.04, ribbonOpacity: 0.45 },
});
chordChart.update({ series: [{ id: 'ch', style: { ribbonOpacity: 0.6 } }] });
// @ts-expect-error chord does not support brush
new Chart('#c', { type: 'chord', data: chordData, brush: 'x' });
// @ts-expect-error chord does not support axisPointer
new Chart('#c', { type: 'chord', data: chordData, axisPointer: 'x' });

new Chart('#c', { type: 'pack', id: 'pk', data: treeData });
// @ts-expect-error pack does not support drilldown
new Chart('#c', { type: 'pack', data: treeData, drilldown: true });
// @ts-expect-error pack does not support brush
new Chart('#c', { type: 'pack', data: treeData, brush: 'x' });

const icicleChart = new Chart('#c', { type: 'icicle', id: 'ic', layout: 'horizontal', data: treeData });
icicleChart.update({ series: [{ id: 'ic', layout: 'vertical' }] });
// @ts-expect-error icicle does not support drilldown
new Chart('#c', { type: 'icicle', data: treeData, drilldown: true });
// @ts-expect-error invalid icicle layout
new Chart('#c', { type: 'icicle', data: treeData, layout: 'radial' });

const tlData = [{ id: 'e1', date: '2026-01-15', title: 'Alpha', description: 'Kickoff', group: 'Early' }];
const tlChart = new Chart('#c', {
  type: 'timeline',
  id: 'tl',
  data: tlData,
  style: { lineColor: '#cbd5e1', dotRadius: 6 },
});
tlChart.update({ series: [{ id: 'tl', style: { dotRadius: 7 } }] });
// @ts-expect-error timeline does not support brush
new Chart('#c', { type: 'timeline', data: tlData, brush: 'x' });
// @ts-expect-error timeline does not support axisPointer
new Chart('#c', { type: 'timeline', data: tlData, axisPointer: 'x' });

const rbChart = new Chart('#c', {
  type: 'radialBar',
  id: 'rb',
  max: 100,
  startAngle: 0,
  endAngle: 270,
  innerRadius: '28%',
  outerRadius: '92%',
  data: [{ name: 'Core', value: 85 }, { name: 'Web', value: 64 }],
  style: { trackColor: '#e2e8f0', borderRadius: 4, gap: 4 },
});
rbChart.update({ series: [{ id: 'rb', max: 120 }] });
// @ts-expect-error radialBar does not support brush
new Chart('#c', { type: 'radialBar', data: [{ name: 'A', value: 10 }], brush: 'x' });
// @ts-expect-error radialBar does not support axis
new Chart('#c', { type: 'radialBar', data: [{ name: 'A', value: 10 }], axis: { x: 'x' } });

const wfChart = new Chart('#c', {
  type: 'waffle',
  id: 'wf',
  rows: 10,
  columns: 10,
  data: [{ name: 'A', value: 45 }, { name: 'B', value: 55 }],
  style: { gap: 3, borderRadius: 3, emptyColor: '#f1f5f9' },
});
wfChart.update({ series: [{ id: 'wf', rows: 8 }] });
// @ts-expect-error waffle does not support axisPointer
new Chart('#c', { type: 'waffle', data: [{ name: 'A', value: 10 }], axisPointer: 'x' });

new Chart('#c', {
  type: 'ohlc',
  id: 'oh',
  data: [['Mon', 10, 14, 9, 13]],
  style: { risingColor: '#16a34a', fallingColor: '#dc2626', lineWidth: 2, tickWidth: 5 },
  axisPointer: 'x',
  brush: 'x',
});
// @ts-expect-error ohlc does not support stack
new Chart('#c', { series: [{ type: 'ohlc', data: [['Mon', 10, 14, 9, 13]], stack: 's' }] });

const sgData = { labels: ['Q1', 'Q2', 'Q3'], series: [{ name: 'A', values: [10, 20, 15] }, { name: 'B', values: [8, 12, 18] }] };
const sgChart = new Chart('#c', {
  type: 'streamgraph',
  id: 'sg',
  offset: 'wiggle',
  data: sgData,
  style: { curve: 'smooth' },
});
sgChart.update({ series: [{ id: 'sg', offset: 'silhouette' }] });
// @ts-expect-error streamgraph does not support brush
new Chart('#c', { type: 'streamgraph', data: sgData, brush: 'x' });
// @ts-expect-error invalid streamgraph offset
new Chart('#c', { type: 'streamgraph', data: sgData, offset: 'zero' });

const mkData = [{ name: 'NA', segments: [{ name: 'Pro', value: 40 }, { name: 'Std', value: 20 }] }, { name: 'EU', segments: [{ name: 'Pro', value: 25 }, { name: 'Std', value: 15 }] }];
new Chart('#c', { type: 'marimekko', id: 'mk', data: mkData, style: { gap: 2, borderRadius: 2 } });
// @ts-expect-error marimekko does not support axisPointer
new Chart('#c', { type: 'marimekko', data: mkData, axisPointer: 'x' });

new Chart('#c', {
  type: 'contour',
  id: 'ct',
  levels: 6,
  bandwidth: 1.2,
  data: [[1, 2], [2, 3], [3, 1]],
  style: { strokeWidth: 1, showPoints: true },
  axisPointer: 'cross',
});
// @ts-expect-error contour does not support stack
new Chart('#c', { series: [{ type: 'contour', data: [[1, 2]], stack: 's' }] });

const vennData = [{ sets: ['A'], value: 30 }, { sets: ['B'], value: 25 }, { sets: ['A', 'B'], value: 10, label: 'Both' }];
new Chart('#c', { type: 'venn', id: 'vn', data: vennData, style: { fillOpacity: 0.34, strokeWidth: 2 } });
// @ts-expect-error venn does not support brush
new Chart('#c', { type: 'venn', data: vennData, brush: 'x' });

// ---- v1.0 stabilization: runtime-aligned states validation ----
new Chart('#c', { type: 'candlestick', id: 'cs-st', data: [['Mon', 10, 15, 8, 13]], states: { hover: { borderRadius: 2, fill: '#fff', stroke: '#000' } } });
new Chart('#c', { type: 'gauge', id: 'g-st', data: [50], states: { hover: { borderRadius: 4, fill: '#0ea5e9' } } });
new Chart('#c', { type: 'waffle', id: 'wf-st', data: [{ name: 'A', value: 10 }], states: { hover: { borderRadius: 3, opacity: 0.9 } } });
new Chart('#c', { type: 'boxplot', id: 'bp-st', labels: ['A'], data: [[1, 2, 3, 4, 5]], states: { hover: { fill: '#dbeafe', stroke: '#1d4ed8' } } });
new Chart('#c', { type: 'contour', id: 'ct-st', data: [[1, 2], [2, 3]], states: { hover: { opacity: 1 } } });
new Chart('#c', { type: 'network', id: 'net-st', data: netData, states: { hover: { stroke: '#0f172a', strokeWidth: 2 } } });
new Chart('#c', { type: 'scatter', id: 'sc-st', data: [[1, 2]], states: { hover: { fill: '#f97316', stroke: '#fff', opacity: 1 } } });
// @ts-expect-error candlestick states only allow BarStyle properties
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 15, 8, 13]], states: { hover: { risingColor: '#16a34a' } } });
// @ts-expect-error gauge states only allow BarStyle properties
new Chart('#c', { type: 'gauge', data: [50], states: { hover: { pointer: true } } });
// @ts-expect-error boxplot states only allow GraphicStyle properties
new Chart('#c', { type: 'boxplot', labels: ['A'], data: [[1, 2, 3, 4, 5]], states: { hover: { boxWidth: 24 } } });
// @ts-expect-error contour states only allow GraphicStyle properties
new Chart('#c', { type: 'contour', data: [[1, 2], [2, 3]], states: { hover: { showPoints: true } } });
// @ts-expect-error waffle states only allow BarStyle properties
new Chart('#c', { type: 'waffle', data: [{ name: 'A', value: 10 }], states: { hover: { gap: 4 } } });
// @ts-expect-error network states only allow GraphicStyle properties
new Chart('#c', { type: 'network', data: netData, states: { hover: { nodeRadius: 12 } } });
// @ts-expect-error scatter states only allow GraphicStyle properties
new Chart('#c', { type: 'scatter', data: [[1, 2]], states: { hover: { radius: 8 } } });
// @ts-expect-error SeriesPatch states reject series-specific keys not accepted at runtime
scatter.update({ series: [{ id: 'sample', states: { hover: { wickWidth: 2 } } }] });

// ---- v1.0 stabilization: Datum, labels, drilldown/draggable/dataLabels parity ----
const chordClick = new Chart('#c', { type: 'chord', data: { names: ['A', 'B'], matrix: [[0, 1], [1, 0]] } });
chordClick.on('click', (e) => { if (typeof e.datum === 'string') void e.datum.toUpperCase(); });
// @ts-expect-error ohlc rejects top-level labels
new Chart('#c', { type: 'ohlc', labels: ['Mon'], data: [['Mon', 10, 14, 9, 13]] });
// @ts-expect-error density rejects top-level labels
new Chart('#c', { type: 'density', labels: ['A'], data: [1, 2, 3] });
// @ts-expect-error hexbin rejects top-level labels
new Chart('#c', { type: 'hexbin', labels: ['A'], data: [[1, 2]] });
// @ts-expect-error contour rejects top-level labels
new Chart('#c', { type: 'contour', labels: ['A'], data: [[1, 2]] });
// @ts-expect-error bar does not support drilldown
new Chart('#c', { type: 'bar', data: [1], drilldown: true });
// @ts-expect-error pie does not support drilldown
new Chart('#c', { type: 'pie', data: [{ name: 'A', value: 1 }], drilldown: true });
// @ts-expect-error heatmap does not support drilldown
new Chart('#c', { type: 'heatmap', labels: ['A'], data: [1], drilldown: true });
// @ts-expect-error sankey does not support drilldown
new Chart('#c', { type: 'sankey', data: { nodes: [{ id: 'A' }, { id: 'B' }], links: [{ source: 'A', target: 'B', value: 1 }] }, drilldown: true });
// @ts-expect-error bar does not support draggable
new Chart('#c', { type: 'bar', data: [1], draggable: true });
// @ts-expect-error treemap does not support draggable
new Chart('#c', { type: 'treemap', data: { name: 'Root', value: 1 }, draggable: true });
// @ts-expect-error sunburst does not support draggable
new Chart('#c', { type: 'sunburst', data: { name: 'Root', value: 1 }, draggable: true });
// @ts-expect-error heatmap does not support dataLabels
new Chart('#c', { type: 'heatmap', labels: ['A'], data: [1], dataLabels: true });
// @ts-expect-error gauge does not support dataLabels
new Chart('#c', { type: 'gauge', data: [50], dataLabels: true });
// @ts-expect-error candlestick does not support dataLabels
new Chart('#c', { type: 'candlestick', data: [['Mon', 10, 14, 9, 13]], dataLabels: true });
// @ts-expect-error treemap does not support dataLabels
new Chart('#c', { type: 'treemap', data: { name: 'Root', value: 1 }, dataLabels: true });
