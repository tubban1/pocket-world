import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import spec from '../../spec/mcp-tools.json' with { type: 'json' };

export interface ToolSpec {
  name: string; title: string; description: string; inputSchema: any; outputSchema: any;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
  securitySchemes: Array<{ type: 'noauth' } | { type: 'oauth2'; scopes: string[] }>; ui?: { resourceUri: string };
}
export const CONTRACT_VERSION = spec.version;
const PROD = '^https://pocket\\\\.world2\\\\.co/';

/** The advertised schemas are the contract file itself; only the public URL prefix follows this deployment. */
export class Contracts {
  readonly tools: ToolSpec[]; private byName: Map<string, ToolSpec>; private ajv: Ajv2020; private cache = new Map<string, ValidateFunction>();
  constructor(baseUrl: string, from: { tools: unknown[] } = spec) {
    const prefix = JSON.stringify(`^${baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`).slice(1, -1);
    this.tools = JSON.parse(JSON.stringify(from.tools).replaceAll(PROD, () => prefix));
    this.byName = new Map(this.tools.map((t) => [t.name, t]));
    this.ajv = new Ajv2020({ allErrors: false, strict: false });
    ((addFormatsModule as any).default ?? addFormatsModule)(this.ajv);
  }
  get(name: string) { return this.byName.get(name); }
  private check(kind: 'in' | 'out', t: ToolSpec) {
    const key = `${kind}:${t.name}`;
    return this.cache.get(key) ?? this.cache.set(key, this.ajv.compile(kind === 'in' ? t.inputSchema : t.outputSchema)).get(key)!;
  }
  inputError(t: ToolSpec, value: unknown): string | null {
    const v = this.check('in', t);
    if (v(value)) return null;
    const e = v.errors?.[0];
    return `${e?.instancePath.slice(1) || (e?.params as any)?.missingProperty || (e?.params as any)?.additionalProperty || 'input'} ${e?.message ?? ''}${Array.isArray((e?.params as any)?.allowedValues) ? `: ${(e!.params as any).allowedValues.join(', ')}` : ''}`.trim().slice(0, 260);
  }
  outputError(t: ToolSpec, value: unknown): string | null {
    const v = this.check('out', t);
    return v(value) ? null : JSON.stringify(v.errors?.slice(0, 4).map((e) => [e.instancePath, e.message, e.params]));
  }
}
