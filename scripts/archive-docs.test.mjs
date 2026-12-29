import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  installCommand,
  latestStable,
  releaseHeading,
} from '../apps/playground/src/docs/versions.ts';

test('archive keeps candidate snapshots and promotes only stable releases to latest', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'ordinate-archive-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('./archive-docs.mjs', import.meta.url));
  const core = join(cwd, 'packages/core');
  mkdirSync(core, { recursive: true });
  mkdirSync(join(cwd, 'docs/handbook'), { recursive: true });
  const intro = join(cwd, 'docs/handbook/introduction.md');
  writeFileSync(intro, '# Stable');
  let changelog = '';
  function snapshot(version) {
    changelog = `## ${version}\n\nNotes for ${version}\n\n` + changelog;
    writeFileSync(join(core, 'CHANGELOG.md'), changelog);
    writeFileSync(join(core, 'package.json'), JSON.stringify({ version }));
    execFileSync(process.execPath, [script, '--snapshot'], { cwd });
    return JSON.parse(readFileSync(join(cwd, 'docs/releases/index.json'), 'utf8'));
  }

  snapshot('0.17.2');
  writeFileSync(intro, '# Candidate');
  snapshot('1.0.0-rc.0');
  const candidates = snapshot('1.0.0-rc.1');
  assert.equal(latestStable(candidates), '0.17.2');
  assert.equal(candidates[0].files.introduction, '1.0.0-rc.0');
  const releases = snapshot('1.0.0');
  assert.equal(latestStable(releases), '1.0.0');
  assert.deepEqual(
    releases.map((r) => r.version),
    ['1.0.0', '1.0.0-rc.1', '1.0.0-rc.0', '0.17.2'],
  );
  const entries = changelog.split(releaseHeading);
  for (const { version } of releases) {
    assert.equal(entries[entries.indexOf(version) + 1].trim(), 'Notes for ' + version);
  }
});

test('package manager tabs preserve exact pins and ignore unrelated shell commands', () => {
  for (const suffix of ['', '@0.17.2', '@1.0.0-rc.1']) {
    const target = '@caelushq/ordinate' + suffix;
    assert.equal(installCommand.exec('npm install ' + target)?.[1], target);
  }
  for (const suffix of ['@1.0.0-rc', '@1.0.0-rc.1 --save', '/react', ' && echo hello']) {
    assert.equal(installCommand.test('npm install @caelushq/ordinate' + suffix), false);
  }
});
