/**
 * E2E Step 62 (#136): ⌘S / ⌘O with real File System Access handles.
 * The native pickers cannot be driven headlessly, so they are replaced by real
 * FileSystemFileHandles from the Origin Private File System; writes go through the real
 * `createWritable()` API and the shortcuts are real CDP key presses.
 */

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(condition, message, detail) {
  if (!condition) {
    throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
  }
}

async function evaluate(pageSend, expression) {
  const res = await pageSend('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) {
    throw new Error(res.result.exceptionDetails.exception?.description ?? res.result.exceptionDetails.text);
  }
  return res.result?.result?.value;
}

async function waitFor(pageSend, expression, label, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(pageSend, expression).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function pressMod(pageSend, key) {
  const code = `Key${key.toUpperCase()}`;
  const keyCode = key.toUpperCase().charCodeAt(0);
  const base = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers: 4 };
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

const opfsText = (name) => `(async () => { const dir = await navigator.storage.getDirectory();
  const h = await dir.getFileHandle(${JSON.stringify(name)}); return (await h.getFile()).text(); })()`;
const fileHasMarker = (name, label) => `(async () => { try { const t = await ${opfsText(name)};
  return Object.values(JSON.parse(t).nodes || {}).some((n) => n.data?.label === ${JSON.stringify(label)}); } catch { return false; } })()`;
const addMarker = (label) => `${STORE}.getState().addNode({ type: 'shape', position: { x: 160, y: 160 }, data: { label: ${JSON.stringify(label)}, layoutMode: 'manual' } })`;

export async function runStep62ProjectFiles(pageSend) {
  console.log('\n[E2E Step 62] Verifying ⌘S / ⌘O with real File System Access handles (#136)...');
  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: true });

  // Replace the native pickers with real OPFS file handles.
  await evaluate(pageSend, `(async () => {
    const dir = await navigator.storage.getDirectory();
    window.__pickerCalls = { save: 0, open: 0 };
    window.showSaveFilePicker = async () => { window.__pickerCalls.save += 1; return dir.getFileHandle('e2e-saved.neuro.json', { create: true }); };
    window.showOpenFilePicker = async () => { window.__pickerCalls.open += 1; return [await dir.getFileHandle('e2e-opened.neuro.json')]; };
    ${STORE}.getState().setProjectLocation({ kind: 'draft' });
    return true;
  })()`);

  // 62-A: ⌘S on a draft writes the file and makes it the master copy.
  await evaluate(pageSend, addMarker('e2e-saved-marker'));
  await pressMod(pageSend, 's');
  await waitFor(pageSend, fileHasMarker('e2e-saved.neuro.json', 'e2e-saved-marker'), 'the ⌘S file write');
  const location = await evaluate(pageSend, `${STORE}.getState().projectLocation.kind + ':' + ${STORE}.getState().projectLocation.fileName`);
  assert(location === 'file:e2e-saved.neuro.json', 'Project should now be a file project', location);
  const savedName = await evaluate(pageSend, `${STORE}.getState().project.name`);
  assert(savedName === 'e2e-saved', 'A saved project is named after its file (#173)', savedName);
  console.log('  ✓ ⌘S wrote the project to the chosen file and made it the master copy, named after the file');

  // 62-B: later edits are written back automatically, without asking again.
  await evaluate(pageSend, addMarker('e2e-auto-marker'));
  await waitFor(pageSend, fileHasMarker('e2e-saved.neuro.json', 'e2e-auto-marker'), 'the automatic write-back', 6000);
  const saveCalls = await evaluate(pageSend, 'window.__pickerCalls.save');
  assert(saveCalls === 1, 'Write-back must not ask for a location again', saveCalls);
  console.log('  ✓ Edits are written back to the same file automatically');

  // 62-C: ⌘O opens another local project file in this tab.
  const openedId = await evaluate(pageSend, `(async () => {
    const payload = JSON.parse(await ${opfsText('e2e-saved.neuro.json')});
    const id = 'proj-e2e-opened-' + Date.now();
    payload.id = id; payload.project.id = id; payload.name = payload.project.name = 'E2E Opened';
    Object.values(payload.pages).forEach((p) => { p.projectId = id; });
    const dir = await navigator.storage.getDirectory();
    const h = await dir.getFileHandle('e2e-opened.neuro.json', { create: true });
    const w = await h.createWritable(); await w.write(JSON.stringify(payload)); await w.close();
    return id;
  })()`);
  await pressMod(pageSend, 'o');
  await waitFor(pageSend, `${STORE}.getState().project.id === ${JSON.stringify(openedId)}`, 'the ⌘O project to open');
  const openedLocation = await evaluate(pageSend, `${STORE}.getState().projectLocation.fileName ?? null`);
  assert(openedLocation === 'e2e-opened.neuro.json', 'Opened project should be backed by the opened file', openedLocation);
  const openedName = await evaluate(pageSend, `${STORE}.getState().project.name`);
  assert(openedName === 'e2e-opened', 'An opened file names the project, not the name inside it (#173)', openedName);
  const url = await evaluate(pageSend, `new URL(location.href).searchParams.get('project')`);
  assert(url === openedId, 'The tab URL should point at the opened project', url);
  console.log('  ✓ ⌘O opened the local file in this tab (URL and lock follow)');

  await evaluate(pageSend, addMarker('e2e-opened-edit'));
  await waitFor(pageSend, fileHasMarker('e2e-opened.neuro.json', 'e2e-opened-edit'), 'write-back to the opened file', 6000);
  console.log('  ✓ Edits to the opened project are written back to its file');

  // 62-D: after a reload the file handle comes back from IndexedDB and still writes.
  const before = await evaluate(pageSend, 'performance.timeOrigin');
  await pageSend('Page.reload', {});
  await waitFor(pageSend, `performance.timeOrigin !== ${before}`, 'the reloaded document');
  await waitFor(
    pageSend,
    `Boolean(${STORE}) && ${STORE}.getState().project.id === ${JSON.stringify(openedId)}`,
    'the opened project to come back after reload',
    10000
  );
  const restoredHandle = await evaluate(pageSend, `typeof ${STORE}.getState().projectLocation.handle?.createWritable`);
  assert(restoredHandle === 'function', 'The file handle should be restored from IndexedDB', restoredHandle);
  await evaluate(pageSend, addMarker('e2e-after-reload'));
  await waitFor(pageSend, fileHasMarker('e2e-opened.neuro.json', 'e2e-after-reload'), 'write-back after reload', 6000);
  console.log('  ✓ After a reload the file handle is restored from IndexedDB and still writes');

  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: false });
  console.log('  ✓ Step 62 passed');
}
