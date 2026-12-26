// The archive keeps every snapshot. Only stable major milestones belong in the header.
export function majorVersions(versions: readonly string[]): string[] {
  return versions.filter((version) => /^[1-9]\d*\.0\.0$/.test(version));
}
