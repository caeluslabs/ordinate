import { invalidOption } from '../../diagnostics/errors.js';
import { isPlainObject } from '../../normalize/option-object.js';
import { checkNumber, isFiniteNum } from '../../normalize/validate.js';
import type { SeriesNormalizer } from '../series-compiler.js';

/** Common data shapes and chart-level checks for non-negative named values. */
export function namedValueNormalizer(
  type: 'pie' | 'funnel' | 'polarBar' | 'radialBar' | 'waffle',
  options: SeriesNormalizer,
): SeriesNormalizer {
  const label = type === 'pie' ? 'Pie' : type;
  return {
    ...options,
    traits: {
      namedNumeric: true,
      ...(type !== 'pie' && { acceptsLabels: true }),
      ...((type === 'waffle' || type === 'radialBar') && { hideChartLegend: true }),
    },
    ...(type !== 'pie' && { exclusiveMessage: `Cannot mix ${type} with other series` }),
    encodeKeys: ['name', 'value', 'color'],
    reqChannels: ['name', 'value'],
    numericMin: 0,
    numericEncode: { name: '__name', value: '__value' },
    initChart({ input, tooltip, types }) {
      if (types?.every((t) => t === type)) {
        if (input['axes'] !== undefined) invalidOption(`${label} does not support axes`, 'axes');
        if (tooltip.trigger === 'axis') {
          invalidOption(`${label} uses item tooltips`, 'tooltip.trigger');
        }
      }
      return undefined;
    },
    validateRow(row, enc, prefix) {
      const name = row[enc['name']!];
      if (typeof name !== 'string' && !isFiniteNum(name)) {
        invalidOption('Expected a string or finite number', prefix + enc['name']!);
      }
      checkNumber(row[enc['value']!], prefix + enc['value']!, 0);
    },
    parseItems(localData, dataPath) {
      return {
        kind: 'pie',
        items: localData.map((el, i) => {
          if (!isPlainObject(el) || typeof el['name'] !== 'string') {
            invalidOption('Expected { name: string, value: number }', `${dataPath}[${i}]`);
          }
          return {
            name: el['name'],
            value: checkNumber(el['value'], `${dataPath}[${i}].value`, 0),
          };
        }),
      };
    },
  };
}
