import { render } from 'preact';
import { webTransport } from './api.ts';
import { initLocale, locale } from './i18n.ts';
import * as S from './store.ts';
import './styles.css';
import { App } from './ui/App.tsx';

initLocale(); document.documentElement.classList.toggle('night', S.hour() < 6 || S.hour() > 19.3); render(<App />, document.getElementById('town')!); void S.boot(webTransport(locale.value));
