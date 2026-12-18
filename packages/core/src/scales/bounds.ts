export function withBounds<T extends object>(
  scale: T,
  domain: readonly unknown[],
  range: readonly [number, number],
): T {
  return Object.defineProperties(scale, { domain: { value: domain }, range: { value: range } });
}
