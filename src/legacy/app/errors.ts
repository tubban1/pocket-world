import type { Locale } from '../domain/types.ts';

export type ErrorCode =
  | 'invalid_input' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'idempotency_conflict' | 'expired' | 'full'
  | 'rate_limited' | 'budget_exhausted' | 'cursor_expired' | 'mode_conflict' | 'resource_unavailable' | 'moderation_rejected'
  | 'internal' | 'unsupported_host';

/** Every refusal says what happened and what to do next. Reasons never reveal whether a private entity exists. */
const REASONS = {
  invalid_input: ['invalid_input', '参数不符合要求：{detail}', 'That input is not valid: {detail}'],
  no_identity: ['unauthorized', '还没有角色。先创建一个，再来行动。', 'You do not have a character here yet. Create one first.'],
  need_account: ['unauthorized', '这一步需要先登录并保存角色。', 'Sign in and save your character to do this.'],
  scope: ['forbidden', '当前授权不包含这项权限：{scope}', 'This authorization is missing the scope: {scope}'],
  not_yours: ['not_found', '没有找到你的这个角色。', 'That character was not found among yours.'],
  not_found: ['not_found', '没有找到，或者它已经不在了。', 'Not found, or no longer here.'],
  guest_expired: ['expired', '访客身份已经到期。', 'This guest pass has expired.'],
  stale: ['conflict', '刚刚发生了变化，请看一眼最新状态再决定。', 'Something just changed. Look again, then decide.'],
  epoch: ['mode_conflict', '控制权已经换手，这个动作没有执行。', 'Control has changed hands, so this action was not carried out.'],
  autopilot: ['mode_conflict', '角色正在托管中。先接管，再亲自行动。', 'The character is on autopilot. Take over first.'],
  idem: ['idempotency_conflict', '同一个请求编号被用在了不同的内容上。', 'This idempotency key was already used for a different request.'],
  busy: ['conflict', '正忙着，等手上的事做完，或先停下来。', 'Busy right now. Wait, or stop the current activity first.'],
  same_place: ['conflict', '已经在这里了。', 'Already here.'],
  tired: ['resource_unavailable', '太累了，走不动。在原地等一等，或去小屋坡、咖啡馆歇歇。', 'Too tired. Wait here a little, or rest at the cottage or café.'],
  no_rest: ['resource_unavailable', '这里没有地方休息。去小屋坡或咖啡馆。', 'There is nowhere to rest here. Try the cottage or café.'],
  rested: ['conflict', '精神正好，不用休息。', 'Fully rested already.'],
  nothing_to_cancel: ['conflict', '现在没有正在进行的事。', 'Nothing is in progress.'],
  nothing_here: ['resource_unavailable', '这里找不到它。', 'You cannot find that here.'],
  cooldown: ['resource_unavailable', '刚采过这里，给它一点时间。还要 {s} 秒。', 'Give this place a moment to recover: {s}s.'],
  bag_full: ['resource_unavailable', '背包满了。', 'The bag is full.'],
  no_materials: ['resource_unavailable', '材料不够：需要一份木料和一份芦苇。', 'You need one timber and one bundle of reeds.'],
  no_recipe: ['invalid_input', '没有这个做法。', 'There is no such recipe.'],
  far: ['resource_unavailable', '对方不在这里。', 'They are not here.'],
  blocked: ['forbidden', '现在没法和对方互动。', 'You cannot interact with them right now.'],
  words: ['moderation_rejected', '这句话不能这样说：请不要包含链接、联系方式或伤人的词。', 'Please leave out links, contact details and hurtful words.'],
  strangers: ['moderation_rejected', '你们还不熟，先用问候语打个招呼。一起完成一个故事后就能自由聊天。', 'You have not met yet. Use a greeting for now; finish a story together to chat freely.'],
  no_item: ['resource_unavailable', '你没有这件东西。', 'You do not have that.'],
  gift_open: ['conflict', '你已经递出一份礼物，等对方回应。', 'You already have a gift waiting for an answer.'],
  gift_over: ['expired', '这份礼物已经收回了。', 'This gift is no longer on offer.'],
  gift_gone: ['resource_unavailable', '对方已经没有这件东西，或你的背包放不下。', 'They no longer have it, or your bag is full.'],
  in_story: ['conflict', '你正在另一个故事里。先完成或离开它。', 'You are already in a story. Finish or leave it first.'],
  wrong_place: ['resource_unavailable', '这个故事要在{loc}才能开始。', 'This story starts at {loc}.'],
  story_cooldown: ['resource_unavailable', '这个故事刚讲过，{m} 分钟后再来。也可以加入别人的。', 'You told this one recently. Try again in {m} min, or join someone else’s.'],
  story_over: ['expired', '这个故事已经结束了。', 'This story has already ended.'],
  story_full: ['full', '位置已经有人了。', 'That seat is taken.'],
  reserved: ['forbidden', '这个位置在等一位收到邀请的朋友。', 'This seat is being held for an invited friend.'],
  not_in_story: ['forbidden', '你不在这个故事里。', 'You are not part of this story.'],
  bad_choice: ['invalid_input', '这不是你这个位置的选项。', 'That choice does not belong to your seat.'],
  not_solo: ['conflict', '有人和你一起，等 TA 做完决定。', 'Someone is in this with you. Let them decide too.'],
  no_neighbor: ['resource_unavailable', '这位邻居正忙着别的故事。', 'That neighbour is busy with another story.'],
  too_many_invites: ['rate_limited', '同时最多三份邀请。先收回一份。', 'Three invitations at a time. Take one back first.'],
  invite_gone: ['expired', '这份邀请已经收回或过期。', 'This invitation was taken back or has expired.'],
  echo_unavailable: ['expired', '这个故事没有留下可以接续的回声。', 'This story left no echo to pick up.'],
  own_echo: ['conflict', '这是你自己的故事，换个朋友来走另一条路吧。', 'This is your own story. Let a friend take the other road.'],
  not_finished: ['conflict', '故事还没有结局，等结束后再分享。', 'The story has no ending yet. Share it once it ends.'],
  has_character: ['conflict', '你已经有一个角色了。', 'You already have a character.'],
  claim_invalid: ['forbidden', '认领码无效或已过期，请重新生成。', 'The claim code is invalid or expired. Create a new one.'],
  ai_off: ['resource_unavailable', '智能托管暂未开放，可以先用免费的自动生活。', 'AI autopilot is not available yet. The free autopilot works now.'],
  ai_budget: ['budget_exhausted', '先设定每日上限，才能开启智能托管。', 'Set a daily limit before turning on AI autopilot.'],
  cursor: ['cursor_expired', '离开太久了，正在重新同步。', 'You were away a while. Reload the snapshot.'],
  too_fast: ['rate_limited', '慢一点，{s} 秒后再试。', 'A little slower. Try again in {s}s.'],
  no_channel: ['unsupported_host', '这个客户端没有安全的访客通道。请在网页中加入：{url}', 'This client has no private guest channel. Join on the web: {url}'],
  internal: ['internal', '镇上的电路跳闸了，稍后再试。', 'A fuse blew in town. Try again shortly.'],
} as const satisfies Record<string, readonly [ErrorCode, string, string]>;
export type Reason = keyof typeof REASONS;
const RETRYABLE = new Set<ErrorCode>(['conflict', 'rate_limited', 'internal', 'cursor_expired']);

export class GameError extends Error {
  readonly reason: Reason; readonly params: Record<string, string | number>; readonly latest?: number;
  constructor(reason: Reason, params: Record<string, string | number> = {}, latest?: number) {
    super(reason); this.reason = reason; this.params = params; this.latest = latest;
  }
  get code(): ErrorCode { return REASONS[this.reason][0]; }
  envelope(locale: Locale) {
    const text = REASONS[this.reason][locale === 'zh' ? 1 : 2].replace(/\{(\w+)\}/g, (_, k) => String(this.params[k] ?? ''));
    return {
      status: 'error' as const,
      error: { code: this.code, message: text.slice(0, 256), retryable: RETRYABLE.has(this.code), ...(this.latest === undefined ? {} : { latest_version: this.latest }) },
    };
  }
}
export const fail = (reason: Reason, params?: Record<string, string | number>, latest?: number): never => { throw new GameError(reason, params, latest); };
