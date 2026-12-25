import { render } from 'preact';
import { webTransport } from './api.ts';
import { initLocale, locale } from './i18n.ts';
import * as S from './store.ts';
import './styles.css';
import { App } from './ui/App.tsx';

initLocale(); S.door.value = webTransport(locale.value); render(<App />, document.getElementById('world')!); S.begin();
/** Names people invent need more characters than our own words do; those slices load only when one appears. */
const more = document.createElement('link'); more.rel = 'stylesheet'; more.href = '/fonts/kai.css'; document.head.append(more);
