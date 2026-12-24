import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { tauriPixels } from '../ipc/pixels';
import { Whiteboard } from './Whiteboard';
import './whiteboard.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Whiteboard api={tauriPixels} />
  </StrictMode>,
);
