import type { Locale } from './elements.ts';

export type Code = 'CONFLICT' | 'FORBIDDEN' | 'INVALID_INTENT' | 'INSUFFICIENT_RESOURCE' | 'RATE_LIMIT' | 'BUDGET_EXHAUSTED' | 'NOT_FOUND' | 'EXPIRED' | 'AUTH_REQUIRED' | 'INTERNAL';
/** Every refusal says what happened and what to do next. None of them reveals whether a private thing exists. */
const REASONS = {
  invalid: ['INVALID_INTENT', '这个请求不符合要求：{detail}', 'That request is not valid: {detail}'],
  no_world: ['AUTH_REQUIRED', '你还没有星球。先调用 join_world。', 'You have no planet yet. Call join_world first.'],
  need_account: ['AUTH_REQUIRED', '这一步需要先登录。', 'Sign in to do this.'],
  key_expired: ['AUTH_REQUIRED', '这把钥匙已经失效。', 'This key is no longer valid.'],
  scope: ['FORBIDDEN', '当前授权不包含这项权限：{scope}', 'This authorization is missing the scope: {scope}'],
  not_yours: ['FORBIDDEN', '这不是你的星球，你只能看，不能改。', 'This is not your planet. You may look, not touch.'],
  not_found: ['NOT_FOUND', '没有找到，或者它已经不在了。', 'Not found, or no longer here.'],
  stale: ['CONFLICT', '星球刚刚变了（现在是第 {v} 版）。看一眼再决定。', 'The planet just changed (now version {v}). Look again, then decide.'],
  epoch: ['CONFLICT', '控制权已经换手，这个动作没有执行。', 'Control has changed hands, so this was not carried out.'],
  hosted: ['CONFLICT', '星球正在托管中。先接管，再亲自动手。', 'This planet is on autopilot. Take over first.'],
  idem: ['CONFLICT', '同一个请求编号被用在了不同的内容上。', 'This idempotency key was already used for something else.'],
  gone_unit: ['INSUFFICIENT_RESOURCE', '这份原质不在你手里，或者已经用掉了。', 'You do not hold that essence, or it has been spent.'],
  same_unit: ['INVALID_INTENT', '同一份原质只能放进去一次。', 'Each essence can only be used once.'],
  tired: ['INSUFFICIENT_RESOURCE', '能量不够：需要 {need}，还有 {have}。{s} 秒后恢复一点。', 'Not enough energy: {need} needed, {have} left. One more in {s}s.'],
  spent: ['INSUFFICIENT_RESOURCE', '这场挑战的行动次数用完了。', 'No moves left in this challenge.'],
  bag_full: ['CONFLICT', '口袋满了（{n} 份）。先创造或进化。', 'Your pocket is full ({n}). Create or evolve first.'],
  settling: ['RATE_LIMIT', '刚诞生的生命还在落脚，{s} 秒后再来。', 'The last birth is still settling. Try again in {s}s.'],
  no_region: ['INVALID_INTENT', '这颗星球上没有这个地方。', 'There is no such place on this planet.'],
  no_life: ['NOT_FOUND', '没有找到这个生命。', 'That life was not found.'],
  asleep: ['CONFLICT', '它正在天上做梦，先让别的生命腾出位置。', 'It is dreaming in the sky for now.'],
  clash: ['INVALID_INTENT', '{e}和它相克，它吸收不了。换一种原质。', 'It cannot take in {e}: the two clash. Try another essence.'],
  grown: ['CONFLICT', '它已经长成最终的样子了。', 'It has reached its final stage.'],
  words: ['INVALID_INTENT', '这段话不能这样写：请不要包含链接、联系方式或伤人的词。', 'Please leave out links, contact details and hurtful words.'],
  wish_true: ['INVALID_INTENT', '这个心愿现在就已经成真了，换一个还没发生的。', 'That wish is already true. Ask for something that has not happened.'],
  sky_full: ['CONFLICT', '天上已经有 {n} 件事在发生。', 'The sky already holds {n} events.'],
  nobody_free: ['CONFLICT', '这里现在没有醒着的生命可以参加，先创造一个。', 'No creature here is awake to take part yet. Create one first.'],
  resting: ['CONFLICT', '它刚产过卵，还要休息 {m} 分钟。', 'It laid an egg recently and rests for {m} more min.'],
  eggs_full: ['CONFLICT', '同时最多送出 {n} 枚卵。收回一枚，或等人孵化。', '{n} eggs at a time. Take one back, or wait for one to hatch.'],
  object_egg: ['INVALID_INTENT', '只有生命能产卵。', 'Only living things lay eggs.'],
  egg_gone: ['EXPIRED', '这枚卵已经孵化、过期或被收回了。', 'This egg has hatched, expired or been taken back.'],
  egg_raced: ['CONFLICT', '别人先一步孵化了它。', 'Someone else hatched it first.'],
  own_egg: ['CONFLICT', '这是你自己送出的卵，把它交给别人吧。', 'This is your own egg. Give it to someone else.'],
  self: ['INVALID_INTENT', '对方就是你自己的星球。', 'That is your own planet.'],
  closed: ['FORBIDDEN', '那颗星球不接待来客。', 'That planet is not receiving visitors.'],
  offers_full: ['CONFLICT', '同时最多 {n} 个等待中的提议。', 'At most {n} open proposals at a time.'],
  offer_gone: ['EXPIRED', '这个提议已经过期或被处理过了。', 'This proposal has expired or was already answered.'],
  offer_broken: ['CONFLICT', '其中一份原质已经不在了，交换没有发生。', 'One of the essences is gone, so nothing was exchanged.'],
  not_you: ['FORBIDDEN', '这个提议不是给你的。', 'This proposal was not made to you.'],
  arena_only: ['INVALID_INTENT', '在挑战场里只能探索、创造和进化。', 'In an arena you can only discover, create and evolve.'],
  arena_over: ['EXPIRED', '这场挑战已经结束。', 'This challenge is over.'],
  played: ['CONFLICT', '今天的挑战你已经完成过了。', 'You have already played this challenge.'],
  ai_off: ['FORBIDDEN', '模型托管还没有开放。可以用免费的规则托管。', 'Model hosting is not open. The free rules can look after your planet.'],
  no_budget: ['BUDGET_EXHAUSTED', '先设定一个大于零的预算上限。', 'Set a budget above zero first.'],
  cursor: ['EXPIRED', '离开太久了，请重新观察星球。', 'You were away a while. Observe the planet again.'],
  too_fast: ['RATE_LIMIT', '慢一点，{s} 秒后再试。', 'A little slower. Try again in {s}s.'],
  claim_invalid: ['FORBIDDEN', '认领码无效或已过期。', 'The claim code is invalid or expired.'],
  has_world: ['CONFLICT', '这个账号已经有一颗星球了。', 'This account already has a planet.'],
  internal: ['INTERNAL', '出了点问题，你的星球没有受影响。稍后再试。', 'Something went wrong. Your planet is unharmed. Try again shortly.'],
} as const satisfies Record<string, readonly [Code, string, string]>;
export type Reason = keyof typeof REASONS;
/** Worth trying again after a fresh look or a short wait. Everything else needs a different decision. */
const RETRYABLE = new Set<Reason>(['stale', 'settling', 'too_fast', 'internal', 'tired', 'resting', 'asleep']);

export class Refusal extends Error {
  readonly reason: Reason; readonly params: Record<string, string | number>; at: { world_version?: number; control_epoch?: number; changed?: string[] } = {};
  constructor(reason: Reason, params: Record<string, string | number> = {}) { super(reason); this.reason = reason; this.params = params; }
  get code(): Code { return REASONS[this.reason][0]; }
  envelope(l: Locale) {
    const text = REASONS[this.reason][l === 'zh' ? 1 : 2].replace(/\{(\w+)\}/g, (_, k) => String(this.params[k] ?? ''));
    return { status: 'error' as const, error: { code: this.code, reason: this.reason, message: text.slice(0, 300), retryable: RETRYABLE.has(this.reason), ...(this.code === 'RATE_LIMIT' || this.reason === 'tired' ? { retry_after_s: Number(this.params.s ?? 1) } : {}), ...this.at } };
  }
}
export const refuse = (reason: Reason, params?: Record<string, string | number>): never => { throw new Refusal(reason, params); };
