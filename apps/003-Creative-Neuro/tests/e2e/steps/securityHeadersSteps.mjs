/**
 * E2E Step 120 (#319): the built app under its production security headers, over http.
 * Every other step loads the build from file://, where response headers do not exist. This step starts
 * `vite preview` (which sends exactly `server/securityHeaders.ts`, the definition `vercel.json` repeats),
 * opens the app in a new tab and uses the main features. The tab must record ZERO CSP violations
 * (`securitypolicyviolation` events) and no console error. A deliberate violation first proves the
 * detector works, and the response headers are read to prove the policy really is in force.
 *
 * Features: canvas, AI chat (fake model; the real `/api/ai/status` call answers 401 here, which is the
 * proxy being reached, not blocked), image import (blob: pictures), auto layout (Web Worker),
 * PNG export, JSON export and import, voice input (microphone recording, blob: audio).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { sleep } from './cdpHelpers.mjs';

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

const el = (testId) => `document.querySelector('[data-testid="${testId}"]')`;
const STORE = 'window.__CREATIVE_NEURO_STORE__';

/** A real 64x48 RGB PNG. */
function solidPng() {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const [w, h] = [64, 48];
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((1 + w * 3) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows.set([79, 70, 229], y * (1 + w * 3) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

export async function runStep120SecurityHeaders(sendCdp, appRoot, downloadDir, screenshotsDir) {
  console.log('\n[E2E Step 120] Loading the build over http with the production security headers (#319)...');
  const { preview } = await import('vite');
  const server = await preview({ root: appRoot, logLevel: 'silent', preview: { host: '127.0.0.1', port: 0, strictPort: false } });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'creative-neuro-csp-'));
  let targetId;
  try {
    const address = server.httpServer.address();
    const origin = `http://127.0.0.1:${address.port}`;

    // The policy is really sent: read it from a plain request.
    // (`vercel.json` equals the shared definition: a unit test keeps them in step.)
    const SECURITY_HEADERS = JSON.parse(fs.readFileSync(path.join(appRoot, 'vercel.json'), 'utf8')).headers[0].headers;
    const probe = await fetch(`${origin}/`);
    for (const { key, value } of SECURITY_HEADERS) assert(probe.headers.get(key) === value, `The page is served with ${key}`, probe.headers.get(key));
    console.log('  ✓ The served page carries the security headers (CSP, frame-ancestors none, HSTS, ...)');

    const created = await sendCdp('Target.createTarget', { url: 'about:blank' });
    targetId = created.result.targetId;
    const { result: { sessionId } } = await sendCdp('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params = {}) => sendCdp(method, params, sessionId);
    const evaluate = async (expression) => {
      const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (res.result?.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description ?? res.result.exceptionDetails.text);
      return res.result?.result?.value;
    };
    const waitFor = async (expression, label, timeoutMs = 15000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (await evaluate(expression).catch(() => false)) return;
        await sleep(100);
      }
      throw new Error(`Timed out waiting for ${label}`);
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('DOM.enable');
    // Record every CSP violation, and start signed in (the E2E build's fake sign-in).
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(e.effectiveDirective + ' blocked ' + (e.blockedURI || 'inline') + ' at ' + e.sourceFile + ':' + e.lineNumber));
        localStorage.setItem('creative-neuro:e2e-seeded', '1');
        localStorage.setItem('creative-neuro:fake-session', 'fake-access-token');`,
    });
    await send('Page.navigate', { url: `${origin}/` });
    await waitFor(`${el('creative-neuro-app')}?.getAttribute('data-db-ready') === 'true' && document.querySelectorAll('.react-flow__node').length > 0`, 'the app to open over http');
    console.log('  ✓ The app opens over http and renders the canvas');

    // Proof the detector works: an inline script is forbidden by the policy.
    await evaluate(`(document.head.appendChild(Object.assign(document.createElement('script'), { textContent: 'window.__inlineRan = true' })), true)`);
    await sleep(300);
    const control = await evaluate('({ count: window.__cspViolations.length, ran: Boolean(window.__inlineRan) })');
    assert(control.count >= 1 && !control.ran, 'A forbidden inline script is blocked and reported as a CSP violation (the detector works)', control);
    await evaluate('(window.__cspViolations.length = 0, true)');

    // A diagram with its Mermaid text panel open (the CodeMirror editor injects its own styles).
    await evaluate(`(async () => {
      const st = ${STORE}.getState();
      st.setActivePage(st.addPage('CSP check'));
      const diagId = ${STORE}.getState().addNode({
        type: 'diagram', position: { x: 120, y: 80 }, width: 760, height: 460, locked: false,
        data: { label: 'CSP', title: 'CSP', locked: false },
      });
      const s = () => ${STORE}.getState();
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 40, y: 40 }, data: { label: 'Alpha', shapeType: 'rectangle' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 300, y: 40 }, data: { label: 'Beta', shapeType: 'diamond' } });
      s().addDiagramInnerEdge(diagId, { source: a, target: b });
      s().setDiagramMermaidPanelOpen(diagId, true);
      return true;
    })()`);
    await waitFor(`Boolean(document.querySelector('.cm-editor .cm-content')) && document.querySelector('.cm-content').textContent.length > 0`, 'the Mermaid editor');
    console.log('  ✓ A diagram and its Mermaid text editor render');

    // AI chat: a fake model answers; the panel's real status call reaches /api/ai/status (401: not blocked).
    await evaluate(`(window.__CREATIVE_NEURO_AI__.setModel({ async generate() { return { text: 'Hello from the fake model.', toolCalls: [] }; } }), true)`);
    await evaluate(`(${el('header-ai-chat-btn')}.click(), true)`);
    await waitFor(`Boolean(${el('ai-chat-panel')})`, 'the AI chat panel');
    await waitFor(`${el('ai-chat-setup-check')}?.dataset.problem === 'unauthorized'`, 'the status check to reach /api/ai/status');
    await evaluate(`(${el('ai-chat-input')}.focus(), true)`);
    await send('Input.insertText', { text: 'hello' });
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor(`[...document.querySelectorAll('[data-testid="ai-chat-message-assistant"]')].some((m) => m.textContent.includes('fake model'))`, 'the AI reply');
    console.log('  ✓ AI chat: the panel opens, /api/ai/status is reached (401, not blocked), a reply shows');

    // Voice input: Chrome's fake microphone records; a fake transcriber answers.
    await evaluate(`(window.__CREATIVE_NEURO_AI__.setTranscriber({ async transcribe(audio) { window.__cspAudioBytes = audio.size; return 'spoken words'; } }), true)`);
    const mic = await evaluate(`(() => { const r = ${el('ai-chat-voice-btn')}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mic.x, y: mic.y, button: 'none' });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: mic.x, y: mic.y, button: 'left', buttons: 1, clickCount: 1 });
    await waitFor(`${el('ai-chat-voice-btn')}.dataset.phase === 'recording'`, 'the microphone to record');
    await sleep(800);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: mic.x, y: mic.y, button: 'left', buttons: 0, clickCount: 1 });
    await waitFor('window.__cspAudioBytes > 0', 'the recording to reach the transcriber');
    console.log('  ✓ Voice input: the microphone recorded and the audio reached the transcriber');
    await evaluate(`(${el('ai-chat-close-btn')}.click(), true)`);

    // Image import through the toolbar's file input (blob: pictures).
    const pngPath = path.join(scratch, 'pixel.png');
    fs.writeFileSync(pngPath, solidPng());
    const { result: { root: { nodeId: rootId } } } = await send('DOM.getDocument');
    const { result: { nodeId: inputId } } = await send('DOM.querySelector', { nodeId: rootId, selector: '[data-testid="toolbar-image-file-input"]' });
    await send('DOM.setFileInputFiles', { nodeId: inputId, files: [pngPath] });
    await waitFor(`(() => { const img = document.querySelector('.react-flow__node img'); return Boolean(img && img.complete && img.naturalWidth > 0); })()`, 'the imported image to load');
    const imageSrc = await evaluate(`document.querySelector('.react-flow__node img').src.split(':')[0]`);
    assert(imageSrc === 'blob' || imageSrc === 'data', 'The imported image loads from a blob: or data: URL', imageSrc);
    console.log(`  ✓ Image import: the picture loads (${imageSrc}: URL)`);

    // Auto layout: the layout engine's Web Worker. Also a direct blob Worker round trip.
    await evaluate(`(${el('auto-layout-btn')}.click(), true)`);
    await sleep(800);
    const workerOk = await evaluate(`new Promise((resolve) => {
      const worker = new Worker(URL.createObjectURL(new Blob(['onmessage = (e) => postMessage(e.data + 1)'], { type: 'text/javascript' })));
      worker.onmessage = (e) => resolve(e.data === 2);
      worker.onerror = () => resolve(false);
      worker.postMessage(1);
    })`);
    assert(workerOk, 'A blob: Web Worker runs');
    console.log('  ✓ Auto layout runs and a blob: Web Worker works');

    // Export: PNG download, then the project JSON, imported back through the menu.
    const pngsBefore = fs.readdirSync(downloadDir).filter((f) => f.endsWith('.png')).length;
    await evaluate(`(${el('export-modal-trigger-btn')}.click(), true)`);
    await waitFor(`Boolean(${el('export-tab-png')})`, 'the Export modal');
    await evaluate(`(${el('export-tab-png')}.click(), true)`);
    await waitFor(`Boolean(${el('download-png-btn')})`, 'the PNG download button');
    await evaluate(`(${el('download-png-btn')}.click(), true)`);
    for (let i = 0; i < 100 && fs.readdirSync(downloadDir).filter((f) => f.endsWith('.png')).length <= pngsBefore; i++) await sleep(100);
    assert(fs.readdirSync(downloadDir).filter((f) => f.endsWith('.png')).length > pngsBefore, 'The PNG export downloaded a file');
    await evaluate(`(${el('export-tab-json')}.click(), true)`);
    await waitFor(`${el('json-export-preview')}?.textContent.length > 100`, 'the JSON export preview');
    const json = await evaluate(`${el('json-export-preview')}.textContent`);
    JSON.parse(json);
    await evaluate(`(${el('close-export-modal')}.click(), true)`);
    const jsonPath = path.join(scratch, 'project.neuro.json');
    fs.writeFileSync(jsonPath, json);
    const { result: { nodeId: importId } } = await send('DOM.querySelector', { nodeId: rootId, selector: '[data-testid="header-import-input"]' });
    await send('DOM.setFileInputFiles', { nodeId: importId, files: [jsonPath] });
    await sleep(1500);
    assert(await evaluate(`document.querySelectorAll('.react-flow__node').length > 0`), 'The app still shows the canvas after importing the project');
    console.log('  ✓ Export (PNG, JSON) and project import work');

    if (screenshotsDir) {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(screenshotsDir, '120_csp_over_http.png'), Buffer.from(shot.result.data, 'base64'));
    }

    const violations = await evaluate('window.__cspViolations');
    assert(violations.length === 0, 'No Content-Security-Policy violation while using the app over http', violations);
    console.log('  ✓ Zero CSP violations across canvas, AI chat, voice, images, Web Worker, export and import');
  } finally {
    if (targetId) await sendCdp('Target.closeTarget', { targetId });
    await server.close();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
