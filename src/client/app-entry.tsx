import { effect } from '@preact/signals';
import { render } from 'preact';
import { appTransport, type Door } from './api-app.ts';
import { initLocale } from './i18n.ts';
import * as S from './store.ts';
import './styles.css';
import { App, door } from './ui/App.tsx';

/** The same town inside an AI client. The server writes its own address over the marker when it hands out this document. */
const t: Door = await appTransport('__POCKET_ORIGIN__'); initLocale(t.locale); door.value = t; document.documentElement.classList.toggle('night', S.hour() < 6 || S.hour() > 19.3); render(<App calmFrame />, document.getElementById('town')!); void S.boot(t, t.opened);

/** Let the model know what its person is looking at: public facts only, never credentials or other people's words. */
let last = '', timer: ReturnType<typeof setTimeout> | undefined;
effect(() => {
  const c = S.self.value, s = S.mine.value ?? S.stories.value.find((x) => S.panel.value.k === 'ending' && x.event_id === (S.panel.value as { id: string }).id) ?? null; if (S.phase.value !== 'town' || !c) return;
  const data = { character_id: c.character_id, location_id: c.location_id, mode: c.mode, paused: c.paused, story: s && { event_id: s.event_id, template_id: s.template_id, state: s.state, has_chosen: !!s.my_choice, ending_id: s.ending_id ?? null } }, key = JSON.stringify(data); if (key === last) return;
  clearTimeout(timer); timer = setTimeout(() => { last = key; t.tell(`The person is playing in the town view (their own guest or account identity, which you cannot use). ${s ? `Story “${s.title}”: ${s.state === 'RESOLVED' ? `ended with “${s.ending_title}”` : s.my_choice ? 'they have decided and wait for a second person' : 'they have not decided yet; the decision is theirs'}.` : 'No story in progress.'}`, data); }, 900);
});
