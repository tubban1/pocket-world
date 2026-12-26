import { effect } from '@preact/signals';
import { render } from 'preact';
import { appTransport } from './api-app.ts';
import { initLocale } from './i18n.ts';
import * as S from './store.ts';
import './styles.css';
import { App } from './ui/App.tsx';

/** The same planet inside an AI client. The server writes its own address over the marker when it hands out this document. */
const d = await appTransport('__POCKET_ORIGIN__'); initLocale(d.locale); S.door.value = d; document.documentElement.classList.add('framed'); render(<App framed={{ can: () => d.canGrow, grow: () => void d.grow() }} />, document.getElementById('world')!); S.begin();

/** Let the model know what its person is looking at: public facts only, never credentials or other people's words. */
let last = '', timer: ReturnType<typeof setTimeout> | undefined;
effect(() => {
  const p = S.planet.value, b = S.being(S.who.value), l = S.land(S.place.value); if (S.view.value !== 'home' || !p) return; const data = { world_id: p.world_id, world_version: p.world_version, mode: p.mode, looking_at: b ? { entity_id: b.entity_id, form: b.form } : l ? { region_id: l.region_id } : null, lives: p.entities.length }, now = JSON.stringify(data); if (now === last) return;
  clearTimeout(timer); timer = setTimeout(() => { last = now; d.tell(`The person has the planet view open${b ? ' and is looking at one creature' : l ? ' and is looking at one region' : ''}.`, data); }, 900);
});
