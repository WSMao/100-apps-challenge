/**
 * E2E Step 67 (#140): the Home folder, through the real Settings and Workspace UI. A real OPFS folder
 * stands in for the native folder picker.
 */

const STORE = 'window.__CREATIVE_NEURO_STORE__';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
}

async function evaluate(send, expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (res.result?.exceptionDetails) {
    throw new Error(res.result.exceptionDetails.exception?.description ?? res.result.exceptionDetails.text);
  }
  return res.result?.result?.value;
}

async function waitFor(send, expression, label, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await evaluate(send, expression).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function pressMod(send, key) {
  const base = { key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers: 4 };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

const click = (testId) => `(document.querySelector('[data-testid="${testId}"]')?.click(), true)`;
const closeWorkspace = `(document.querySelector('[data-testid="workspace-projects-modal"]')?.parentElement.click(), true)`;
const homeFiles = `[...document.querySelectorAll('li[data-testid^="home-file-"]')].map((el) => el.dataset.testid.slice('home-file-'.length))`;
const dblclick = (testId) => `(document.querySelector('[data-testid="${testId}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), true)`;

/** Writes a valid project file into the Home folder, built from the current project. */
const writeProject = (fileName, id, name) => `(async () => {
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('e2e-home', { create: true });
  const s = ${STORE}.getState();
  const payload = { ...s.project, id: ${JSON.stringify(id)}, name: ${JSON.stringify(name)}, project: { ...s.project, id: ${JSON.stringify(id)}, name: ${JSON.stringify(name)} },
    boards: s.boards, pages: s.pages, nodes: s.nodes, edges: s.edges };
  const h = await dir.getFileHandle(${JSON.stringify(fileName)}, { create: true });
  const w = await h.createWritable(); await w.write(JSON.stringify(payload)); await w.close();
  return true;
})()`;

async function openWorkspace(send) {
  await evaluate(send, closeWorkspace);
  await evaluate(send, click('top-left-logo-btn'));
  await waitFor(send, `Boolean(document.querySelector('[data-testid="menu-workspace-btn"]'))`, 'the logo menu');
  await evaluate(send, click('menu-workspace-btn'));
  await waitFor(send, `Boolean(document.querySelector('[data-testid="home-panel"]'))`, 'the Home panel');
}

export async function runStep67HomeFolder(pageSend) {
  console.log('\n[E2E Step 67] Verifying the Home folder (#140)...');

  // A folder with two project files, a text file, and a project file one level down.
  await evaluate(pageSend, writeProject('alpha.neuro.json', 'proj-e2e-home-alpha', 'Home Alpha'));
  await evaluate(pageSend, writeProject('beta.neuro.json', 'proj-e2e-home-beta', 'Home Beta'));
  await evaluate(pageSend, `(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('e2e-home');
    const t = await (await dir.getFileHandle('notes.txt', { create: true })).createWritable(); await t.write('x'); await t.close();
    const sub = await dir.getDirectoryHandle('archive', { create: true });
    const n = await (await sub.getFileHandle('nested.neuro.json', { create: true })).createWritable(); await n.write('{}'); await n.close();
    window.showDirectoryPicker = async () => dir;
    window.__saveStartIn = [];
    window.showSaveFilePicker = async (options) => { window.__saveStartIn.push(options?.startIn?.name ?? null); return dir.getFileHandle('saved-in-home.neuro.json', { create: true }); };
    return true;
  })()`);

  // Choose it in Settings.
  await evaluate(pageSend, click('header-settings-btn'));
  await waitFor(pageSend, `Boolean(document.querySelector('[data-testid="home-folder-choose"]'))`, 'the Home setting');
  await evaluate(pageSend, click('home-folder-choose'));
  await waitFor(pageSend, `document.querySelector('[data-testid="home-folder-name"]')?.textContent.includes('e2e-home')`, 'the chosen folder');
  // Settings closes by clicking its backdrop.
  await evaluate(pageSend, `(document.querySelector('[data-testid="home-folder-setting"]').closest('.fixed.inset-0').click(), true)`);
  await waitFor(pageSend, `!document.querySelector('[data-testid="home-folder-setting"]')`, 'Settings to close');
  console.log('  ✓ Home folder chosen in Settings');

  // Workspace lists only the top-level project files.
  await openWorkspace(pageSend);
  await waitFor(pageSend, `${homeFiles}.length === 2`, 'two Home files');
  assert(JSON.stringify(await evaluate(pageSend, homeFiles)) === JSON.stringify(['alpha.neuro.json', 'beta.neuro.json']), 'Home should list the top-level .neuro.json files only');
  console.log('  ✓ Home lists the top-level .neuro.json files (not .txt, not sub-folders)');

  // Files added and deleted outside the app show up next time.
  await evaluate(pageSend, writeProject('gamma.neuro.json', 'proj-e2e-home-gamma', 'Home Gamma'));
  await evaluate(pageSend, `(async () => { const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('e2e-home'); await dir.removeEntry('alpha.neuro.json'); return true; })()`);
  await openWorkspace(pageSend);
  await waitFor(pageSend, `JSON.stringify(${homeFiles}) === JSON.stringify(['beta.neuro.json', 'gamma.neuro.json'])`, 'the refreshed Home list');
  console.log('  ✓ Files added or deleted outside the app are reflected');

  // Opening a Home file.
  await evaluate(pageSend, dblclick('home-file-beta.neuro.json'));
  await sleep(200);
  await evaluate(pageSend, click('leave-draft-discard'));
  await waitFor(pageSend, `${STORE}.getState().project.id === 'proj-e2e-home-beta'`, 'the Home file to open');
  assert((await evaluate(pageSend, `${STORE}.getState().projectLocation.fileName`)) === 'beta.neuro.json', 'Opened from its file');
  console.log('  ✓ Double-clicking a Home file opens it');

  // ⌘S on a new draft starts the save picker in Home.
  await evaluate(pageSend, `(${STORE}.getState().createProject('E2E saved into Home'), true)`);
  await sleep(300);
  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: true });
  await pressMod(pageSend, 's');
  await waitFor(pageSend, `window.__saveStartIn.length > 0`, 'the save picker');
  await pageSend('Emulation.setFocusEmulationEnabled', { enabled: false });
  const startIn = await evaluate(pageSend, 'window.__saveStartIn[0]');
  assert(startIn === 'e2e-home', 'The save picker should start in the Home folder', startIn);
  console.log('  ✓ ⌘S opens the save picker in the Home folder');
  console.log('  ✓ Step 67 passed');
}
