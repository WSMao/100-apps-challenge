import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { AuthGate } from './components/workspace/AuthGate.tsx';
import { OAuthConsentPage } from './components/workspace/OAuthConsentPage.tsx';
import { readAuthorizationId } from './auth/oauthConsent.ts';
import { getOAuthConsent, navigateToClient } from './auth/oauthConsentApp.ts';
import { messages } from './i18n/index.ts';
import { installBrowserZoomGuard } from './utils/canvasWheelViewport.ts';
import { installWheelDebug, isWheelDebugEnabled } from './utils/wheelDebug.ts';
import { initBrowserLanguage } from './i18n/index.ts';
import { installAiTestHook } from './ai/aiServices.ts';
import { registerCloudAssets, registerCloudRepository } from './db/index.ts';
import { createAppCloudAssets, createAppCloudRepository } from './cloud/index.ts';

// Cloud projects (#320): the real Supabase database, or the fake one without Supabase.
registerCloudRepository(createAppCloudRepository());
registerCloudAssets(createAppCloudAssets()); // #321: their images


// Interface language: the remembered choice, else the browser's languages (#189).
initBrowserLanguage();

// Page test hook: E2E steps inject a fake AI model (spec #249). Only in development and in the E2E
// build (`vite build --mode e2e`); a normal production build leaves it out entirely.
if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') installAiTestHook(window);

// Zoom only ever affects canvas interiors: Cmd/Ctrl + wheel never page-zooms the app UI (ADR-0006).
installBrowserZoomGuard(window);

// Dev-only wheel event inspector: `?wheelDebug=1` (inert otherwise, ADR-0005).
if (isWheelDebugEnabled(window.location.search)) installWheelDebug(window);

// Global error telemetry to terminal
window.addEventListener('error', (event) => {
  if (
    event.message === 'ResizeObserver loop completed with undelivered notifications.' ||
    event.message === 'ResizeObserver loop limit exceeded'
  ) {
    return;
  }
  const errObj = {
    message: event.message,
    filename: event.filename,
    lineno: event.lineno,
    colno: event.colno,
    error: event.error?.stack || String(event.error),
  };
  console.error('[UNCAUGHT ERROR]:', errObj);
  try {
    void fetch('/api/log-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(errObj),
    }).catch(() => {});
  } catch {}
});

window.addEventListener('unhandledrejection', (event) => {
  const errObj = {
    message: 'Unhandled Promise Rejection: ' + (event.reason?.message || String(event.reason)),
    error: event.reason?.stack || String(event.reason),
  };
  console.error('[UNHANDLED REJECTION]:', errObj);
  try {
    void fetch('/api/log-error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(errObj),
    }).catch(() => {});
  } catch {}
});

const container = document.getElementById('root');
if (!container) {
  throw new Error('Creative-Neuro: root element #root not found in document.');
}

const root = createRoot(container);
// An AI app sent the user here to authorize it (#330): Supabase Auth adds ?authorization_id= to the consent path.
const authorizationId = readAuthorizationId(window.location.search);
root.render(
  <StrictMode>
    <AuthGate signInHint={authorizationId ? messages().oauthConsent.signInFirst : undefined}>
      {authorizationId ? (
        <OAuthConsentPage authorizationId={authorizationId} service={getOAuthConsent()} navigate={navigateToClient} />
      ) : (
        <App />
      )}
    </AuthGate>
  </StrictMode>
);
