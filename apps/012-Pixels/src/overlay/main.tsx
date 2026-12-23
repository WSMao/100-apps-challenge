import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { tauriPixels } from '../ipc/pixels';
import { Overlay } from './Overlay';
import './overlay.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Overlay api={tauriPixels} />
  </StrictMode>,
);
