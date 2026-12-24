import { fail } from '../diagnostics/errors.js';
import { words } from '../normalize/validate.js';
import type { Registration } from './registry.js';

import { identity, type BuiltinIdentity } from './builtin.js';

export const BUILTIN_SERIES_TYPES: readonly string[] = /* @__PURE__ */ words(
  'bar line pie scatter radar heatmap histogram rangeBar rangeArea candlestick waterfall boxplot gauge treemap sunburst sankey funnel polarBar bullet calendar gantt errorBar tree map violin density dumbbell parallel hexbin network chord pack icicle timeline radialBar waffle ohlc streamgraph marimekko contour venn',
);

const BUILTIN_COMPONENTS: readonly string[] = /* @__PURE__ */ words(
  'animate axisPointer brush zoom stream tooltip a11y legend axis title annotations',
);

/** Only Chart.use reserves built-in IDs; standalone registries remain independent. */
export function validateBuiltinRegistration({ kind, id, definition }: Registration): void {
  const isReserved =
    kind === 'series'
      ? BUILTIN_SERIES_TYPES.includes(id)
      : kind === 'component'
        ? BUILTIN_COMPONENTS.includes(id)
        : kind === 'renderer' && (id === 'canvas' || id === 'svg' || id === 'webgl');
  if (!isReserved) return;
  const marker = (definition as { [identity]?: BuiltinIdentity } | null | undefined)?.[identity];
  if (marker?.key !== `${kind}:${id}` || marker.definition !== definition) {
    fail('duplicate-id', `A ${kind} named '${id}' is reserved for Ordinate`);
  }
}
