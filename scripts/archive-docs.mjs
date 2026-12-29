// Keep release builds independent of network access and the depth of the Git clone.
// Historical releases predate the handbook and ship a package README instead.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { releaseHeading } from '../apps/playground/src/docs/versions.ts';

const read = (file) => readFileSync(file, 'utf8');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
const index = 'docs/releases/index.json';
const releases = existsSync(index) ? JSON.parse(read(index)) : [];
const changelog = read('packages/core/CHANGELOG.md');
const versions = [...changelog.matchAll(releaseHeading)].map((m) => m[1]);
const path = (version, page) => `docs/releases/${version}/${page}.md`;
const { name, version } = JSON.parse(read('packages/core/package.json'));

function archive(number, sources) {
  const files = {};
  for (const [page, markdown] of Object.entries(sources)) {
    const previous = releases[0]?.files[page];
    if (previous && read(path(previous, page)) === markdown) {
      files[page] = previous;
      continue;
    }
    mkdirSync('docs/releases/' + number, { recursive: true });
    writeFileSync(path(number, page), markdown);
    files[page] = number;
  }
  releases.unshift({ version: number, files });
}

if (process.argv.includes('--from-tags')) {
  for (const number of [...versions].reverse()) {
    if (releases.some((release) => release.version === number)) continue;
    const tag = `refs/tags/${name}@${number}`;
    const files = git('ls-tree', '-r', '--name-only', tag, 'docs/handbook')
      .split('\n')
      .filter((file) => file.endsWith('.md'));
    const atTag = (file) => execFileSync('git', ['show', tag + ':' + file], { encoding: 'utf8' });
    archive(
      number,
      files.length
        ? Object.fromEntries(files.map((file) => [file.split('/').pop().slice(0, -3), atTag(file)]))
        : { readme: atTag('packages/core/README.md') },
    );
  }
} else if (process.argv.includes('--snapshot') && releases[0]?.version !== version) {
  if (versions[0] !== version)
    throw new Error('Run Changesets version before snapshotting the handbook');
  const files = readdirSync('docs/handbook')
    .filter((file) => file.endsWith('.md'))
    .sort();
  archive(
    version,
    Object.fromEntries(files.map((file) => [file.slice(0, -3), read('docs/handbook/' + file)])),
  );
}

if (
  !versions.length ||
  versions.join() !== releases.map((r) => r.version).join() ||
  version !== versions[0]
) {
  throw new Error(
    'Docs archive must match package version and changelog order. Run pnpm docs:archive with release tags available.',
  );
}
for (const release of releases) {
  if (!release.files.readme && !release.files.introduction)
    throw new Error('Missing introduction for ' + release.version);
  for (const [page, source] of Object.entries(release.files)) {
    const file = path(source, page);
    if (!/^# /m.test(read(file))) throw new Error('Missing title in ' + file);
  }
}
if (process.argv.includes('--snapshot') || process.argv.includes('--from-tags')) {
  writeFileSync(index, JSON.stringify(releases, null, 2) + '\n');
}
console.log('Checked documentation for ' + releases.length + ' releases.');
