/** Deliberately small and strict: preset phrases are the main way to talk. */
const CONTACT = /(https?:|www\.|[\w.+-]+@[\w-]+\.\w|\b\w+\.(com|cn|net|org|io|co|me|xyz|top)\b|(?:\d[\s\-().]*){7,}|微信|加我|wechat|whatsapp|telegram|discord|\bqq\b)/i;
const HURTFUL = /(傻逼|操你|妈的|去死|婊|贱人|强奸|\bfuck|\bshit\b|\bcunt|\bbitch|\brape|\bnigg|\bfagg|\bkill yourself|\bkys\b)/i;
const FULL: Record<string, string> = { ',': '，', '!': '！', '?': '？', ':': '：', ';': '；' };
/** One shape for text that looks the same, so nothing slips past a comparison. Punctuation between Chinese characters goes back to its own width. */
export const clean = (s: string) => s.normalize('NFKC').replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/(?<=\p{Script=Han})[,!?:;](?=\p{Script=Han}|$)/gu, (x) => FULL[x]);
export function acceptable(raw: string, max: number): string | null {
  const s = clean(raw);
  return s && [...s].length <= max && !CONTACT.test(s) && !HURTFUL.test(s) && !/[<>]/.test(s) ? s : null;
}
