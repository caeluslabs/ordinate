/* global window, document, requestAnimationFrame */
// Run against a clean consumer install of the packed library and matching React/ReactDOM.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const dir = resolve(process.argv[2]);
const consumer = createRequire(resolve(dir, 'package.json'));
const core = createRequire(new URL('../packages/core/package.json', import.meta.url));
const esbuild = createRequire(core.resolve('tsup/package.json'))('esbuild');
const React = consumer('react');
assert.equal(React.version, process.argv[3]);
const { renderToString } = consumer('react-dom/server');
const { renderToSVG } = consumer('@caelushq/ordinate/server');
const { OrdinateChart } = consumer('@caelushq/ordinate/react');
const options = { type: 'bar', labels: ['A & B', '<C>'], data: [2, 5], animation: false };
const style = { width: 400, height: 240 };
const props = { options, style, ssrSvg: renderToSVG(options, style) };
const html = renderToString(React.createElement(OrdinateChart, props));
assert.match(html, /<svg/);
const bundle = await esbuild.build({
  stdin: {
    resolveDir: dir,
    contents: `
    import * as React from 'react';
    import {hydrateRoot} from 'react-dom/client';
    import {OrdinateChart, useChart} from '@caelushq/ordinate/react';
    window.fixture = { React, hydrateRoot, OrdinateChart, useChart };
  `,
  },
  define: { 'process.env.NODE_ENV': '"development"' },
  bundle: true,
  write: false,
  platform: 'browser',
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type())) errors.push(msg.text());
  });
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const cdp = await page.context().newCDPSession(page);
  const listeners = [];
  for (let cycle = 0; cycle < 3; cycle++) {
    const result = await page.evaluate(
      async ({ html, props }) => {
        const { React, hydrateRoot, OrdinateChart, useChart } = window.fixture;
        const { createElement: h, StrictMode } = React;
        const host = document.createElement('div');
        document.body.appendChild(host);
        host.innerHTML = html;
        const ref = React.createRef();
        const instances = [];
        const recoveries = [];
        let rendered = 0;
        const tree = (next) =>
          h(
            StrictMode,
            null,
            h(OrdinateChart, { ...next, ref, onReady: (c) => instances.push(c) }),
          );
        const root = hydrateRoot(host, tree(props), {
          onRecoverableError: (e) => recoveries.push(e.message),
        });
        const wait = async (predicate) => {
          for (let i = 0; i < 120; i++) {
            if (predicate()) return;
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          throw new Error('Timed out waiting for ' + predicate);
        };
        await wait(() => instances.length >= 2 && !host.querySelector('svg'));
        const active = ref.current.chart;
        const handle = ref.current;
        await active.flush();
        const canvas = host.querySelector('canvas');
        if (!canvas || host.querySelectorAll('canvas').length !== 1)
          throw new Error('Expected one live canvas');
        const next = {
          ...props,
          ssrSvg: undefined,
          options: { ...props.options, data: [3, 6] },
          onRendered: () => rendered++,
        };
        root.render(tree(next));
        await wait(() => rendered > 0);
        if (
          ref.current.chart !== active ||
          !host.contains(canvas) ||
          ref.current.getOption().data[0] !== 3
        )
          throw new Error('Replacement detached or reset the chart');
        root.render(tree({ ...next, init: { width: 320, height: 200 } }));
        await wait(() => ref.current.chart !== active);
        let hooked;
        function Hook() {
          const { ref, chart } = useChart(props.options);
          React.useEffect(() => {
            hooked = chart;
          }, [chart]);
          return h('div', { ref, style: props.style });
        }
        root.render(h(StrictMode, null, h(Hook)));
        await wait(() => hooked);
        await hooked.flush();
        instances.push(hooked);
        if (handle.chart || ref.current) throw new Error('Stale imperative handle');
        root.unmount();
        if (host.childElementCount) throw new Error('Host still populated');
        host.remove();
        for (const chart of instances) {
          try {
            chart.resize();
          } catch (e) {
            if (e.code === 'disposed') continue;
            throw e;
          }
          throw new Error('Chart still mounted after disposal');
        }
        return recoveries;
      },
      { html, props },
    );
    assert.deepEqual(result, []);
    await cdp.send('HeapProfiler.collectGarbage');
    listeners.push((await cdp.send('Memory.getDOMCounters')).jsEventListeners);
  }
  assert.deepEqual(errors, []);
  assert.equal(new Set(listeners).size, 1, JSON.stringify(listeners));
  console.log(
    'React',
    React.version,
    'StrictMode, hydration, updates, hook and disposal passed',
    listeners,
  );
} finally {
  await browser.close();
}
