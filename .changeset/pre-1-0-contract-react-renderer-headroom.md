---
'@caelushq/ordinate': patch
---

Tighten TypeScript contract parity (`Datum<Row>` now includes `string` for `chord`, `labels?: never` on `ohlc`/`density`/`hexbin`/`contour`, and `drilldown`/`draggable`/`dataLabels?: never` across older series and `FamilyOption`), align `@caelushq/ordinate/react` generic default `A = never` with `Chart`/`defineOptions` with overloads for `defineOptions(...)` and inline record inference on `OrdinateChart` and `useChart`, and reduce `dist/renderers.js` (−203 B gzip) and `dist/webgl.js` (−196 B gzip) by co-locating overlay hit-test querying in `link-hit-test.ts` and removing a leaked class-body JSDoc comment.
