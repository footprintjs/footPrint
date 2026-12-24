/** A value as a person would write it in code: `{ total: 149, tier: 'premium' }`. */
export const asCode = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(asCode).join(', ')}]`;
  if (value && typeof value === 'object') return `{ ${Object.entries(value).map(([key, one]) => `${key}: ${asCode(one)}`).join(', ')} }`;
  return typeof value === 'string' ? `'${value}'` : String(value);
};
