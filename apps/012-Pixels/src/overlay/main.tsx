import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { tauriPixels } from '../ipc/pixels';
import { DesignTools } from '../tools/DesignTools';
import { Overlay } from './Overlay';
import './overlay.css';
import '../tools/tools.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Overlay api={tauriPixels} />
    <DesignTools api={tauriPixels} />
  </StrictMode>,
);
