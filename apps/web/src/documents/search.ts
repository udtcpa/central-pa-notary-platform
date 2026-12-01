import { DOCUMENT_NAMES } from './names';

/** Names that start with the query come first, then names that contain it. */
export function searchDocuments(query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const starts: string[] = [];
  const contains: string[] = [];
  for (const name of DOCUMENT_NAMES) {
    const hay = name.toLowerCase();
    if (hay.startsWith(needle)) starts.push(name);
    else if (hay.includes(needle)) contains.push(name);
  }
  return [...starts, ...contains];
}
