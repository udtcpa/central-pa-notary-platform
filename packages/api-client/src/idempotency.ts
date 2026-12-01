/** One key per user intent. Reused when the body is unchanged. Regenerated when the body changes. */

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stable(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(',')}}`;
}

function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function idempotencyKey(intentId: string, body: unknown): string {
  const key = `cpn_${intentId}_${fnv(stable(body))}`;
  if (key.length < 16) return key.padEnd(16, '0');
  return key.slice(0, 128);
}
