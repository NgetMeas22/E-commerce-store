/**
 * One area's UI copy in both languages. English is the source of truth for the keys; the Khmer object
 * must have exactly the same keys (TypeScript flags a missing or extra one).
 *
 * Placeholders use `{name}` and are filled by `t('key', { name: 'Dara' })`.
 */
export function defineMessages<const T extends Record<string, string>>(m: { en: T; km: { [K in keyof T]: string } }) {
  return m;
}
