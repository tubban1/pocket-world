import { ClaudeProvider } from '../ai/claude.ts';
import { openDb } from '../app/db.ts';
import { Vault } from '../app/secrets.ts';
import type { Service } from '../app/tools.ts';
import { Contracts } from '../contracts/index.ts';
import type { Config } from './config.ts';

/** Structured logs: ids, codes and timings only. Never names, messages, tokens or connection strings. */
export const logger = (e: Record<string, unknown>) => { process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), ...e })}\n`); };

export function openService(c: Config, o: { pool?: number; log?: Service['app']['log']; now?: () => number } = {}): Service {
  const provider = c.ai.enabled ? new ClaudeProvider({ model: c.ai.model, apiKey: c.ai.apiKey, baseURL: c.ai.baseUrl || undefined }) : null;
  return {
    app: { db: openDb(c.databaseUrl, c.schema, o.pool ?? 5), vault: new Vault(c.sessionSecret), baseUrl: c.baseUrl, now: o.now ?? Date.now, aiEnabled: !!provider, log: o.log ?? logger },
    contracts: new Contracts(c.baseUrl), provider, checkOutput: !c.production,
  };
}
