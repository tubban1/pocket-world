import {readFileSync, existsSync} from 'node:fs';
import {strict as assert} from 'node:assert';
const manifest=JSON.parse(readFileSync(new URL('../spec/mcp-tools.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
assert.equal(manifest.status,'DESIGN_NOT_IMPLEMENTED');
const names=new Set();
for (const t of manifest.tools) {
 assert.match(t.name,/^[a-z][a-z0-9_]+$/); assert.ok(!names.has(t.name),t.name); names.add(t.name);
 for(const schema of [t.inputSchema,t.outputSchema]) assert.equal(schema.type,'object');
 assert.equal(t.inputSchema.additionalProperties,false);
 for(const k of t.inputSchema.required) assert.ok(k in t.inputSchema.properties,t.name+': '+k);
 assert.ok(t.outputSchema.oneOf.length===2);
 assert.ok(t.securitySchemes.length>0);
 if (!t.annotations.readOnlyHint) assert.ok(t.inputSchema.required.includes('idempotency_key'),t.name);
 assert.ok(!JSON.stringify(t.outputSchema).includes('guest_access_token'),t.name);
 assert.ok(!JSON.stringify(t.outputSchema).includes('claim_code'),t.name);
 if(t.ui) assert.equal(t.ui.resourceUri,'ui://pocket-world/town.html');
}
assert.equal(names.size,29);
const doc=readFileSync(new URL('../docs/06-mcp-specification.md',import.meta.url),'utf8');
for(const name of names) assert.ok(doc.includes(name),name+' missing from docs');
for(const f of ['README.md','docs/15-technical-validation.md','spec/README.md','public/index.html','vercel.json']) assert.ok(existsSync(new URL('../'+f,import.meta.url)),f);
const cfg=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
assert.equal(cfg.outputDirectory,'public');
console.log('DESIGN CHECK PASS: '+names.size+' unique tools, root schemas, auth declarations, write idempotency, documentation links, public output boundary. No live service asserted.');
