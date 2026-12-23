import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { tauriPixels } from '../ipc/pixels';
import { Editor } from './Editor';
import './editor.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Editor api={tauriPixels} />
  </StrictMode>,
);
