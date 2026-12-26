import type { AppearanceId, ChoiceId, EndingId, ItemId, LocationId, NpcRole, OutcomeCode, SpotId, TemplateId, Trait } from '../domain/types.ts';

export type DiaryKind =
  | 'arrived' | 'gathered' | 'crafted' | 'rested' | 'chatted' | 'gift_sent' | 'gift_got' | 'story_started'
  | 'story_joined' | 'friend_joined' | 'story_chose' | 'story_ended' | 'story_expired' | 'story_echoed' | 'took_over' | 'handed_over' | 'befriended';

export interface Pack {
  town: string; tagline: string; someone: string; echoOf: string;
  loc: Record<LocationId, string>;
  npc: Record<NpcRole, { name: string; job: string; bio: string }>;
  species: Record<AppearanceId, string>;
  trait: Record<Trait, { name: string; desc: string }>;
  item: Record<ItemId, { name: string; desc: string }>;
  tpl: Record<TemplateId, { title: string; hooks: string[]; slots: Record<string, { name: string; ask: string; clues: string[] }> }>;
  choice: Record<ChoiceId, { label: string; desc: string; did: string }>;
  outcome: Record<OutcomeCode, string>;
  ending: Record<EndingId, { title: string; text: string }>;
  spot: Record<SpotId, string>;
  greet: Record<NpcRole, [string[], string[], string[]]>;
  gossip: Record<OutcomeCode, string>;
  diary: Record<DiaryKind, string[] | Record<Trait, string[]>>;
  nicknames: string[];
}
