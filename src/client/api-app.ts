import { signal } from '@preact/signals';
import { App } from '@modelcontextprotocol/ext-apps/app-with-deps';
import type { Locale } from '../world/elements.ts';
import { Unreachable, send, unwrap, type Me, type Transport } from './api.ts';

export interface Door extends Transport { app: App; readonly canGrow: boolean; grow(): Promise<void>; tell(text: string, data: Record<string, unknown>): void; /** What the tool call that opened this frame returned. */ opened: any }
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const nobody = (origin: string): Me => ({ signed_in: false, guest: false, world_id: null, saved: false, showcase: null, mcp_url: `${origin}/mcp`, features: { login: true, ai: false } });

/**
 * The door for AI clients. When the conversation's own agent already looks after a planet, the frame acts on that same planet
 * through the host. Otherwise a visitor plays straight from here: a random secret, held only in this page's memory, goes to our
 * server in a header. It never passes through the conversation, the host's saved view state or any URL.
 */
export async function appTransport(origin: string): Promise<Door> {
  const app = new App({ name: 'pocket-world', title: 'Pocket World', version: '0.4.0' }, { availableDisplayModes: ['inline', 'fullscreen'] }, { autoResize: false });
  let secret = '', first: (e: any) => void = () => {}, host: string | null = null; const opening = new Promise<any>((ok) => { first = ok; });
  app.ontoolresult = (r) => first(r.structuredContent ?? null); app.ontoolcancelled = () => first(null); await app.connect();
  const context = app.getHostContext(), lang = String(context?.locale ?? navigator.language), locale: Locale = /^zh/i.test(lang) ? 'zh' : 'en', room = context?.containerDimensions as { height?: number; maxHeight?: number } | undefined;
  for (const [k, v] of Object.entries(context?.safeAreaInsets ?? {})) document.documentElement.style.setProperty(`--safe-${k}`, `${v}px`);
  const full = () => app.getHostContext()?.displayMode === 'fullscreen', height = () => (full() ? undefined : Math.min(640, room?.height ?? room?.maxHeight ?? 640)), fit = () => { const h = height(); document.documentElement.style.height = h ? `${h}px` : '100%'; if (h) void app.sendSizeChanged({ height: h }); }; fit();
  const grows = () => !full() && !!app.getHostContext()?.availableDisplayModes?.includes('fullscreen'), may = signal(grows()); app.onhostcontextchanged = () => { may.value = grows(); fit(); };
  const direct = (path: string, body?: unknown) => send(origin + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'x-pocket-locale': t.locale, ...(secret ? { 'x-pocket-guest': secret } : {}) }, credentials: 'omit', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const viaHost = async (name: string, input: Record<string, unknown>) => { let r; try { r = await app.callServerTool({ name, arguments: input }); } catch { throw new Unreachable(); } return unwrap(r.structuredContent); };
  const t: Door = {
    app, kind: 'app', origin, locale, get canGrow() { return may.value; }, opened: null, agentKey: null, grow: async () => { await app.requestDisplayMode({ mode: 'fullscreen' }).catch(() => {}); may.value = grows(); },
    async tool(name, input) {
      if (host) return viaHost(name, input);
      // A frame that may not reach our server can still look around through its host, but it keeps no private identity there.
      try { return await direct(`/api/tools/${name}`, input); } catch (e) { if (!(e instanceof Unreachable) || secret) throw e; return viaHost(name, input); }
    },
    async me() { if (host) return { ...nobody(origin), world_id: host }; try { return await direct('/api/me'); } catch (e) { if (secret) throw e; return nobody(origin); } },
    async prepare() { if (!host && !secret) secret = b64(crypto.getRandomValues(new Uint8Array(32))); },
    track: (type) => { if (!host) void direct('/api/track', { type }).catch(() => {}); }, open: (url) => { void app.openLink({ url }).catch(() => {}); }, replay: (id) => direct(`/api/replay/${id}`),
    tell(text, data) { if (app.getHostCapabilities()?.updateModelContext) void app.updateModelContext({ content: [{ type: 'text', text }], structuredContent: data }).catch(() => {}); },
  };
  const e = await Promise.race([opening, new Promise<null>((ok) => setTimeout(() => ok(null), 4000))]), d = e?.status === 'ok' ? e.data ?? e : null; t.opened = d;
  if (d?.owner && d.planet?.world_id && app.getHostCapabilities()?.serverTools) host = d.planet.world_id;
  return t;
}
