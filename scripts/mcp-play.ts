/** A plain MCP client for the command line, for letting any agent with a shell play. It adds nothing of its own.
 *    npx tsx scripts/mcp-play.ts <mcp url> <state file> list            what the server says about itself and its tools
 *    npx tsx scripts/mcp-play.ts <mcp url> <state file> <tool> '<json>'  one call; '-' reads the arguments from standard input
 *  The state file keeps the key the server hands to clients without a private channel, the way a chat client keeps a conversation. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
const [url, file, tool, raw = '{}'] = process.argv.slice(2); if (!tool) throw new Error('usage: mcp-play <url> <state file> <list | tool> [json]');
const state: { world_key?: string } = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}, c = new Client({ name: 'mcp-play', version: '1' }, { versionNegotiation: { mode: 'auto' } } as any); await c.connect(new StreamableHTTPClientTransport(new URL(url)));
if (tool === 'list') { console.log(`${c.getInstructions()}\n`); for (const t of (await c.listTools()).tools) { const p: any = t.inputSchema.properties ?? {}; delete p.world_key; console.log(`## ${t.name}\n${t.description}\nrequired: ${(t.inputSchema.required ?? []).join(', ') || 'nothing'}\narguments: ${JSON.stringify(p)}\n`); } }
else { const args = JSON.parse(raw === '-' ? readFileSync(0, 'utf8') : raw), known = (await c.listTools()).tools.find((t) => t.name === tool)?.inputSchema.properties ?? {}, r: any = await c.callTool({ name: tool, arguments: { ...args, ...(state.world_key && 'world_key' in known ? { world_key: state.world_key } : {}) } }), e = r.structuredContent; const key = e?.world_key ?? e?.data?.world_key; if (key) { state.world_key = key; writeFileSync(file, JSON.stringify(state)); } console.log(JSON.stringify(e ?? r.content, (k, v) => (k === 'world_key' ? '(kept in the state file)' : v), 1)); }
await c.close();
