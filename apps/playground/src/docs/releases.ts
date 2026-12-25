import releases from '../../../../docs/releases/index.json';

const snapshots = import.meta.glob<string>('../../../../docs/releases/*/*.md', {
  import: 'default',
});
const changelog = import.meta.glob<Record<string, string>>(
  '../../../../packages/core/CHANGELOG.md',
  { import: 'default' },
);
const latest = releases[0]!.version;
const requested = new URLSearchParams(location.search).get('version') ?? 'next';
export const version = requested === 'latest' ? latest : requested;
export const archived = version !== 'next';
const release = releases.find((item) => item.version === version);
const repository = 'https://github.com/caeluslabs/ordinate';
export const source = repository + '/tree/@caelushq/ordinate@' + version;

export function versionPicker(select: HTMLSelectElement) {
  select.add(new Option('Next · Development', 'next'));
  for (const item of releases) {
    select.add(
      new Option('v' + item.version + (item.version === latest ? ' · Latest' : ''), item.version),
    );
  }
  if (archived && !release) select.add(new Option('Unknown version', version, false, true));
  select.value = version;
  select.parentElement!.querySelector('span')!.textContent = release
    ? 'v' + version
    : archived
      ? 'Unknown'
      : 'Next';
  select.onchange = () => {
    const url = new URL(location.href);
    if (select.value === 'next') url.searchParams.delete('version');
    else url.searchParams.set('version', select.value);
    url.hash = '';
    location.assign(url);
  };
}

export interface Chapter {
  id: string;
  html: string;
}

function packageGuide(html: string): Chapter[] {
  // The original package guide has one Usage section, with a subheading per topic.
  const usage = html.split('<h2>Usage</h2>')[1]!.split('<h2>')[0]!;
  const [start, ...topics] = usage.split('<h3>');
  const chapters = [{ id: 'getting-started', html: '<h1>Getting started</h1>' + start }];
  for (const topic of topics) {
    const title = topic.split('</h3>')[0]!;
    const id = title
      .toLowerCase()
      .replaceAll('&amp;', 'and')
      .replace(/[^a-z0-9]+/g, '-');
    const note =
      version === '0.16.0' && id === 'supported-chart-types-and-scales'
        ? '<p class="release-note">The archived list below predates <code>funnel</code> and <code>polarBar</code>. These additions bring the total to 18 in <a href="#release/release-notes">v0.16.0</a>.</p>'
        : '';
    chapters.push({ id, html: '<h1>' + topic.replace('</h3>', '</h1>' + note) });
  }
  return chapters;
}

export async function releaseChapters(): Promise<Chapter[]> {
  if (!release) {
    return [
      {
        id: 'introduction',
        html: '<h1>Version unavailable</h1><p>Choose a published version above or open the <a href="?version=latest">latest release</a>.</p>',
      },
    ];
  }

  const files: Record<string, string> = release.files;
  const chapters = await Promise.all(
    Object.entries(files).map(async ([id, revision]) => {
      const load = snapshots[`../../../../docs/releases/${revision}/${id}.md`]!;
      const html = (await load())
        .replaceAll(
          repository + '/blob/main/',
          repository + '/blob/@caelushq/ordinate@' + version + '/',
        )
        .replaceAll(
          'npm install @caelushq/ordinate\n',
          'npm install @caelushq/ordinate@' + version + '\n',
        );
      return { id, html };
    }),
  );
  const notes = await changelog['../../../../packages/core/CHANGELOG.md']!();
  const guide = files['readme'] ? packageGuide(chapters[0]!.html) : chapters;
  const first = guide.find((page) => page.id === 'introduction') ?? guide[0]!;
  if (guide[0] !== first) {
    guide.splice(guide.indexOf(first), 1);
    guide.unshift(first);
  }
  const overview = `<h1>Ordinate v${version}</h1>
    <p><a href="https://www.npmjs.com/package/@caelushq/ordinate/v/${version}">npm package</a> · <a href="${source}">Source code</a></p>
    <p class="release-note">${files['readme'] ? 'These examples come from the package README. See the release notes below for additions since the guide was written.' : 'This handbook is frozen at release time.'} The <a href="./docs.html">Next handbook</a> and playground follow development.</p>
    <h2>Installation</h2>
    <pre><code class="language-sh">npm install @caelushq/ordinate@${version}</code></pre>
    <p><a href="#${first.id}">Read the guide →</a></p>
    <h2>Release notes</h2>${notes[version]!}`;
  return [{ id: 'release', html: overview }, ...guide];
}
