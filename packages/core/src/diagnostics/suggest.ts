function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!;
      row[j] = Math.min(current + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
}

/** Closest candidate to `input`, or undefined when nothing is plausibly a typo of it. */
export function didYouMean(input: string, candidates: readonly string[]): string | undefined {
  const limit = Math.max(2, Math.ceil(input.length * 0.4));
  let best: string | undefined;
  let bestDistance = limit + 1;
  const lower = input.toLowerCase();
  for (const candidate of candidates) {
    const name = candidate.toLowerCase();
    if (Math.abs(lower.length - name.length) >= bestDistance) continue;
    const d = distance(lower, name);
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

/** "Unknown series type 'baar'. Did you mean 'bar'? Available: bar, line, pie." */
export function unknownMessage(what: string, input: string, candidates: readonly string[]): string {
  const suggestion = didYouMean(input, candidates);
  const hint = suggestion ? ` Did you mean '${suggestion}'?` : '';
  const available = candidates.length > 0 ? ` Available: ${candidates.join(', ')}.` : '';
  return `Unknown ${what} '${input}'.${hint}${available}`;
}
