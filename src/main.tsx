import '@lichess-org/chessground/assets/chessground.base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './themes.css';
import './styles.css';
import { flush } from './ui/outbox';
import { reopen } from './ui/router';
import { prepareSound } from './ui/sound';
import { pull, watch } from './ui/sync';

await pull();
watch();
reopen();
void flush();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
prepareSound();
