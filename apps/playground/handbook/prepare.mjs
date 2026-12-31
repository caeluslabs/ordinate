// Adapt the GitHub-readable handbook and frozen releases to Starlight's docs collection.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { demos } from '../src/docs/demos.ts';
import { thumbnail } from '../src/docs/thumbnails.ts';
import { installCommand, latestStable, releaseHeading } from '../src/docs/versions.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const handbook = join(root, '../../../docs/handbook');
const archive = join(root, '../../../docs/releases');
const changelog = join(root, '../../../packages/core/CHANGELOG.md');
export const inputs = [handbook, archive, changelog];
const repository = 'https://github.com/caeluslabs/ordinate';
const read = (path) => readFileSync(path, 'utf8');
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .replaceAll(' ', '-');
const sections = {
  'Getting started': ['introduction', 'installation', 'typescript', 'charts'],
  Guides: [
    'data',
    'axes',
    'styling',
    'interactions',
    'zoom',
    'streaming',
    'accessibility',
    'export',
  ],
  Integrations: ['renderers', 'react', 'server'],
  'API reference': ['chart', 'options', 'events', 'errors'],
};

function write(path, value) {
  if (existsSync(path) && read(path) === value) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, value);
}

function catalog(markdown) {
  const [lead, ...groups] = markdown.split(/^## /m);
  const details = [];
  let overview = lead;
  for (const group of groups) {
    const [heading, ...entries] = group.split(/^### /m);
    overview += '## ' + heading + '<div class="not-content catalog">\n';
    for (const entry of entries) {
      const [title, description, ...body] = entry.trim().split('\n\n');
      const type = Object.keys(demos).find(
        (key) => key.toLowerCase() === title.toLowerCase().replaceAll(' ', ''),
      );
      if (!type) throw new Error('Missing chart example for ' + title);
      const id = 'charts/' + slug(title);
      details.push({
        id,
        group: heading.trim(),
        chart: type,
        markdown: `# ${title}\n\n${description}\n\n## Example\n\n<div class="not-content demo" data-example="${demos[type]}"></div>\n\n## Data and options\n\n${body.join('\n\n')}`,
      });
      overview += `<a href="/docs/${id}/"><div class="illustration">${thumbnail(type)}</div><strong>${title}</strong><span>${description}</span></a>\n`;
    }
    overview += '</div>\n\n';
  }
  if (details.length !== Object.keys(demos).length) throw new Error('Incomplete chart catalog');
  return { overview, details };
}

function currentPages(releases) {
  const pages = [];
  const { overview, details } = catalog(read(join(handbook, 'charts.md')));
  for (const [group, files] of Object.entries(sections)) {
    for (const id of files) {
      let markdown = id === 'charts' ? overview : read(join(handbook, id + '.md'));
      if (id === 'introduction')
        markdown = markdown.replace(
          '## Installation',
          '<div class="not-content demo intro"></div>\n\n## Installation',
        );
      pages.push({ id, group, markdown });
    }
  }
  const rows = new Map();
  for (const { version } of releases) {
    const minor = version.split('.').slice(0, 2).join('.');
    if (!rows.has(minor)) rows.set(minor, []);
    rows.get(minor).push(`[v${version}](/docs/v/${version}/)`);
  }
  pages.push({
    id: 'releases',
    group: 'Project',
    markdown: `# Release archive

Choose the version installed in your project to see its guide, installation command and release notes.

## Published versions

<div class="release-archive">

| Series | Releases |
| --- | --- |
${[...rows].map(([minor, links]) => `| ${minor}.x | ${links.join(' ')} |`).join('\n')}

</div>`,
  });
  return [...pages, ...details];
}

function releasePages({ version, files }, notes) {
  const group = 'Release v' + version;
  const pages = [];
  const snapshot = (id) => read(join(archive, files[id], id + '.md'));
  if (files.readme) {
    // The pre-handbook README grouped all examples under Usage.
    const [start, ...topics] = snapshot('readme')
      .split(/^## Usage$/m)[1]
      .split(/^## /m)[0]
      .split(/^### /m);
    pages.push({ id: 'getting-started', group, markdown: '# Getting started\n' + start });
    for (const topic of topics) {
      const title = topic.split('\n')[0];
      const id = title
        .toLowerCase()
        .replaceAll('&', 'and')
        .replace(/[^a-z0-9]+/g, '-');
      const note =
        version === '0.16.0' && id === 'supported-chart-types-and-scales'
          ? '\n\n> The original list predates `funnel` and `polarBar`. These additions bring the total to 18 in [v0.16.0](release.md#release-notes).'
          : '';
      pages.push({ id, group, markdown: '# ' + title + note + topic.slice(title.length) });
    }
  } else {
    const ids = [...new Set([...Object.values(sections).flat(), ...Object.keys(files)])];
    for (const id of ids) if (files[id]) pages.push({ id, group, markdown: snapshot(id) });
  }
  const source = repository + '/tree/@caelushq/ordinate@' + version;
  const description = files.readme
    ? 'These examples come from the package README. Check the release notes for later additions to the guide.'
    : 'This handbook is frozen at release time.';
  const markdown = `# Ordinate v${version}

[npm package](https://www.npmjs.com/package/@caelushq/ordinate/v/${version}) · [Source code](${source})

> ${description} The [Next handbook](/docs/) and playground follow development.

[Browse all releases](/docs/releases/)

## Installation

\`\`\`sh
npm install @caelushq/ordinate
\`\`\`

[Read the guide →](${pages[0].id}.md)

## Release notes

${notes}`;
  return [{ id: 'release', group, markdown }, ...pages];
}

export function prepare() {
  const releases = JSON.parse(read(join(archive, 'index.json')));
  const entries = read(changelog).split(releaseHeading);
  const collection = join(root, 'src/content/docs');
  const assets = join(root, '.generated/public');
  const expected = new Set();
  const navigation = {};
  write(join(assets, 'mark.svg'), read(join(root, '../mark.svg')));

  function edition(version, pages) {
    const live = version === 'next';
    const base = live ? '/docs/' : '/docs/v/' + version + '/';
    const home = pages[0].id;
    const href = (id) => base + (id === home ? '' : id + '/');
    const search = [];
    const nav = pages.map(({ id, group, markdown, chart }) => ({
      id,
      group,
      chart,
      title: markdown.split('\n')[0].slice(2),
      href: href(id),
    }));
    navigation[version] = nav;
    for (const [i, { id, markdown }] of pages.entries()) {
      const { title, group } = nav[i];
      const isChart = id.startsWith('charts/');
      const neighbor = (target) =>
        target && isChart === target.id.startsWith('charts/')
          ? { label: target.title, link: target.href }
          : false;
      const data = {
        title,
        description: live
          ? markdown
              .split('\n\n')[1]
              .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
              .replace(/[`*]/g, '')
          : id === 'release'
            ? `Install Ordinate v${version} and read its release notes and examples.`
            : `${title} in Ordinate v${version}. Examples from the published guide.`,
        prev: neighbor(nav[i - 1]),
        next: neighbor(nav[i + 1]),
        editUrl:
          live && id !== 'releases'
            ? repository + '/edit/main/docs/handbook/' + id.split('/')[0] + '.md'
            : false,
      };
      const url = href(id);
      const source = markdown
        .replace(/\]\(([\w-]+)\.md(?:#([\w-]+))?\)/g, (_, file, section) => {
          if (live && file === 'charts' && section) return '](' + href('charts/' + section) + ')';
          return '](' + href(file) + (section ? '#' + section : '') + ')';
        })
        // Keep both frozen guides and the current guide on the local preview origin.
        .replaceAll('https://ordinate-playground.pages.dev/react.html', '/react.html')
        .replaceAll('](https://ordinate.js.org/react)', '](/react.html)')
        .replaceAll(
          repository + '/blob/main/',
          repository + '/blob/' + (live ? 'main' : '@caelushq/ordinate@' + version) + '/',
        )
        .replace(/^npm install @caelushq\/ordinate$/gm, '$&' + (live ? '' : '@' + version));
      const body = source
        .slice(source.indexOf('\n'))
        .trim()
        .replace(/^```sh\n([^\n]+)\n```$/gm, (block, command) =>
          installCommand.test(command)
            ? `<div class="not-content install"><pre><code class="language-sh">${command}</code></pre></div>`
            : block,
        );
      const file = join(collection, url.slice('/docs/'.length), 'index.md');
      expected.add(file);
      write(file, '---\n' + JSON.stringify(data) + '\n---\n\n' + body + '\n');
      // Keep results scoped to this edition, even when multiple versions share a README.
      const parts = source.split(/^## /m);
      for (const [index, part] of parts.entries()) {
        if (isChart && index) continue;
        const section = index ? part.split('\n')[0] : '';
        const text = (isChart ? source : part)
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .toLowerCase();
        search.push({
          title,
          group,
          section,
          href: url + (section ? '#' + slug(section) : ''),
          text,
        });
      }
    }
    write(join(assets, 'search', version + '.json'), JSON.stringify(search));
  }

  edition('next', currentPages(releases));
  for (const release of releases) {
    const i = entries.indexOf(release.version);
    if (i < 0) throw new Error('Missing changelog for ' + release.version);
    edition(release.version, releasePages(release, entries[i + 1]));
  }
  const unavailable = join(collection, 'unavailable/index.md');
  expected.add(unavailable);
  write(
    unavailable,
    `---\ntitle: Version unavailable\nprev: false\nnext: false\n---\n\nBrowse the [release archive](/docs/releases/) or open the [latest release](/docs/v/${latestStable(releases)}/).\n`,
  );
  write(join(root, '.generated/navigation.json'), JSON.stringify(navigation));
  for (const path of readdirSync(collection, { recursive: true })) {
    const file = join(collection, path);
    if (path.endsWith('.md') && !expected.has(file)) unlinkSync(file);
  }
}
