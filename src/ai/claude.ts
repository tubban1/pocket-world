import Anthropic from '@anthropic-ai/sdk';
import { INTENT_SCHEMA, SYSTEM, type Observation, type Price, type Provider, type ProviderResult } from './provider.ts';

/** USD per million tokens equals micro-USD per token. Update the version whenever a price changes. */
const PRICES: Record<string, Price> = {
  'claude-opus-5-6': { version: '2026-12-10', input: 4, output: 20 },
  'claude-sonnet-5-6': { version: '2026-12-10', input: 2, output: 10 },
  'claude-haiku-5-5': { version: '2026-12-10', input: 0.1, output: 0.5 },
};
export class ClaudeProvider implements Provider {
  readonly model: string; readonly price: Price; readonly maxInputTokens = 16_000; readonly maxOutputTokens = 4_000;
  private client: Anthropic;
  constructor(o: { model?: string; apiKey: string; baseURL?: string }) {
    this.model = o.model || 'claude-opus-5-6';
    const price = PRICES[this.model];
    if (!price) throw new Error(`No price entry for AI_MODEL=${this.model}; a hard budget needs one`);
    this.price = price;
    // No automatic retries: a repeated call would be billed again outside the reservation.
    this.client = new Anthropic({ apiKey: o.apiKey, ...(o.baseURL ? { baseURL: o.baseURL } : {}), maxRetries: 0, timeout: 25_000 });
  }
  async propose(o: Observation, signal: AbortSignal): Promise<ProviderResult> {
    const input = JSON.stringify(o);
    if (input.length > this.maxInputTokens * 2.5) return { ok: false, reason: 'input_too_large', usage: { input_tokens: 0, output_tokens: 0 }, request_id: null };
    try {
      const r = await this.client.messages.create({
        model: this.model, max_tokens: this.maxOutputTokens, system: SYSTEM,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: INTENT_SCHEMA as unknown as Record<string, unknown> } },
        messages: [{ role: 'user', content: input }],
      }, { signal });
      const usage = { input_tokens: r.usage.input_tokens + (r.usage.cache_creation_input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0), output_tokens: r.usage.output_tokens };
      const request_id = r._request_id ?? r.id;
      // Refusal, truncation and schema failure are normal: the free autopilot takes this turn instead.
      if (r.stop_reason !== 'end_turn') return { ok: false, reason: r.stop_reason ?? 'unknown_stop', usage, request_id };
      const text = r.content.find((b) => b.type === 'text');
      try { const o = JSON.parse(text?.text ?? ''); return { ok: true, intent: { tool: o.tool, arguments: JSON.parse(o.arguments_json), reason: String(o.reason).slice(0, 160) }, usage, request_id }; } catch { return { ok: false, reason: 'bad_json', usage, request_id }; }
    } catch (e) {
      if (e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.APIUserAbortError) return { ok: false, reason: 'connection', usage: null, request_id: null };
      if (e instanceof Anthropic.APIError) return { ok: false, reason: `http_${e.status}`, usage: (e.status ?? 500) < 500 ? { input_tokens: 0, output_tokens: 0 } : null, request_id: e.requestID ?? null };
      throw e;
    }
  }
}
