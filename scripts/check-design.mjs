/** Contract and repository consistency. It starts nothing; `npm test` covers behaviour. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { strict as assert } from 'node:assert';
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/^\uFEFF/, ''), has = (f) => existsSync(new URL(`../${f}`, import.meta.url));
const manifest = JSON.parse(read('spec/mcp-tools.json')), names = new Set();
const pkg = JSON.parse(read('package.json')); assert.equal(manifest.version, pkg.version);
// These lead to one end state, so a repeat has nothing left to do; every other write needs a key.
const ONCE = ['join_world', 'finish_challenge', 'stop_hosting', 'claim_world', 'delete_world'];
for (const t of manifest.tools) {
  assert.match(t.name, /^[a-z][a-z0-9_]+$/); assert.ok(!names.has(t.name), t.name); names.add(t.name);
  for (const schema of [t.inputSchema, t.outputSchema]) assert.equal(schema.type, 'object');
  assert.equal(t.inputSchema.additionalProperties, false);
  for (const k of t.inputSchema.required ?? []) assert.ok(k in t.inputSchema.properties, `${t.name}: ${k}`);
  assert.equal(t.outputSchema.oneOf.length, 2); assert.ok(t.securitySchemes.length > 0);
  if (!t.annotations.readOnlyHint) assert.equal((t.inputSchema.required ?? []).includes('idempotency_key'), !ONCE.includes(t.name), t.name);
  for (const secret of ['guest_access_token', 'claim_code']) assert.ok(!JSON.stringify(t.outputSchema).includes(secret), `${t.name}: ${secret}`);
  if (t.ui) assert.equal(t.ui.resourceUri, 'ui://pocket-world/planet.html');
}
const doc = read('docs/18-v04-architecture.md'); for (const n of names) assert.ok(doc.includes(n), `${n} missing from docs/18`);
// Every relative link in the documents leads somewhere.
const docs = ['README.md', 'INFRA_REQUESTS.md', 'spec/README.md', 'evidence/README.md', ...readdirSync(new URL('../docs', import.meta.url)).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)]; let links = 0;
for (const f of docs) for (const [, to] of read(f).matchAll(/\]\((?!https?:|#)([^)#]+)/g)) { links++; assert.ok(has(f.includes('/') ? `${f.split('/')[0]}/${to}` : to), `${f} → ${to}`); }
// What gets published is an allow-list, and secrets stay out of Git.
assert.equal(JSON.parse(read('vercel.json')).buildCommand, 'npm run build:vercel'); assert.match(read('.gitignore'), /^\.env\.\*$/m); assert.match(read('.env.example'), /^AI_ENABLED=false$/m);
for (const line of read('.env.example').split('\n')) if (/^(DATABASE_URL|DATABASE_URL_UNPOOLED|SESSION_SECRET|AI_API_KEY|CRON_SECRET|OIDC_CLIENT_SECRET)=/.test(line)) assert.match(line, /=$/, line.split('=')[0]);
console.log(`CHECK PASS: ${names.size} tools, documentation coverage, ${links} links, publishing allow-list, empty secrets in the template.`);
