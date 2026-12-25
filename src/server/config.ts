export interface Config {
  databaseUrl: string; schema: string; baseUrl: string; sessionSecret: string; production: boolean; port: number; hosts: string[]; origins: string[];
  ai: { enabled: boolean; model: string; apiKey: string; baseUrl: string };
  oidc: { issuer: string; clientId: string; clientSecret: string } | null; cronSecret: string; trustProxy: boolean; release: string;
}
export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const need = (k: string) => env[k] || (() => { throw new Error(`Missing environment variable ${k}`); })();
  // A Vercel preview has a new address for every deployment, so there the platform's own names stand in and count as this site.
  const vercel = [env.VERCEL_BRANCH_URL, env.VERCEL_URL].filter((x): x is string => !!x), preview = env.VERCEL_ENV === 'preview' && vercel[0];
  const baseUrl = (env.APP_BASE_URL || (preview ? `https://${preview}` : need('APP_BASE_URL'))).replace(/\/+$/, ''), production = env.APP_ENV === 'production' || env.VERCEL_ENV === 'production';
  if (production && !baseUrl.startsWith('https://')) throw new Error('APP_BASE_URL must use https in production');
  const sessionSecret = need('SESSION_SECRET');
  if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  const enabled = env.AI_ENABLED === 'true';
  if (enabled && !env.AI_API_KEY) throw new Error('AI_ENABLED=true needs AI_API_KEY');
  return {
    databaseUrl: need('DATABASE_URL'), schema: env.DB_SCHEMA || 'pocket', baseUrl, sessionSecret, production, port: Number(env.PORT || 3000),
    hosts: [new URL(baseUrl).host, ...vercel], origins: [new URL(baseUrl).origin, ...vercel.map((h) => `https://${h}`)],
    ai: { enabled, model: env.AI_MODEL || '', apiKey: env.AI_API_KEY || '', baseUrl: env.AI_BASE_URL || '' },
    oidc: env.OIDC_ISSUER && env.OIDC_CLIENT_ID ? { issuer: env.OIDC_ISSUER.replace(/\/+$/, ''), clientId: env.OIDC_CLIENT_ID, clientSecret: env.OIDC_CLIENT_SECRET || '' } : null,
    cronSecret: env.CRON_SECRET || '', trustProxy: !!env.VERCEL || env.TRUST_PROXY === 'true', release: (env.VERCEL_GIT_COMMIT_SHA || env.RELEASE || 'dev').slice(0, 12),
  };
}
