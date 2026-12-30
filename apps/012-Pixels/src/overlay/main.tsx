import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { tauriPixels } from '../ipc/pixels';
import { DesignTools } from '../tools/DesignTools';
import { Overlay } from './Overlay';
import './overlay.css';
import '../tools/tools.css';

// While the overlay is up the app holds Escape as a global shortcut, because the overlay
// does not always have keyboard focus. It arrives here as a keydown like any other.
void getCurrentWebviewWindow().listen('escape-pressed', () => {
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
  );
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Overlay api={tauriPixels} />
    <DesignTools api={tauriPixels} />
  </StrictMode>,
);
