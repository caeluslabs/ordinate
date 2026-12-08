import { describe, expect, it } from 'vitest';
import { buildAriaModel } from '../chart/a11y.js';
import { buildTooltipIndex } from '../chart/tooltip.js';
import { prepareData } from '../data/engine.js';
import { pieLegendId } from '../layout/layout.js';
import { normalizeOptions } from '../normalize/normalize.js';
import { toSvg } from '../scene/to-svg.js';
import type { SceneNode } from '../scene/types.js';
import { createApproximateMeasurer } from '../text/measurer.js';
import { compileScene, markStateKey, type CompileSceneConfig } from './compile-scene.js';

// Frozen byte-level and semantic fingerprints from main at 01b6ef36.
// Never regenerate these merely to make a refactor pass.
const golden = `
bar-basic a68ab18c6a5c452a15eb61eaac0ef90acba99ff093c1f0a8e92fe209e6961dd3 a246b5e296daeab74691365a2a02cf09022d42c13d6f7c5d226318defd2ed739
bar-horizontal 3226f5be7e0d6b2f20600e85a40e74b21933a454a0b280d361bc7490331d4205 a5b8eab7145dfc19fa0becc1e9004181eda1b6b7c39e40a7ab1dc5b779fa42a6
bar-rounded 4fd8583880a3d7ad1fa6d7e84a59de75374256e6823646d9c0bdaa018f11467a a246b5e296daeab74691365a2a02cf09022d42c13d6f7c5d226318defd2ed739
bar-horizontal-rounded edfb277a49be209f59c572fe4d0ba953862d4297e69f73e4cf15855c702db21b a5b8eab7145dfc19fa0becc1e9004181eda1b6b7c39e40a7ab1dc5b779fa42a6
bar-null 1ca1d7d12968d1f295539eacf794c2911fcc73238e831e6b9ea53b3252bc2644 e4af9ec31d95297c920e4a724392ca6c4d76fb4e2ca6b85f8edd8f4ba6c7f1a9
bar-dodge e80df40d49298d95739f4d04b38adba53349efb4b65061b45b4b24db594d7d71 c327bb35d62b38173098dece52810dcda966ec4b0a99fb646468e6e3403143bb
bar-horizontal-dodge ae451cb5bd1e1f342b2e6e2a8c42cc63a845d822d3158b0139f71006983c4c6a 8b51a15ebf34761a79d37eedabb5d9db26228cfc6a233eee752ee1f1ac4d2823
bar-stack a7900e4cdf07310124ce51cc7cbd1e5c15ac2bdae33f4be3724ee97f3e4c1b12 052adf1dfca0e1ba8c1a733bca35e61a96302f001147b355a168d64ad07b2a6b
bar-horizontal-stack 13c5169eb951f4a87b9721f059f04e87243c88358f7185a2fa006796e3e0caa8 d79548e2a83186eb961896a954c86a641ba0c77461cdad5dda80224a06979cee
bar-percent 99e3c21f94c4a7323f1f89a6b7b13d125b2c9c5675f55cf17f137999425b3de0 cd50d9d205ee7e5356727b0162698d041dea72ab895c903d5bb61357b4cc08fb
line-basic 0318b350902e50deb07f3fa0888d249599acf82b5bc70cb9299d4a50fdeb79e9 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
line-monotone 00398c4235d7e9a04427bcce50d8114aa13edbf22a9d3c966e7c6c24933f6fb7 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
line-bezier 95b3861a399987289922ca324c9d6ff4731e8f60ae077514821145bdfb9554d0 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
line-step-before 9135656d4ea6a417c349b779a7e8407f554dfc8f8bf3e4a83771492c9892aadf 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
line-step-middle 21a662c0de4b06f04cbbff37014e6ffaf85fffa83d81027ab3c08a04abdd6be0 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
line-step-after 3b662eb2898eb5a81f0f4307564dc48fa193d439e1eef4efd7afa9e775ffe170 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
line-gap 7c03a478ce4f0f7e8800889643435ca4d0e3633f82f428e08b7db83b3b7e0c15 cd43c3143bc88d56f5da25b4d0f7a88fc3e8bbb0b4e9a63c2a89e5163b523a9f
line-single 2a456afd93493a9aa8183f7b08e5ee9661f2f3a5e006bc5eaecc8f044e4aeec7 71ddaad26026bbdd7f87962d8c9682dddbb134e8c484401764e3606ec5608dce
line-numeric-x 7cdd6b9392a7847dfaf5fcc598d7370c0aa0ba6f3035e1c1d6f52295c38c823b 82ccd395597d8da5143bfa3c3faae25ffcaff4462f6d8cfacf2dc1274e2fcd13
line-negative 81b420ef099df7edda047589245cf03f9577fc159be78016d6b206d1b68a1ea4 ca1aae3a469dbb513d1e6aabc4a0ce559e98ee3cc37360697702d1a6c88ab378
area-basic 02d9a51ab1dc7eb5617270ca9c0211856ac43ce7b03a2b295227b37c56c5d0e4 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
area-monotone fb4c9916936614dfe6e90e7069c8d9c3d7ee4b5293dfdf7c0f9aba651f331a3b 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
area-step-gap 39f920e748352cb9cb730537d2c8ed2f507dd1c19f325801b25a222cd82d77df cd43c3143bc88d56f5da25b4d0f7a88fc3e8bbb0b4e9a63c2a89e5163b523a9f
area-style 2857087fcf9f1240050df19f4e15d934266b2c782eb027459b0d6959ed992687 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
area-stack 5563ad299c58affe0c7a5b596d27bf4227c0595394d46dca93c2c0917e89c0c0 cbf1e067cfb0c56372ddd5b0e13a562280adb23b2a0f71f23ea7b1422178b512
line-percent fcc70bf6458d8bb4bc1e19eaa8996d43baaf68a6acd0cec9cfba04216b42c751 151e6db15f7064ccdd97dc4761a3ba402f078735dca7b47a98c934c93298ab8d
pie-basic ca988b2c3c556fcb7bf8abaf0e0120ec9cdf94ea25f5d0520e219dd39a5607d9 82161bb2679bce8064528e4307e38ea048be5142f48812a769f04691e84f07eb
pie-donut 0237c14105287a58e735d2fe0cc2494db905958db59f182b45ace226de67307c 17c9c5bc3f5031808cc00bf66fc8960786fe9d00f15cdee85d4b60ddf894c491
pie-radius 0ee55eaad2a4f0575a3df1cc46b4c3ffd8df9631151bc8aa593d4fdba6f4ee26 a27966a3d8568a24fc00b9452578bd76bc3294ef2ab18375768c422dbf7c8bf1
pie-single b19dddf67227db3c4e33ca6614d7530dc74c9f64703bc58e4efa5a8a82e7fa7a 1fe5fbaea6b814e8c58c6c1ae618622f8b327b71f9c9e5b577fd3634bde50181
pie-zero 6016daf8567e58ed556a0243a7aa0d910291a9784ea54e0158f9650268dfc01c 05aa45c770e7dc72d723e0fb1329cea1dedcdc5987a2fc8eb5fe1779e5e22fe4
pie-hidden 1316331a34fd690365972834bbc03abcfa1975e65ebcc09d4b8548aa58c1cd44 459416adf8a78ea774928d17100bed0b4c629e90d1f56cc5331c4a90f87909e2
combo-dual-axis 10d362fdf54976b3e4f6d9c4b73d8d7a2a0e24396efb74d8635607ea938da43c 0cd024e8c52ed1fc4b80ef4e11260c965ae7900ca23e56e71fa52e8db65bc4bf
combo-hidden 5d54205ca96b9e477afd5c93d7e43f7a768c430c8eb3e2f6aac7ab9376804eec 5e7136124af87fd9e60b6f74b2af5fd0d25f8e8ceb7f40317f11be2eb90f632a
dark-theme af61eb3bc3e7df1389577711bf8f5f9ac5ed3974d7c8596a264facabab68d16a 0ab41e4dd714a33b1797b346f31d014179129af31ccdb44c6675af2ee4162dac
annotation b21a3a41f61bee5d4665c7decb97fb6f01a3ffdf9b3caa0d0f309f1b04f2aa72 1df83a5f7987b38aaa4a9101e92ef1236971a936ab8fb5c2eb888c39234a72e9
bar-hover 8803ae010e6b3e0aeb7bf2432b3d0999cad788a20bbcb648393afd20a2aa4a0c d8276c108d5c914621ed72458d0f67e5163e7cfb8a55763f196ffa06bece3bd6
bar-selection 5f94e350cfb4f1f85826fe88bca351897f9f187f1853e953894af5e5dc02c409 22b1a7b667524759d062eb4bd22aed022b3beed13e65d6ef1319234e0720129a
line-hover c531edef182ee76f43309825e3f68d3e0c9782d9e48ade134567e58e77e713da 43c9ec74bfe5d0533d28ae6d59ec52aaa83ea6fc2f5d1083b4333c29e871062b
pie-selection ef524c7a88790f675da44b127c3ba026811265d26cade5bee40bd17d65716754 82161bb2679bce8064528e4307e38ea048be5142f48812a769f04691e84f07eb
keyed-records 8c5c4acfa4ce3e1119b4cb21c34689f69dfa1df038a4b7c9cec01a14212976f4 b843826c7885e3cc62bb0270a91f436dbba7593972804840869957516b508ff5
line-time a8890662503f850c8033f587c44e7c6829d0fb4f1e29f1dcd597f5efe4017f4e f35250d141c290d9c29f3251aee6db8f460a4ab575ce18632984892bee8dfbfb
`
  .trim()
  .split('\n')
  .map((row) => row.split(' '));

const labels = ['A', 'B', 'C', 'D'];
const bar = { type: 'bar', id: 'b', labels, data: [12, -6, 0, 24] };
const line = { type: 'line', id: 'l', labels, data: [12, 6, 18, 9] };
const pie = {
  type: 'pie',
  id: 'p',
  data: [
    { name: 'A', value: 60 },
    { name: 'B', value: 30 },
    { name: 'C', value: 10 },
  ],
};
const pair = (type: string, extras: Record<string, unknown> = {}) => ({
  labels,
  series: [
    { type, id: 'a', data: [12, -6, 0, 24], ...extras },
    { type, id: 'b', data: [6, -4, 8, 12], ...extras },
  ],
});
const styledBar = {
  ...bar,
  states: {
    hover: { fill: '$accent-2', borderRadius: 8 },
    selected: { fill: '#f59e0b' },
    dimmed: { opacity: 0.25 },
  },
};
type Fixture = readonly [
  string,
  Record<string, unknown>,
  Pick<CompileSceneConfig, 'hidden' | 'interaction'>?,
];
const fixtures: readonly Fixture[] = [
  ['bar-basic', bar],
  ['bar-horizontal', { ...bar, orientation: 'horizontal' }],
  ['bar-rounded', { ...bar, style: { borderRadius: 5 } }],
  ['bar-horizontal-rounded', { ...bar, orientation: 'horizontal', style: { borderRadius: 5 } }],
  ['bar-null', { ...bar, data: [null, 6, null, -12] }],
  ['bar-dodge', pair('bar')],
  ['bar-horizontal-dodge', pair('bar', { orientation: 'horizontal' })],
  ['bar-stack', pair('bar', { stack: 's', style: { borderRadius: 4 } })],
  ['bar-horizontal-stack', pair('bar', { stack: 's', orientation: 'horizontal' })],
  [
    'bar-percent',
    {
      labels,
      series: [
        { type: 'bar', id: 'a', stack: 's', stackMode: 'percent', data: [1, 2, 0, 4] },
        { type: 'bar', id: 'b', stack: 's', stackMode: 'percent', data: [3, 2, 0, 1] },
      ],
    },
  ],
  ['line-basic', line],
  ['line-monotone', { ...line, smooth: true }],
  ['line-bezier', { ...line, smooth: 0.5 }],
  ['line-step-before', { ...line, step: 'before' }],
  ['line-step-middle', { ...line, step: 'middle' }],
  ['line-step-after', { ...line, step: 'after' }],
  ['line-gap', { ...line, data: [12, null, 18, 9] }],
  ['line-single', { ...line, labels: ['A'], data: [12] }],
  [
    'line-numeric-x',
    {
      type: 'line',
      id: 'l',
      data: [
        [0, 2],
        [2, 5],
        [8, 3],
      ],
    },
  ],
  ['line-negative', { ...line, data: [-12, 0, 18, -9] }],
  ['area-basic', { ...line, area: true }],
  ['area-monotone', { ...line, area: true, smooth: true }],
  ['area-step-gap', { ...line, area: true, step: 'after', data: [12, null, 18, 9] }],
  ['area-style', { ...line, area: { style: { fill: '$accent-2/30' } } }],
  ['area-stack', pair('line', { area: true, stack: 's' })],
  [
    'line-percent',
    {
      labels,
      series: [
        { type: 'line', id: 'a', stack: 's', stackMode: 'percent', data: [1, 2, 3, 4] },
        { type: 'line', id: 'b', stack: 's', stackMode: 'percent', data: [3, 2, 1, 1] },
      ],
    },
  ],
  ['pie-basic', pie],
  ['pie-donut', { ...pie, innerRadius: '50%' }],
  ['pie-radius', { ...pie, innerRadius: 20, outerRadius: 60 }],
  ['pie-single', { ...pie, data: [{ name: 'A', value: 10 }] }],
  ['pie-zero', { ...pie, data: [{ name: 'A', value: 0 }, { name: 'B', value: 0 }] }],
  ['pie-hidden', pie, { hidden: new Set([pieLegendId('p', 1)]) }],
  [
    'combo-dual-axis',
    {
      labels,
      series: [
        { type: 'bar', id: 'b', data: bar.data },
        { type: 'line', id: 'l', data: [0.1, 0.2, 0.3, 0.4], axis: { y: 'y2' } },
      ],
      axes: { y2: { position: 'right', format: { style: 'percent' } } },
    },
  ],
  ['combo-hidden', pair('bar'), { hidden: new Set(['b']) }],
  ['dark-theme', { ...line, theme: 'dark', title: 'Trend', subtitle: 'Quarter', legend: true }],
  [
    'annotation',
    {
      ...bar,
      axes: { y: { title: 'USD' } },
      annotations: [{ id: 'target', type: 'line', axis: 'y', value: 10, label: 'Target' }],
    },
  ],
  ['bar-hover', styledBar, { interaction: { hovered: { seriesId: 'b', dataIndex: 0 } } }],
  [
    'bar-selection',
    styledBar,
    {
      interaction: {
        selected: new Set([markStateKey('b', 1)]),
        hovered: { seriesId: 'b', dataIndex: 0 },
      },
    },
  ],
  [
    'line-hover',
    { ...line, states: { hover: { strokeWidth: 4 }, dimmed: { opacity: 0.2 } } },
    { interaction: { hovered: { seriesId: 'l', dataIndex: 1 } } },
  ],
  ['pie-selection', pie, { interaction: { selected: new Set([markStateKey('p', 0)]) } }],
  [
    'keyed-records',
    {
      type: 'bar',
      id: 'k',
      dataKey: 'id',
      data: [
        { id: 'first', category: 'A', value: 10 },
        { id: 'second', category: 'B', value: 20 },
      ],
      encode: { x: 'category', y: 'value' },
    },
  ],
  [
    'line-time',
    {
      type: 'line',
      id: 't',
      data: [
        ['2026-01-01T00:00:00Z', 2],
        ['2026-01-02T00:00:00Z', 5],
        ['2026-01-03T00:00:00Z', 3],
      ],
      axes: {
        x: { type: 'time', format: { date: { month: 'short', day: 'numeric', timeZone: 'UTC' } } },
      },
    },
  ],
];

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('frozen scene goldens', () => {
  it('has exactly one frozen baseline per named fixture', () => {
    expect(golden.map(([name]) => name)).toEqual(fixtures.map(([name]) => name));
    expect(new Set(fixtures.map(([name]) => name)).size).toBe(fixtures.length);
  });

  for (const [name, raw, config = {}] of fixtures) {
    it(name, async () => {
      const options = normalizeOptions({
        locale: 'en-US',
        theme: 'light',
        aria: { dataTable: true },
        ...raw,
      });
      const data = prepareData(options, config.hidden);
      const compiled = compileScene(options, data, {
        width: 400,
        height: 280,
        measurer: createApproximateMeasurer(),
        ...config,
      });
      const aria = buildAriaModel(compiled.scene, options, data, config.hidden);
      const tooltip = buildTooltipIndex(
        compiled.scene,
        options,
        data,
        compiled.layout,
        compiled.theme,
      );
      const refs: unknown[] = [];
      function visit(node: SceneNode): void {
        if (node.ref) refs.push([node.kind, node.id, node.ref]);
        if (node.kind === 'group') node.children.forEach(visit);
      }
      visit(compiled.scene.root);
      const semantics = {
        refs,
        origins: [...compiled.origins],
        aria: {
          ...aria,
          items: aria.items.map(({ x, y, ...item }) => ({
            ...item,
            x: Math.round(x * 100) / 100,
            y: Math.round(y * 100) / 100,
          })),
        },
        tooltip: [...tooltip.byRef].map(([key, mark]) => [
          key,
          mark.title,
          mark.row,
          mark.context.key,
          mark.context.value,
        ]),
      };
      const expected = golden.find(([id]) => id === name);
      expect(expected).toBeDefined();
      expect(await sha256(toSvg(compiled.scene)), 'SVG bytes').toBe(expected?.[1]);
      expect(await sha256(JSON.stringify(semantics)), 'scene and interaction semantics').toBe(
        expected?.[2],
      );
    });
  }
});
