/**
 * Formatting with no imports, so both `text.ts` and `utils.ts` can use it
 * (`utils.ts` imports `text.ts`, so the reverse would be a cycle).
 */

/**
 * Icelandic thousands grouping: `5000` → `5.000`. Built by hand: without
 * Icelandic locale data `Intl`/`toLocaleString` fall back to en-US (`5,000`).
 */
export const groupThousands = (whole: string): string =>
  whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
