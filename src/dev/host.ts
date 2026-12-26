import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
/**
 * A small MCP Apps host for tests: a real MCP client, the official app-bridge, a sandboxed frame with an opaque origin and
 * the CSP our resource asks for. `?tool=…&args=…&block=1&lang=zh&max=600`. It shows protocol conformance, not ChatGPT itself.
 */
const q = new URLSearchParams(location.search), log = (k: string, v: unknown) => { document.getElementById('log')!.textContent += `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}\n`; (window as any).events.push([k, v]); }; (window as any).events = [];
const headers = q.get('bearer') ? { authorization: `Bearer ${q.get('bearer')}` } : undefined;
const client = new Client({ name: 'reference-host', version: '1.0.0' }, { capabilities: {} }); await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', q.get('server') ?? location.origin), { requestInit: { headers } } as any));
const tools = (await client.listTools()).tools, name = q.get('tool') ?? 'open_world', tool = tools.find((t) => t.name === name)!, uri = (tool._meta as any).ui.resourceUri as string, args = JSON.parse(q.get('args') ?? '{}'); log('tool', `${name} → ${uri}`);
const doc = (await client.readResource({ uri })).contents[0] as any, csp = doc._meta.ui.csp, block = q.has('block');
const policy = `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' ${csp.resourceDomains.join(' ')}; img-src data: blob: ${csp.resourceDomains.join(' ')}; font-src ${csp.resourceDomains.join(' ')}; connect-src ${block ? "'none'" : csp.connectDomains.join(' ')}`;
const frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.style.height = '300px'; document.getElementById('view')!.append(frame);
const bridge = new AppBridge(client as any, { name: 'reference-host', version: '1.0.0' }, { openLinks: {}, serverTools: {}, updateModelContext: { text: {}, structuredContent: {} } } as any, { hostContext: { theme: 'light', locale: q.get('lang') ?? 'zh-CN', displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'], containerDimensions: { maxHeight: Number(q.get('max') ?? 620) } } as any });
bridge.oninitialized = async () => { log('initialized', true); await bridge.sendToolInput({ arguments: args }); const r = await client.callTool({ name, arguments: args }); await bridge.sendToolResult(r as any); log('result', (r.structuredContent as any)?.status); };
bridge.onsizechange = ({ height }) => { if (height) frame.style.height = `${height}px`; }; bridge.onopenlink = async ({ url }) => { log('openLink', url); return {}; };
bridge.onrequestdisplaymode = async ({ mode }) => { frame.classList.toggle('full', mode === 'fullscreen'); bridge.setHostContext({ ...(bridge as any)._hostContext, displayMode: mode }); return { mode }; }; bridge.onupdatemodelcontext = async (p) => { log('modelContext', p); return {}; };
await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!)); frame.srcdoc = doc.text.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`);
