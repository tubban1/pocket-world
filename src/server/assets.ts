import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Built files the server itself needs: page shell, MCP App document, card art and fonts. */
const roots = () => [process.env.ASSET_DIR, join(process.cwd(), 'dist'), join(dirname(fileURLToPath(import.meta.url)), 'dist'), join(dirname(fileURLToPath(import.meta.url)), '../../dist')].filter((x): x is string => !!x);
const cache = new Map<string, Buffer>();
export const assetPath = (name: string): string | null => roots().map((r) => join(r, name)).find((f) => existsSync(f)) ?? null;
export function asset(name: string): Buffer {
  const hit = cache.get(name);
  if (hit) return hit;
  for (const r of roots()) { const f = join(r, name); if (existsSync(f)) { const b = readFileSync(f); if (process.env.NODE_ENV !== 'development') cache.set(name, b); return b; } }
  throw new Error(`Missing built asset ${name}. Run npm run build first.`);
}
