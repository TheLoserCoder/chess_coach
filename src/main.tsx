import '@lichess-org/chessground/assets/chessground.base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './themes.css';
import './styles.css';
import { reopen } from './ui/router';
import { pull, watch } from './ui/sync';

await pull();
watch();
reopen();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
