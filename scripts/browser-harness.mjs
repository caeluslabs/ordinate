import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from '@playwright/test';

// Serve built ESM, including split chunks, from a fresh loopback-only server.
export async function withBrowser(run) {
  const dist = resolve('packages/core/dist');
  const server = createServer(async (req, res) => {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(
        '<!doctype html><meta charset="utf-8"><style>body{margin:0;font-family:Arial,sans-serif}#host{width:800px;height:400px}</style><div id="host"></div>',
      );
      return;
    }
    const file = resolve(dist, '.' + req.url);
    if (!file.startsWith(dist + sep)) {
      res.writeHead(404).end();
      return;
    }
    try {
      res.setHeader('Content-Type', 'text/javascript');
      if (req.url === '/ordinate.min.js') {
        const compressed = await readFile('dist/standalone/ordinate.min.js.gz');
        res.setHeader('Content-Encoding', 'gzip');
        res.end(compressed);
      } else res.end(await readFile(file));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const newPage = (dpr = 1) =>
      browser.newPage({
        viewport: { width: 1000, height: 700 },
        deviceScaleFactor: dpr,
        locale: 'en-US',
        timezoneId: 'UTC',
        colorScheme: 'light',
        reducedMotion: 'reduce',
      });
    await run({ browser, newPage, url: 'http://127.0.0.1:' + server.address().port });
  } finally {
    await browser?.close();
    server.close();
  }
}
