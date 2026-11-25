import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintCustomerCopy } from './lint';

function files(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...files(path));
    else if (
      /\.(ts|tsx)$/.test(name) &&
      !name.includes('.test.') &&
      name !== 'lint.ts' &&
      name !== 'confirmed-status.ts'
    ) {
      found.push(path);
    }
  }
  return found;
}

describe('customer copy in source', () => {
  it('keeps booking, portal, and copy strings within the wording rules', () => {
    const roots = [
      join(import.meta.dirname, '.'),
      join(import.meta.dirname, '../../../apps/web/src/booking'),
      join(import.meta.dirname, '../../../apps/web/src/portal'),
      join(import.meta.dirname, '../../../apps/web/src/maps'),
    ];
    const problems: string[] = [];
    for (const root of roots) {
      for (const path of files(root)) {
        const text = readFileSync(path, 'utf8');
        const literals = [...text.matchAll(/'([^'\n]{12,})'|"([^"\n]{12,})"|`([^`\n]{12,})`/g)].map(
          (match) => match[1] || match[2] || match[3] || '',
        );
        for (const literal of literals) {
          if (literal.startsWith('.') || literal.startsWith('@') || literal.startsWith('/'))
            continue;
          for (const violation of lintCustomerCopy(literal)) {
            problems.push(`${path}: ${violation.rule} ${violation.match}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
