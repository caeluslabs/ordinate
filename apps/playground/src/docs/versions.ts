// Keep the snapshot check, release notes and pinned install commands in sync.
const version = String.raw`\d+\.\d+\.\d+(?:-rc\.(?:0|[1-9]\d*))?`;
export const releaseHeading = new RegExp(`^## (${version})[ \\t]*$`, 'gm');
export const installCommand = new RegExp(`^npm install (@caelushq/ordinate(?:@${version})?)$`);

// The release index is newest first and may start with several candidates.
export function latestStable(releases: readonly { version: string }[]): string {
  const stable = releases.find((release) => /^\d+\.\d+\.\d+$/.test(release.version));
  if (!stable) throw new Error('No stable documentation release found');
  return stable.version;
}

// The archive keeps every snapshot. Only stable major milestones belong in the header.
export function majorVersions(versions: readonly string[]): string[] {
  return versions.filter((version) => /^[1-9]\d*\.0\.0$/.test(version));
}
