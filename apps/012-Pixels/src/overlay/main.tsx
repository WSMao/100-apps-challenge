import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { tauriPixels } from '../ipc/pixels';
import { DesignTools } from '../tools/DesignTools';
import { Overlay } from './Overlay';
import './overlay.css';
import '../tools/tools.css';

// While the overlay is up the app holds Escape and Space as global shortcuts, because the
// overlay does not always have keyboard focus. They arrive here as keydowns like any other.
void getCurrentWebviewWindow().listen<string>('overlay-key', ({ payload: code }) => {
  const key = code === 'Space' ? ' ' : code;
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true }));
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Overlay api={tauriPixels} />
    <DesignTools api={tauriPixels} />
  </StrictMode>,
);
