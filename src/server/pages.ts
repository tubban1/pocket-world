import type { Locale } from '../world/elements.ts';
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const STYLE = `:root{color-scheme:light dark;--paper:#f6f2e8;--ink:#243b34;--soft:#5b6b62;--moss:#486b52;--card:#fffdf7;--line:#e2dac6}
@media (prefers-color-scheme:dark){:root{--paper:#1d2a35;--ink:#f3ead7;--soft:#b6bfb8;--moss:#9dbb97;--card:#26343f;--line:#3a4a55}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--paper);color:var(--ink);font:17px/1.6 "Noto Serif SC","Songti SC",Georgia,serif;padding:24px}
main{max-width:30rem;width:100%;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:32px 28px}h1{font-size:1.5rem;line-height:1.3;margin:0 0 12px;text-wrap:balance}.soft{color:var(--soft);font-size:.95rem}
ul{padding-left:1.2em}.row{display:flex;gap:12px;margin-top:20px}button,.button{font:inherit;min-height:48px;padding:10px 22px;border-radius:24px;border:1px solid var(--line);background:transparent;color:inherit;cursor:pointer;text-decoration:none;display:inline-block}.primary{background:var(--moss);color:var(--card);border-color:transparent}
button:focus-visible,.button:focus-visible{outline:3px solid #d6a55b;outline-offset:2px}`;
/** Small server-rendered pages for sign-in, consent and errors. `title` and `body` pass through esc() at the call site where they hold outside text. */
export const page = (l: Locale, o: { title: string; body: string; formAction?: string }) =>
  `<!doctype html><html lang="${l === 'zh' ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(o.title)}</title><style>${STYLE}</style></head><body><main><h1>${esc(o.title)}</h1>${o.body}</main></body></html>`;
