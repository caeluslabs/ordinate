import { createCanvasAdapter, toSvg, type Scene } from 'ordinate/internal';
import { DARK, LIGHT, barChartScene, donutScene, lineChartScene, type Colors } from './scenes.js';

const WIDTH = 420;
const HEIGHT = 260;
const dark = window.matchMedia('(prefers-color-scheme: dark)');
const colors = (): Colors => (dark.matches ? DARK : LIGHT);

const demos: Array<{ title: string; build: (w: number, h: number, c: Colors) => Scene }> = [
  { title: 'Line + area (Scene IR to Canvas)', build: lineChartScene },
  { title: 'Bars with rounded corners', build: barChartScene },
  { title: 'Donut from arc nodes', build: donutScene },
];

const grid = document.getElementById('grid') as HTMLElement;
const readout = document.getElementById('readout') as HTMLElement;
const redraws: Array<() => void> = [];

for (const demo of demos) {
  const card = document.createElement('section');
  card.className = 'card';
  card.innerHTML = `
    <h2>${demo.title}</h2>
    <div class="stage"></div>
    <div class="row">
      <button data-action="view">Show SVG</button>
      <button data-action="png">Download PNG</button>
    </div>`;
  grid.append(card);

  const stage = card.querySelector<HTMLElement>('.stage')!;
  const adapter = createCanvasAdapter();
  adapter.mount(stage, {
    renderer: 'canvas',
    width: WIDTH,
    height: HEIGHT,
    devicePixelRatio: window.devicePixelRatio,
  });
  const canvas = stage.querySelector('canvas')!;
  const svgHost = document.createElement('div');
  svgHost.hidden = true;
  stage.append(svgHost);

  let scene = demo.build(WIDTH, HEIGHT, colors());
  const draw = (): void => {
    scene = demo.build(WIDTH, HEIGHT, colors());
    adapter.render(scene);
    svgHost.innerHTML = toSvg(scene); // our own serializer: all text is escaped
  };
  draw();
  redraws.push(draw);

  canvas.addEventListener('pointermove', (event) => {
    const box = canvas.getBoundingClientRect();
    const hit = adapter.hitTest(event.clientX - box.left, event.clientY - box.top);
    readout.textContent = hit ? `${hit.ref.seriesId}, data index ${hit.ref.dataIndex}` : '';
    canvas.style.cursor = hit ? 'pointer' : 'default';
  });

  card.addEventListener('click', async (event) => {
    const action = (event.target as HTMLElement).dataset['action'];
    if (action === 'view') {
      const showing = svgHost.hidden;
      svgHost.hidden = !showing;
      canvas.hidden = showing;
      (event.target as HTMLElement).textContent = showing ? 'Show Canvas' : 'Show SVG';
    }
    if (action === 'png') {
      try {
        const blob = await adapter.toBlob({
          format: 'png',
          scale: 2,
          background: colors().surface,
        });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'ordinate-demo.png';
        link.click();
        URL.revokeObjectURL(link.href);
      } catch (error) {
        readout.textContent = error instanceof Error ? error.message : String(error);
      }
    }
  });
}

dark.addEventListener('change', () => redraws.forEach((redraw) => redraw()));
