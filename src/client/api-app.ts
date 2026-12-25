import { App } from '@modelcontextprotocol/ext-apps/app-with-deps';
import { Refusal, Unreachable, send, uuid, type Me, type Transport } from './api.ts';
import type { Locale } from '../domain/types.ts';

export interface Door extends Transport { app: App; canGrow: boolean; grow(): Promise<void>; tell(text: string, data: Record<string, unknown>): void; blocked: boolean; opened: { invite?: any; card?: any } | undefined; /** Sign in through the host and act as that account. */ connectAccount(): Promise<void> }
type Envelope = { status: 'ok'; data: any } | { status: 'error'; error: any };
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

/**
 * The door for AI clients. A visitor plays straight from this frame: a random secret made here, held only in this page's
 * memory, goes to our own server in a header. It never passes through the conversation, the host's saved view state
 * (which a shared conversation may show to others) or any URL. Someone signed in through the host acts through host tool calls.
 */
export async function appTransport(origin: string): Promise<Door> {
  const app = new App({ name: 'underlamp', title: 'Underlamp', version: '0.3.0' }, { availableDisplayModes: ['inline', 'fullscreen'] }, { autoResize: false });
  let secret = '', host = false, known: any[] = [], first: (e: Envelope | null) => void = () => {}; const opening = new Promise<Envelope | null>((ok) => { first = ok; });
  app.ontoolresult = (r) => first((r.structuredContent as Envelope | undefined) ?? null); app.ontoolcancelled = () => first(null); await app.connect();
  const context = app.getHostContext(), lang = String(context?.locale ?? navigator.language), locale: Locale = lang.toLowerCase().startsWith('zh') ? 'zh' : 'en', inset = context?.safeAreaInsets, room = context?.containerDimensions as { height?: number; maxHeight?: number } | undefined;
  if (inset) for (const [k, v] of Object.entries(inset)) document.documentElement.style.setProperty(`--safe-${k}`, `${v}px`);
  const height = () => (app.getHostContext()?.displayMode === 'fullscreen' ? undefined : Math.min(620, room?.height ?? room?.maxHeight ?? 620)), fit = () => { const h = height(); document.documentElement.style.height = h ? `${h}px` : '100%'; if (h) void app.sendSizeChanged({ height: h }); }; fit();
  app.onhostcontextchanged = () => { t.canGrow = grows(); fit(); }; const grows = () => app.getHostContext()?.displayMode !== 'fullscreen' && !!app.getHostContext()?.availableDisplayModes?.includes('fullscreen');

  const headers = () => ({ 'content-type': 'application/json', 'x-pocket-locale': t.locale, ...(secret ? { 'x-pocket-guest': secret } : {}) });
  const direct = (path: string, body?: unknown) => send(origin + path, { method: body === undefined ? 'GET' : 'POST', headers: headers(), credentials: 'omit', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const open_ = (e: Envelope | undefined) => { if (!e) throw new Unreachable(); if (e.status !== 'ok') throw new Refusal(e.error); return e.data; };
  const viaHost = async (name: string, input: Record<string, unknown>) => { let r; try { r = await app.callServerTool({ name, arguments: input }); } catch { throw new Unreachable(); } return open_(r.structuredContent as Envelope | undefined); };
  let failing = false;
  const t: Door = {
    app, kind: 'app', connectAccount: async () => { const l = await viaHost('list_my_characters', {}); host = true; secret = ''; known = l.characters.map((x: any) => ({ ...x, saved: true })); }, origin, locale, canGrow: grows(), blocked: false, opened: undefined, grow: async () => { await app.requestDisplayMode({ mode: 'fullscreen' }).catch(() => {}); t.canGrow = grows(); },
    async tool(name, input) {
      if (host) return viaHost(name, input);
      try { const d = await direct(`/api/tools/${name}`, input); failing = false; return d; } catch (e) {
        // A frame that may not reach our server can still look around through its host, but holds no private identity there.
        if (!(e instanceof Unreachable) || secret) throw e; const d = await viaHost(name, input); failing = true; t.blocked = true; return d;
      }
    },
    async me(): Promise<Me> {
      if (host) return { signed_in: true, guest: false, characters: known, features: { login: true, ai: false } };
      try { return await direct('/api/me'); } catch (e) { if (secret) throw e; t.blocked = true; return { signed_in: false, guest: false, characters: [], features: { login: true, ai: false } }; }
    },
    async prepare() { if (host || secret) return; if (failing) throw new Refusal({ code: 'no_private_channel', message: '', retryable: false }); secret = b64(crypto.getRandomValues(new Uint8Array(32))); },
    track: (type, event_id) => { if (!host) void direct('/api/track', { type, event_id }).catch(() => {}); }, open: (url) => { void app.openLink({ url }).catch(() => {}); },
    async save(c) {
      const code = await direct('/api/guest/claim-code', {}), d = await viaHost('claim_character', { character_id: code.character_id, claim_code: code.claim_code, expected_version: c.version, idempotency_key: uuid() }); host = true; secret = ''; known = [d.character]; return d;
    },
    tell(text, data) { if (app.getHostCapabilities()?.updateModelContext) void app.updateModelContext({ content: [{ type: 'text', text }], structuredContent: data }).catch(() => {}); },
  };
  const e = await Promise.race([opening, new Promise<null>((ok) => setTimeout(() => ok(null), 4000))]), d = e?.status === 'ok' ? e.data : null;
  if (d?.public_id && d.event?.hook) t.opened = { invite: d }; else if (d?.public_id && d.headline) t.opened = { card: d };
  const mine = d?.my_character ?? (d?.character?.inventory ? d.character : null) ?? d?.characters?.find?.((x: any) => x.inventory); if (mine && app.getHostCapabilities()?.serverTools) { host = true; known = [{ ...mine, saved: !mine.guest_expires_at }]; }
  return t;
}
