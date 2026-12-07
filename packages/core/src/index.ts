// Public entry. The API contract is exported type-only on purpose: `Chart`, `defineOptions`
// and `token` are declared in ./api/ordinate-api.d.ts but have no runtime yet, and
// `export type *` makes any accidental value import a compile error.
// Replace this line with real value exports as each piece is implemented.
export type * from './api/ordinate-api.js';
