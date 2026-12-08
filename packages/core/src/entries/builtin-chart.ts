import { Chart as CoreChart } from '../chart/chart.js';
import type { Usable } from '../registry/registry.js';
import { BUILTIN_USABLES } from './default-plugin.js';

/** Batteries-included Chart subclass with lazy built-in defaults (zero import side effects). */
export class Chart<
  Row = never,
  const A extends string = never,
  const I extends string = string,
> extends CoreChart<Row, A, I> {
  protected override defaultUsables(): readonly Usable[] {
    return BUILTIN_USABLES;
  }
}
