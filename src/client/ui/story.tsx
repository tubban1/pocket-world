import { useEffect, useState } from 'preact/hooks';
import { ALL_ENDINGS } from '../../domain/events.ts';
import type { ChoiceId, EndingId, TemplateId } from '../../domain/types.ts';
import { animal, list, locale, pack, say } from '../i18n.ts';
import * as S from '../store.ts';
import { Button, Face, Heading, Icon, Left, Seats, Tickets, copyText } from './bits.tsx';

const byId = (id: string | null) => S.people.value.find((p) => p.character_id === id) ?? (id === S.self.value?.character_id ? S.self.value : null);
const guest = (d: typeof S.draft.value) => ({ appearance_id: d.appearance_id, look_seed: d.look_seed, trait: d.trait, npc_role: null });

function You() {
  const d = S.draft.value, [edit, setEdit] = useState(false), c = S.self.value; if (c) return <div class="you"><Face p={c} /><div><b>{c.nickname}</b><small>{animal(c.appearance_id, c.trait)}</small></div></div>;
  return <div class="you"><Face p={guest(d)} /><div>{edit ? <input class="name" aria-label={say('name_label')} maxLength={12} value={d.nickname} autoFocus onInput={(e) => { S.draft.value = { ...S.draft.value, nickname: e.currentTarget.value }; }} onBlur={() => { if (!S.draft.value.nickname.trim()) S.reroll(); setEdit(false); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /> : <button type="button" class="name" onClick={() => setEdit(true)} aria-label={`${d.nickname}, ${say('rename')}`}>{d.nickname}<Icon n="pen" size={15} /></button>}<small>{animal(d.appearance_id, d.trait)}</small></div><button type="button" class="quiet" onClick={S.reroll} disabled={S.busy.value}>{say('reroll')}</button></div>;
}
const Notice = () => (S.notice.value ? <p class="notice"><b>{say('gone_title')}</b> {say(S.notice.value === 'full' ? 'full_body' : 'gone_body')}</p> : null);
export function Landing({ recover }: { recover?: () => unknown }) {
  const h = S.landingHook();
  return <><Notice /><p class="over">{h.title}</p><h1>{h.hook}</h1><p class="clue"><Icon n="print" size={20} />{h.clue}</p><Tickets legend={h.ask} options={h.choices} on={S.begin} /><You /><p class="tiny">{S.busy.value ? say('choose_wait', { name: S.draft.value.nickname }) : say('no_signup')}{!S.busy.value && S.api.loginUrl && S.features.value.login ? <> <a href={S.api.loginUrl}>{say('recover')}</a></> : recover && !S.busy.value ? <> <button type="button" class="link-like" onClick={() => void recover()}>{say('connect_account')}</button></> : null}</p></>;
}
export function Invited() {
  const v = S.invite.value, e = v.event, name = e.public_character_name ?? say('a_friend'); if (!e.joinable && !e.echo_available) return null;
  return <><p class="over">{e.joinable ? say('invited_by', { name }) : e.title}</p><h1>{e.hook}</h1>{e.clue ? <p class="clue"><Icon n="print" size={20} />{e.clue}</p> : null}<p>{e.joinable ? say(e.inviter?.has_chosen ? 'they_chose' : 'they_wait', { name }) : say('echo_note', { ending: e.ending_title, name })}</p>
    <Tickets legend={pack().tpl[e.template_id as TemplateId].slots[e.slot_id].ask} options={e.choices} on={(c) => S.accept({ public_id: v.public_id, template_id: e.template_id, joinable: e.joinable, event_id: e.event_id, version: e.version, slot_id: e.slot_id }, c)} /><You /><p class="tiny">{S.busy.value && !S.self.value ? say('choose_wait', { name: S.draft.value.nickname }) : S.self.value ? null : say('no_signup')}</p></>;
}
export function Stranger() {
  const c = S.publicCard.value;
  return <><p class="over">{pack().tpl[c.template_id as TemplateId].title}</p><h1>{c.title}</h1><p class="ending">{c.ending_text}</p><Roads roads={c.roads} />{c.echo_available ? <><p class="clue"><Icon n="print" size={20} />{c.clue}</p><Tickets legend={say('your_road')} options={c.choices} on={(x) => S.accept({ public_id: c.public_id, template_id: c.template_id, joinable: false, slot_id: null }, x)} /><You /></> : <Button on={S.enter}>{say('look_around')}</Button>}</>;
}
function Roads({ roads }: { roads: { slot_name: string; name: string | null; filled_by: string | null; choice_id: ChoiceId | null }[] }) {
  return <ul class="roads">{roads.filter((r) => r.filled_by || r.choice_id).map((r) => <li key={r.slot_name}>{r.choice_id ? say('did_line', { name: r.name ?? pack().someone, did: pack().choice[r.choice_id].did }) : say('defaulted', { slot: r.slot_name })}</li>)}</ul>;
}

export function StoryCard({ id }: { id: string }) {
  const s = S.stories.value.find((x) => x.event_id === id); if (!s) return null; const t = pack().tpl[s.template_id], over = s.state !== 'OPEN' && s.state !== 'ACTIVE';
  if (s.state === 'RESOLVED') return <Ending id={id} />;
  if (over) return <><p class="over">{s.title}</p><Heading>{say('expired_title')}</Heading><p>{say('expired_body')}</p><Button on={() => { S.panel.value = { k: 'idle' }; }}>{say('to_town')}</Button></>;
  if (!s.my_slot) return <><p class="over">{s.title}</p><Heading>{s.hook}</Heading><Seats seats={s.participants} look={byId} />{s.seats_reserved ? <p class="soft">{say('reserved')}</p> : S.mine.value ? null : <Button on={() => S.join(id)}>{say('join')}</Button>}</>;
  const empty = s.participants.find((p) => !p.filled_by && p.slot_id !== 'decorator'), other = s.participants.find((p) => p.filled_by && p.character_id !== S.self.value?.character_id && !p.has_chosen), help = S.helper(s);
  if (!s.my_choice) return <><p class="over">{s.title} · {t.slots[s.my_slot].name}</p><Heading>{s.hook}</Heading><p class="clue"><Icon n="print" size={20} />{s.my_clue}</p><Tickets legend={t.slots[s.my_slot].ask} options={s.eligible_choices} on={(c) => S.choose(id, c)} /><div class="foot"><span class="tiny"><Left until={s.deadline} /></span><Button kind="text" on={() => S.leave(id)}>{say('leave')}</Button></div></>;
  return <><p class="over">{s.title}</p><Heading>{say('chose', { did: pack().choice[s.my_choice].did })}</Heading><Seats seats={s.participants} look={byId} />
    {other ? <p class="thinking">{say('joined', { name: other.name ?? '' })}<i /><i /><i /></p> : empty ? <><p>{s.seats_reserved ? say('waiting_friend') : say('need_other', { slot: empty.slot_name })}</p><div class="acts"><Button on={() => S.makeLink(id)}><Icon n="share" size={20} />{say('invite')}</Button>{help && !s.seats_reserved ? <Button kind="plain" on={() => S.askNeighbor(s)}>{say('ask_npc', { name: help.nickname })}</Button> : null}</div></> : null}
    <div class="foot"><span class="tiny"><Left until={s.deadline} /></span>{s.can_finish_solo ? <Button kind="text" on={() => S.solo(id)}>{say('solo')}</Button> : null}</div></>;
}
const picture = async (src: string) => new File([await (await fetch(src)).blob()], 'underlamp.png', { type: 'image/png' });
/** A frame inside an AI client may not download, so there the picture opens through the host. */
const keepPicture = async (src: string) => { if (S.api.kind === 'app') { S.api.open(src); return; } const u = URL.createObjectURL(await picture(src)), a = document.createElement('a'); a.href = u; a.download = 'underlamp.png'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
export function LinkCard({ id }: { id: string }) {
  const l = S.links.value[id], s = S.stories.value.find((x) => x.event_id === id), [done, setDone] = useState(false); if (!l || !s) return null; const text = say('shared_text', { title: s.title });
  const share = async () => { S.api.track('share_intent', id); if (S.api.kind === 'web' && typeof navigator.share === 'function') { try { await navigator.share({ title: s.title, text, url: l.url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } } setDone(await copyText(l.url)); };
  return <><p class="over">{s.title}</p><Heading>{say('link_title')}</Heading><p>{say('link_body')}</p><input class="url" readOnly value={l.url} aria-label={say('link_label')} onFocus={(e) => e.currentTarget.select()} /><div class="acts"><Button on={share}><Icon n="share" size={20} />{say('share')}</Button><Button kind="plain" on={async () => { S.api.track('share_intent', id); setDone(await copyText(l.url)); }}><Icon n={done ? 'check' : 'copy'} size={20} />{say(done ? 'copied' : 'copy')}</Button></div><div class="foot"><span class="tiny"><Left until={s.deadline} /></span><Button kind="text" on={() => keepPicture(`${S.api.origin}/card/i/${l.public_id}.png?shape=tall&lang=${locale.value}`)}>{say('save_image')}</Button><Button kind="text" on={() => S.dropLink(id)}>{say('take_back')}</Button></div></>;
}
export function Ending({ id }: { id: string }) {
  const s = S.stories.value.find((x) => x.event_id === id), [n, setN] = useState<number | null>(null); useEffect(() => { void S.api.tool('get_diary', { character_id: S.self.value!.character_id, limit: 1 }).then((d) => setN(d.endings.length), () => {}); }, [id]); if (!s?.ending_id) return null;
  return <><p class="over">{s.my_ending_is_new ? <span class="stamp">{say('new_ending')}</span> : s.title}{n ? <span class="count">{say('ending_n', { n: String(n), total: String(ALL_ENDINGS.length) })}</span> : null}</p><Heading>{s.ending_title}</Heading><p class="ending">{s.ending_text}</p><Roads roads={s.participants.map((p) => ({ ...p, name: p.character_id === S.self.value?.character_id ? S.self.value!.nickname : p.name }))} /><div class="acts"><Button on={() => { S.panel.value = { k: 'share', id }; }}><Icon n="image" size={20} />{say('make_card')}</Button><Button kind="plain" on={() => { S.panel.value = S.self.value?.saved || !S.features.value.login ? { k: 'idle' } : { k: 'save' }; if (S.panel.value.k === 'idle') S.moments.look('me'); }}>{say('to_town')}</Button></div></>;
}
export function ShareCard({ id }: { id: string }) {
  const s = S.stories.value.find((x) => x.event_id === id), c = S.shares.value[id], [named, setNamed] = useState(true), [done, setDone] = useState(false), [ready, setReady] = useState(false); if (!s?.ending_id) return null;
  if (!c) return <><p class="over">{s.title}</p><Heading>{say('card_title')}</Heading><p>{say('card_ready')}</p><label class="check"><input type="checkbox" checked={named} onChange={(e) => setNamed(e.currentTarget.checked)} /><span><b>{say('name_on_card')}</b><small>{say('name_on_card_note')}</small></span></label><Button on={() => S.makeShare(id, named)}>{say(S.busy.value ? 'making' : 'make')}</Button></>;
  const src = `${S.api.origin}/card/s/${c.public_id}.png?shape=tall&lang=${locale.value}&v=${c.at}`, text = `${c.title}. ${c.ending_text}`;
  const share = async () => { S.api.track('share_intent', id); if (S.api.kind === 'web' && typeof navigator.share === 'function') { try { const f = await picture(src), d = { title: c.title, text, url: c.url, files: [f] }; await navigator.share(navigator.canShare?.(d) ? d : { title: c.title, text, url: c.url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } } setDone(await copyText(c.url)); };
  return <><Heading>{say('card_title')}</Heading><div class={`poster ${ready ? 'ready' : ''}`}><img src={src} width={1080} height={1350} alt={say('card_alt', { title: `${c.title}. ${c.ending_text}` })} onLoad={() => setReady(true)} /></div><div class="acts"><Button on={share}><Icon n="share" size={20} />{say('share')}</Button><Button kind="plain" on={() => keepPicture(src)}><Icon n="image" size={20} />{say('save_image')}</Button></div><div class="foot"><Button kind="text" on={async () => setDone(await copyText(c.url))}>{say(done ? 'copied' : 'copy')}</Button><Button kind="text" on={() => S.dropShare(id)}>{say('take_down')}</Button></div></>;
}
export function MarkCard({ id }: { id: string }) {
  const m = S.marks.value.find((x) => x.event_id === id); if (!m) return null; const e = pack().ending[m.ending_id as EndingId];
  return <><p class="over">{pack().spot[m.spot as 'cafe_mail']}</p><Heading>{e.title}</Heading><p class="ending">{e.text.replace('{a}', m.names[0] ?? pack().someone).replaceAll('{a}', m.names[0] ?? pack().someone).replaceAll('{b}', m.names[1] ?? pack().someone)}</p>{m.names.length ? <p class="soft">{say('mark_by', { names: list(m.names) })}</p> : null}</>;
}
