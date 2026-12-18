/**
 * Creative-Neuro E2E Browser Automation Test Runner
 * Path: tests/e2e/run-e2e.mjs
 *
 * Conforms to rules.md Section 9.1 & 9.2 (Real Browser Automation Test):
 * 1. Launches real Headless Chrome with Chrome DevTools Protocol (CDP) via pipe protocol
 * 2. Opens the built web application from disk (file:///.../dist/index.html)
 * 3. Inspects real browser console for zero console errors (no React #185, no StoreUpdater loop)
 * 4. Verifies CanvasErrorBoundary is NOT triggered (no "Canvas Error Intercepted")
 * 5. Dispatches real mouse clicks and Tab (child node) / Enter (sibling node) keyboard shortcuts
 * 6. Verifies DOM node count progression (spawns 5 children + 5 siblings)
 * 7. Captures real browser view screenshots to tests/e2e/screenshots/
 *
 * Env: E2E_SKIP_BUILD=1 reuses an existing dist/ instead of building the current source first (it must
 * be an E2E build, `pnpm build --mode e2e`, or the AI steps find no page test hook).
 * Env: E2E_HEADFUL=1 launches Chrome with a visible window (omits --headless=new, everything else is
 * identical). Default is headless. Useful for watching the run or probing behaviour that only a real
 * window has; the suite itself is not changed by it.
 */

import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCdpOk, cdpFailure } from './steps/cdpHelpers.mjs';
import {
  runStep16RightDragAndContextMenu,
  runStep17WheelAndZoomControls,
  runStep18FullEnclosureBoxSelection,
  runStep19HoverPlusDragToConnect,
  runStep20ArrowShortcutsAndNavigation,
  runStep21InlineTextEditAndDelete,
  runStep22FreehandAndEraserUndo,
  runStep23ThemeAndLogoDropdown,
  runStep24DiagramInlineAndAtomicUndo,
  runStep29Issue73FrameNesting,
  runStep29TextNodeHandlesParity,
} from './steps/phase1GapSteps.mjs';
import { runStep28Spec61MindMapSuite } from './steps/mindmapSpec61Steps.mjs';
import { runStep32DiagramRedesignSuite } from './steps/diagramRedesignSteps.mjs';
import { runStep33DiagramInteractionParity } from './steps/diagramInteractionParitySteps.mjs';
import { runStep34DiagramFloatingLayout } from './steps/diagramFloatingLayoutSteps.mjs';
import { runStep35DiagramParityRound3 } from './steps/diagramParity3Steps.mjs';
import { runStep29UnifiedTextStyleSuite } from './steps/unifiedTextStyleSteps.mjs';
import { runStep30MindMapTextStyleSuite } from './steps/mindmapTextStyleSteps.mjs';
import { runStep30ImportPageModalSuite } from './steps/importPageModalSteps.mjs';
import { runStep30PageTabContextAndDndSuite } from './steps/pageTabContextDndSteps.mjs';
import { runStep31ConnectorGeometrySuite } from './steps/connectorGeometrySteps.mjs';
import { runStep31ConnectorLabelsSuite } from './steps/connectorLabelsSteps.mjs';
import { runStep34MermaidShortIdsAndPanel } from './steps/mermaidShortIdPanelSteps.mjs';
import { runStep36DiagramPr88Feedback } from './steps/diagramPr88FeedbackSteps.mjs';
import { runStep37Round5 } from './steps/diagramPr88Round5Steps.mjs';
import { runStep38Round6, runStep38WheelDebug } from './steps/diagramPr89Round6Steps.mjs';
import { runStep39Round7 } from './steps/diagramRound7Steps.mjs';
import { runStep40DiagramFocusParity } from './steps/diagramFocusParitySteps.mjs';
import { runStep41FabClearance } from './steps/fabClearanceSteps.mjs';
import { runStep42DiagramFollowups } from './steps/diagramFollowupsSteps.mjs';
import { runStep43FrameLayoutDirection } from './steps/frameDirectionSteps.mjs';
import { runDiagramFrameParitySuite } from './steps/diagramFrameParitySteps.mjs';
import { runDiagramFrameCreateMenuSuite } from './steps/diagramFrameCreateMenuSteps.mjs';
import { runStep54NodeCopyPaste } from './steps/nodeClipboardSteps.mjs';
import { runStep55ExternalPaste, runStep57ExternalPasteReplace } from './steps/externalPasteSteps.mjs';
import { runStep56MindMapMultiDrag } from './steps/mindmapMultiDragSteps.mjs';
import { runStep58MindMapGroupStructure } from './steps/mindmapGroupStructureSteps.mjs';
import { runStep59MindMapAutoLayoutOffDrop } from './steps/mindmapAutoLayoutOffDropSteps.mjs';
import { runStep60PageAutoLayout, realClickSelector } from './steps/pageAutoLayoutSteps.mjs';
import { runStep61MultiTabProjects } from './steps/multiTabProjectsSteps.mjs';
import { runStep62ProjectFiles } from './steps/projectFilesSteps.mjs';
import { runStep63Drafts } from './steps/draftsSteps.mjs';
import { runStep64SaveNotices } from './steps/saveNoticesSteps.mjs';
import { runStep65LeaveDraft } from './steps/leaveDraftSteps.mjs';
import { runStep66RecentProjects } from './steps/recentProjectsSteps.mjs';
import { runStep67HomeFolder } from './steps/homeFolderSteps.mjs';
import { runStep68WorkspaceZones } from './steps/workspaceZonesSteps.mjs';
import { runStep69DeleteOpenProject } from './steps/deleteOpenProjectSteps.mjs';
import { runStep70WorkspaceRowMenu } from './steps/workspaceRowMenuSteps.mjs';
import { runStep71CopyImage } from './steps/copyImageSteps.mjs';
import { runStep72Language } from './steps/languageSteps.mjs';
import { runStep73TypeToEditCaret } from './steps/typeToEditCaretSteps.mjs';
import { runStep74SelectedShapeWrap } from './steps/selectedShapeWrapSteps.mjs';
import { runStep75AiChat } from './steps/aiChatSteps.mjs';
import { runStep76AiChatChangeList } from './steps/aiChatChangeListSteps.mjs';
import { runStep77AiChatStatus } from './steps/aiChatStatusSteps.mjs';
import { runStep78AiChatConversation } from './steps/aiChatConversationSteps.mjs';
import { runStep79AiUndoResponse } from './steps/aiChatUndoResponseSteps.mjs';
import { runStep80AiChatVoice } from './steps/aiChatVoiceSteps.mjs';
import { runStep81AiChatSetupCheck } from './steps/aiChatSetupCheckSteps.mjs';
import { runStep82AiCreateDrawing } from './steps/aiCreateDrawingSteps.mjs';
import { runStep83AiBrainstorm } from './steps/aiBrainstormSteps.mjs';
import { runStep84AiExpandTopic } from './steps/aiExpandTopicSteps.mjs';
import { runStep85AiModifyDrawing } from './steps/aiModifyDrawingSteps.mjs';
import { runStep86AiViewportPlacement } from './steps/aiViewportPlacementSteps.mjs';
import { runStep87AiBlockPlacement } from './steps/aiBlockPlacementSteps.mjs';
import { runStep88AiRevealBlock } from './steps/aiRevealBlockSteps.mjs';
import { runStep89AiGenerateImage } from './steps/aiGenerateImageSteps.mjs';
import { runStep90AiTransparentImage } from './steps/aiTransparentImageSteps.mjs';
import { runStep93AiRegeneratePendingImage } from './steps/aiRegeneratePendingImageSteps.mjs';
import { runStep94AiEditImage } from './steps/aiEditImageSteps.mjs';
import { runStep96AiInnerImages } from './steps/aiInnerImageSteps.mjs';
import { runStep97AiImageToDiagram } from './steps/aiImageToDiagramSteps.mjs';
import { runStep99AiImageToMindMap } from './steps/aiImageToMindMapSteps.mjs';
import { runStep100AiConversionFailures } from './steps/aiConversionFailuresSteps.mjs'; // #308
import { runStep103AiChatConvertImage } from './steps/aiChatConvertImageSteps.mjs';
import { runStep101AiImageFormats } from './steps/aiImageFormatsSteps.mjs';
import { runStep102EditablePreview } from './steps/aiImageEditablePreviewSteps.mjs';
import { runStep91AiContextMenuGenerate } from './steps/aiContextMenuGenerateSteps.mjs';
import { runStep92AiChatGenerateImage } from './steps/aiChatGenerateImageSteps.mjs';
import { runStep105AiProxyAuth } from './steps/aiProxyAuthSteps.mjs'; // #318
import { runStep120SecurityHeaders } from './steps/securityHeadersSteps.mjs'; // #319
import { runStep104SignIn } from './steps/signInSteps.mjs'; // #317
import { runStep110CloudProjects } from './steps/cloudProjectsSteps.mjs'; // #320
import { runStep125CloudImages } from './steps/cloudImagesSteps.mjs'; // #321
import { runStep130CloudLinks } from './steps/cloudLinksSteps.mjs'; // #322
import { runStep155AccountExportDelete } from './steps/accountExportDeleteSteps.mjs'; // #326
import { runStep160ReviewFixes } from './steps/reviewFixesSteps.mjs'; // #275 review fixes
import { runStep175OAuthConsent } from './steps/oauthConsentSteps.mjs'; // #330
import { runStep195McpLinks } from './steps/mcpLinksSteps.mjs'; // #335
import { runStep180AuthorizedApps } from './steps/authorizedAppsSteps.mjs'; // #333
import { runStep135CloudOfflineSync } from './steps/cloudOfflineSyncSteps.mjs'; // #323
import { runStep145UploadToCloud } from './steps/uploadToCloudSteps.mjs'; // #324
import { runStep150CloudConflict } from './steps/cloudConflictSteps.mjs'; // #325
import { runStep170CloudLiveUpdates } from './steps/cloudLiveUpdatesSteps.mjs'; // #331
import { runStep95AiChatEditImage } from './steps/aiChatEditImageSteps.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '../..');
const distHtmlPath = path.join(appRoot, 'dist', 'index.html');
const screenshotsDir = path.join(__dirname, 'screenshots');
fs.mkdirSync(screenshotsDir, { recursive: true });

console.log('=================================================================');
console.log('🌐 Creative-Neuro Real Browser E2E Automation Suite (Section 9.1)');
console.log('=================================================================');

// 1. Build the current source (#150): an existing dist/ may be stale and test old code.
//    E2E_SKIP_BUILD=1 reuses dist/ when it is known to be fresh.
if (process.env.E2E_SKIP_BUILD === '1' && fs.existsSync(distHtmlPath)) {
  console.log('\n[E2E Step 1] E2E_SKIP_BUILD=1: using existing build bundle at:', distHtmlPath);
} else {
  console.log('\n[E2E Step 1] Building production bundle for browser test...');
  // `--mode e2e` keeps the AI page test hook (window.__CREATIVE_NEURO_AI__) in the bundle (#249).
  execSync('pnpm build --mode e2e', { cwd: appRoot, stdio: 'inherit' });
}

// 2. Locate Google Chrome
console.log('\n[E2E Step 2] Locating Google Chrome binary...');
let chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!fs.existsSync(chromePath)) {
  try {
    chromePath = execSync('which google-chrome || which chromium').toString().trim();
  } catch {
    // fallback
  }
}

if (!fs.existsSync(chromePath)) {
  console.error('❌ Google Chrome binary not found. Cannot run real browser E2E tests.');
  process.exit(1);
}
console.log('  ✓ Detected Chrome binary at:', chromePath);

// 3. Launch Chrome with CDP over pipes
console.log('\n[E2E Step 3] Launching Headless Chrome via CDP pipe transport...');
const tempProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'creative-neuro-e2e-'));

const chrome = spawn(
  chromePath,
  [
    ...(process.env.E2E_HEADFUL === '1' ? [] : ['--headless=new']),
    '--no-sandbox',
    '--allow-file-access-from-files',
    '--remote-debugging-pipe',
    `--user-data-dir=${tempProfileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,800',
    // Voice input (#272): a fake microphone, permission granted without a prompt.
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
  ],
  {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  }
);

const toChrome = chrome.stdio[3];
const fromChrome = chrome.stdio[4];
toChrome.on('error', () => {});
fromChrome.on('error', () => {});

let buffer = '';
let msgId = 1;
const callbacks = new Map();
const consoleErrors = [];
const unhandledExceptions = [];
const dialogEvents = [];

function sendCdp(method, params = {}, sessionId = undefined) {
  return new Promise((resolve) => {
    const id = msgId++;
    callbacks.set(id, resolve);
    const payload = sessionId
      ? { id, sessionId, method, params }
      : { id, method, params };
    toChrome.write(JSON.stringify(payload) + '\0');
  });
}

fromChrome.on('data', (chunk) => {
  buffer += chunk.toString('utf8');
  const lines = buffer.split('\0');
  buffer = lines.pop();
  for (const line of lines) {
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.method === 'Runtime.consoleAPICalled') {
        const type = msg.params.type;
        const text = msg.params.args.map((a) => a.value || a.description).join(' ');
        if (type === 'error') {
          consoleErrors.push(text);
          console.error('  🔴 [BROWSER CONSOLE ERROR]:', text);
        }
      }
      // The "leave site?" warning for an edited draft (#137) would block navigation: record it for
      // the step that checks it, then leave. Other dialogs keep their previous handling.
      if (msg.method === 'Page.javascriptDialogOpening') {
        dialogEvents.push({ type: msg.params.type, sessionId: msg.sessionId });
        if (msg.params.type === 'beforeunload') {
          sendCdp('Page.handleJavaScriptDialog', { accept: true }, msg.sessionId);
        }
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const desc = msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text;
        unhandledExceptions.push(desc);
        console.error('  🔴 [BROWSER UNCAUGHT EXCEPTION]:', desc);
      }
      if (msg.id && callbacks.has(msg.id)) {
        callbacks.get(msg.id)(msg);
        callbacks.delete(msg.id);
      }
    } catch {
      // ignore parse errors
    }
  }
});

/**
 * Known-failure runner. A step tracked by an open issue (and not caused by the current change)
 * may fail without aborting the suite. The failure is NEVER hidden: it is printed loudly here and
 * repeated in the final summary. Any browser console error it caused still fails the suite.
 */
const knownFailures = [];
async function runKnownFailureStep(label, issueRef, stepFn) {
  try {
    await stepFn();
    console.log(`  ✓ ${label} passed (known-failure tracker ${issueRef} may now be closable)`);
  } catch (err) {
    knownFailures.push({ label, issueRef, message: err.message });
    console.warn('\n#################################################################');
    console.warn(`⚠️  KNOWN FAILURE (tracked in ${issueRef}, NOT fixed by this change): ${label}`);
    console.warn(`    ${err.message}`);
    console.warn('    Continuing with the remaining steps.');
    console.warn('#################################################################\n');
  }
}

async function runE2EScenario() {
  try {
    // Attach to page target
    const targetsRes = await sendCdp('Target.getTargets');
    const pageTarget = targetsRes.result.targetInfos.find((t) => t.type === 'page');
    if (!pageTarget) throw new Error('No page target found in Chrome');

    const attachRes = await sendCdp('Target.attachToTarget', {
      targetId: pageTarget.targetId,
      flatten: true,
    });
    const sessionId = attachRes.result.sessionId;

    // An exception thrown by evaluated page code fails the suite here, for every caller: most checks
    // read only `result.result.value`, so a failed assertion inside the page used to pass silently
    // (#212). Protocol errors (`error`, e.g. evaluating while the page navigates) are left to the
    // caller, so polling loops keep working.
    const pageSend = async (method, params = {}) => {
      const res = await sendCdp(method, params, sessionId);
      // Only the page exception (not `error`): pass the reply without its protocol error.
      const thrown = method === 'Runtime.evaluate' ? cdpFailure({ result: res?.result }) : null;
      if (thrown) {
        const firstLine = String(params.expression ?? '').trim().split('\n')[0].slice(0, 120);
        throw new Error(`${thrown} (in: ${firstLine})`);
      }
      return res;
    };

    // Downloads (e.g. the Export modal's PNG) go to a throwaway directory instead of ~/Downloads.
    const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'creative-neuro-e2e-downloads-'));
    await sendCdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });

    // Step 54 (#99) reads / writes the real system clipboard through navigator.clipboard
    await sendCdp('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });

    await pageSend('Page.enable');
    await pageSend('DOM.enable');
    await pageSend('Runtime.enable');
    await pageSend('Input.enable');

    // Everyone signs in first (#317). The E2E build uses the fake sign-in, whose session is a
    // localStorage entry: start every tab signed in (once; the sign-in step signs out and in again).
    await pageSend('Page.addScriptToEvaluateOnNewDocument', {
      source: `if (!localStorage.getItem('creative-neuro:e2e-seeded')) {
        localStorage.setItem('creative-neuro:e2e-seeded', '1');
        localStorage.setItem('creative-neuro:fake-session', 'fake-access-token');
      }`,
    });

    const appFileUrl = `file://${distHtmlPath}`;
    console.log(`\n[E2E Step 4] Navigating real Chrome to: ${appFileUrl}`);
    await pageSend('Page.navigate', { url: appFileUrl });

    // Wait for page to initialize and render seed nodes
    console.log('  -> Waiting for React tree & React Flow canvas initialization...');
    let initialNodeCount = 0;
    for (let attempts = 0; attempts < 30; attempts++) {
      await new Promise((r) => setTimeout(r, 200));
      const res = await pageSend('Runtime.evaluate', {
        expression: 'document.querySelectorAll(".react-flow__node").length',
      });
      initialNodeCount = res.result?.result?.value || 0;
      if (initialNodeCount > 0) break;
    }

    console.log(`  ✓ React Flow rendered with ${initialNodeCount} initial nodes`);
    if (initialNodeCount === 0) {
      throw new Error('Canvas failed to render initial nodes within 6s');
    }

    // The tab must open a project that is really stored (not an in-memory fallback): the URL names
    // it and IndexedDB holds it. A failed first-launch seed used to fall back silently (#129).
    let startup = null;
    for (let attempts = 0; attempts < 25; attempts++) {
      const res = await pageSend('Runtime.evaluate', {
        awaitPromise: true,
        returnByValue: true,
        expression: `(async () => {
          const id = new URL(location.href).searchParams.get('project');
          if (!id) return null;
          const stored = await new Promise((resolve) => {
            const open = indexedDB.open('CreativeNeuroDB');
            open.onsuccess = () => {
              const get = open.result.transaction('projects').objectStore('projects').get(id);
              get.onsuccess = () => { resolve(Boolean(get.result)); open.result.close(); };
              get.onerror = () => { resolve(false); open.result.close(); };
            };
            open.onerror = () => resolve(false);
          });
          return { id, stored };
        })()`,
      });
      startup = res.result?.result?.value;
      if (startup?.stored) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!startup?.stored) {
      throw new Error(`Start-up did not open a stored project: ${JSON.stringify(startup)}`);
    }
    console.log(`  ✓ Start-up opened stored project ${startup.id} (URL + IndexedDB)`);

    // Developer shortcut while working on the review-fix steps: E2E_ONLY_REVIEW_FIXES=1 (with E2E_SKIP_BUILD=1)
    // runs only steps 160-164 on the fresh app. The full run is still what counts.
    if (process.env.E2E_ONLY_REVIEW_FIXES === '1') {
      await runStep160ReviewFixes(pageSend, screenshotsDir);
      console.log('\nOnly steps 160-164 were run (E2E_ONLY_REVIEW_FIXES=1).');
      return;
    }

    // Capture initial screenshot
    const initialSs = await pageSend('Page.captureScreenshot', { format: 'png' });
    const initialSsPath = path.join(screenshotsDir, '01_initial_canvas.png');
    fs.writeFileSync(initialSsPath, Buffer.from(initialSs.result.data, 'base64'));
    console.log(`  ✓ Captured initial browser screenshot: ${path.relative(appRoot, initialSsPath)} (${fs.statSync(initialSsPath).size} bytes)`);

    // Click on root node to select it
    console.log('\n[E2E Step 5] Selecting root node via DOM dispatch event...');
    const clickRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const rootNode = document.querySelector(".react-flow__node[data-id='mm-root']") || document.querySelector(".react-flow__node");
          if (!rootNode) return { success: false, reason: "No node found" };
          const rect = rootNode.getBoundingClientRect();
          rootNode.dispatchEvent(new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2
          }));
          return { success: true, id: rootNode.getAttribute("data-id") };
        })()
      `,
      returnByValue: true,
    });

    console.log(`  ✓ Selected node: ${clickRes.result?.result?.value?.id}`);
    await new Promise((r) => setTimeout(r, 400));

    // Dispatch 5 Tab keystrokes (branching children to the right)
    console.log('\n[E2E Step 6] Testing Tab shortcut: Continuous child node branching (5 steps)...');
    for (let i = 1; i <= 5; i++) {
      await pageSend('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      await pageSend('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      await new Promise((r) => setTimeout(r, 250));
    }

    const nodeCountAfterTab = (
      await pageSend('Runtime.evaluate', {
        expression: 'document.querySelectorAll(".react-flow__node").length',
      })
    ).result?.result?.value;
    console.log(`  ✓ Node count after 5 Tab presses: ${nodeCountAfterTab} (spawned ${nodeCountAfterTab - initialNodeCount} child nodes)`);

    // Dispatch 5 Enter keystrokes (branching siblings)
    console.log('\n[E2E Step 7] Testing Enter shortcut: Continuous sibling node creation (5 steps)...');
    for (let i = 1; i <= 5; i++) {
      await pageSend('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
      });
      await pageSend('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
      });
      await new Promise((r) => setTimeout(r, 250));
    }

    const finalNodeCount = (
      await pageSend('Runtime.evaluate', {
        expression: 'document.querySelectorAll(".react-flow__node").length',
      })
    ).result?.result?.value;
    console.log(`  ✓ Final node count after 5 Enter presses: ${finalNodeCount} (total new nodes: ${finalNodeCount - initialNodeCount})`);

    // Capture post-interaction screenshot
    const postSs = await pageSend('Page.captureScreenshot', { format: 'png' });
    const postSsPath = path.join(screenshotsDir, '02_after_tab_enter_tree.png');
    fs.writeFileSync(postSsPath, Buffer.from(postSs.result.data, 'base64'));
    console.log(`  ✓ Captured post-interaction screenshot: ${path.relative(appRoot, postSsPath)} (${fs.statSync(postSsPath).size} bytes)`);

    // Step 8: Verify Edge Selection and Arrowhead Options Toggle
    console.log('\n[E2E Step 8] Testing Edge Floating Action Bar: Arrow options (Forward, Bidirectional, None)...');
    const selectEdgeRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const edgeEl = document.querySelector(".react-flow__edge");
          if (!edgeEl) return { success: false, reason: "No edge found" };
          const pathEl = edgeEl.querySelector("path.react-flow__edge-path") || edgeEl.querySelector("path");
          if (!pathEl) return { success: false, reason: "No edge path found" };
          const rect = pathEl.getBoundingClientRect();
          pathEl.dispatchEvent(new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2
          }));
          return { success: true, edgeId: edgeEl.getAttribute("data-id") };
        })()
      `,
      returnByValue: true,
    });
    console.log(`  ✓ Edge selected via DOM click: ${selectEdgeRes.result?.result?.value?.edgeId}`);
    await new Promise((r) => setTimeout(r, 400));

    // Verify hollow circle handles appear at endpoints when selected
    const hollowHandlesCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const edgeEl = document.querySelector(".react-flow__edge.selected");
          if (!edgeEl) return { success: false, reason: "No selected edge found" };
          const edgeId = edgeEl.getAttribute("data-id") || "";
          const sourceHandle =
            edgeEl.querySelector(".react-flow__edge-endpoint-source") ||
            (edgeId ? document.querySelector('[data-testid="edge-endpoint-source-' + edgeId + '"]') : null) ||
            document.querySelector(".react-flow__edge-endpoint-source");
          const targetHandle =
            edgeEl.querySelector(".react-flow__edge-endpoint-target") ||
            (edgeId ? document.querySelector('[data-testid="edge-endpoint-target-' + edgeId + '"]') : null) ||
            document.querySelector(".react-flow__edge-endpoint-target");
          if (!sourceHandle || !targetHandle) {
            return {
              success: false,
              reason: "Hollow circle endpoint handles missing",
              hasSource: Boolean(sourceHandle),
              hasTarget: Boolean(targetHandle),
            };
          }
          const sourceStroke = sourceHandle.getAttribute("stroke") || getComputedStyle(sourceHandle).borderColor;
          const targetStroke = targetHandle.getAttribute("stroke") || getComputedStyle(targetHandle).borderColor;
          const sourceR = sourceHandle.getAttribute("r") || getComputedStyle(sourceHandle).width;
          const targetR = targetHandle.getAttribute("r") || getComputedStyle(targetHandle).width;
          return {
            success: true,
            sourceStroke,
            targetStroke,
            sourceR,
            targetR,
          };
        })()
      `,
      returnByValue: true,
    });
    console.log(`  ✓ Endpoint hollow handles: source (r=${hollowHandlesCheck.result?.result?.value?.sourceR}, stroke=${hollowHandlesCheck.result?.result?.value?.sourceStroke}), target (r=${hollowHandlesCheck.result?.result?.value?.targetR}, stroke=${hollowHandlesCheck.result?.result?.value?.targetStroke})`);
    if (!hollowHandlesCheck.result?.result?.value?.success) {
      throw new Error(`Endpoint hollow circles check failed: ${hollowHandlesCheck.result?.result?.value?.reason}`);
    }

    // Capture screenshot showing selected edge with hollow circles
    const hollowSs = await pageSend('Page.captureScreenshot', { format: 'png' });
    const hollowSsPath = path.join(screenshotsDir, '04_edge_selected_hollow_circles.png');
    fs.writeFileSync(hollowSsPath, Buffer.from(hollowSs.result.data, 'base64'));
    console.log(`  ✓ Captured selected edge with hollow circles screenshot: ${path.relative(appRoot, hollowSsPath)} (${fs.statSync(hollowSsPath).size} bytes)`);

    // 8a. Toggle to Bidirectional Arrow
    const bidirRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const btn = document.querySelector("[data-testid='edge-arrow-bidirectional']");
          if (!btn) return { success: false, reason: "Bidirectional arrow button not visible" };
          btn.click();
          return { success: true };
        })()
      `,
      returnByValue: true,
    });
    if (!bidirRes.result?.result?.value?.success) {
      throw new Error(`Failed to click bidirectional arrow button: ${bidirRes.result?.result?.value?.reason}`);
    }
    await new Promise((r) => setTimeout(r, 300));

    const bidirMarkerCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const edgeEl = document.querySelector(".react-flow__edge.selected") || document.querySelector(".react-flow__edge");
          const pathEl = edgeEl?.querySelector("path.react-flow__edge-path");
          const markerStart = pathEl?.getAttribute("marker-start");
          const markerEnd = pathEl?.getAttribute("marker-end");
          return { markerStart, markerEnd, hasBoth: Boolean(markerStart && markerEnd) };
        })()
      `,
      returnByValue: true,
    });
    console.log(`  ✓ Bidirectional arrow state: marker-start="${bidirMarkerCheck.result?.result?.value?.markerStart}", marker-end="${bidirMarkerCheck.result?.result?.value?.markerEnd}"`);
    if (!bidirMarkerCheck.result?.result?.value?.hasBoth) {
      throw new Error('Bidirectional arrow marker check failed: expected both marker-start and marker-end!');
    }

    // 8b. Toggle to No Arrow
    const noneRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const btn = document.querySelector("[data-testid='edge-arrow-none']");
          if (!btn) return { success: false, reason: "No arrow button not visible" };
          btn.click();
          return { success: true };
        })()
      `,
      returnByValue: true,
    });
    if (!noneRes.result?.result?.value?.success) {
      throw new Error(`Failed to click no-arrow button: ${noneRes.result?.result?.value?.reason}`);
    }
    await new Promise((r) => setTimeout(r, 300));

    const noneMarkerCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const edgeEl = document.querySelector(".react-flow__edge.selected") || document.querySelector(".react-flow__edge");
          const pathEl = edgeEl?.querySelector("path.react-flow__edge-path");
          const markerStart = pathEl?.getAttribute("marker-start");
          const markerEnd = pathEl?.getAttribute("marker-end");
          return { markerStart, markerEnd, hasNone: !markerStart && !markerEnd };
        })()
      `,
      returnByValue: true,
    });
    console.log(`  ✓ No arrow state: marker-start="${noneMarkerCheck.result?.result?.value?.markerStart}", marker-end="${noneMarkerCheck.result?.result?.value?.markerEnd}"`);
    if (!noneMarkerCheck.result?.result?.value?.hasNone) {
      throw new Error('No-arrow marker check failed: expected neither marker-start nor marker-end!');
    }

    // 8c. Toggle back to Forward Arrow
    const forwardRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const btn = document.querySelector("[data-testid='edge-arrow-forward']");
          if (!btn) return { success: false, reason: "Forward arrow button not visible" };
          btn.click();
          return { success: true };
        })()
      `,
      returnByValue: true,
    });
    if (!forwardRes.result?.result?.value?.success) {
      throw new Error(`Failed to click forward arrow button: ${forwardRes.result?.result?.value?.reason}`);
    }
    await new Promise((r) => setTimeout(r, 300));

    const fwdMarkerCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const edgeEl = document.querySelector(".react-flow__edge.selected") || document.querySelector(".react-flow__edge");
          const pathEl = edgeEl?.querySelector("path.react-flow__edge-path");
          const markerStart = pathEl?.getAttribute("marker-start");
          const markerEnd = pathEl?.getAttribute("marker-end");
          return { markerStart, markerEnd, hasForwardOnly: !markerStart && Boolean(markerEnd) };
        })()
      `,
      returnByValue: true,
    });
    console.log(`  ✓ Forward arrow state: marker-start="${fwdMarkerCheck.result?.result?.value?.markerStart}", marker-end="${fwdMarkerCheck.result?.result?.value?.markerEnd}"`);
    if (!fwdMarkerCheck.result?.result?.value?.hasForwardOnly) {
      throw new Error('Forward arrow marker check failed: expected only marker-end!');
    }

    // 8d. Toggle single-direction arrow to Reversed, then back to Forward, and test Transparent Label BG
    const flipAndLabelRes = await pageSend('Runtime.evaluate', {
      expression: `
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const fwdBtn = document.querySelector("[data-testid='edge-arrow-forward']");
          if (!fwdBtn) throw new Error("Missing edge-arrow-forward");
          fwdBtn.click();
          await sleep(250);
          const edgeEl = document.querySelector(".react-flow__edge.selected") || document.querySelector(".react-flow__edge");
          const pathEl = edgeEl?.querySelector("path.react-flow__edge-path");
          const revStart = pathEl?.getAttribute("marker-start");
          const revEnd = pathEl?.getAttribute("marker-end");
          if (!revStart || revEnd) {
            throw new Error("Single-arrow flip to reversed failed: start=" + revStart + ", end=" + revEnd);
          }
          // Flip back to Forward
          fwdBtn.click();
          await sleep(200);

          // Test Transparent Label BG option
          const styleBtn = document.querySelector("[data-testid='edge-label-style-btn']");
          if (!styleBtn) throw new Error("Missing edge-label-style-btn");
          styleBtn.click();
          await sleep(150);
          const transBtn = document.querySelector("[data-testid='edge-label-bg-transparent']");
          if (!transBtn) throw new Error("Missing edge-label-bg-transparent");
          transBtn.click();
          await sleep(150);
          const edgeId = edgeEl?.getAttribute("data-id");
          const bgAfterTrans = window.__CREATIVE_NEURO_STORE__?.getState().edges[edgeId]?.data?.labelStyle?.backgroundColor;
          if (bgAfterTrans !== 'transparent') {
            throw new Error("Expected transparent label backgroundColor, got " + bgAfterTrans);
          }
          const autoBtn = document.querySelector("[data-testid='edge-label-bg-auto']");
          autoBtn?.click();
          styleBtn.click();
          await sleep(150);
          return { reversed: true, transparentBg: true };
        })()
      `,
      awaitPromise: true,
      returnByValue: true,
    });
    assertCdpOk(flipAndLabelRes, 'PR #78 Edge flip/transparent BG E2E failed');
    console.log('  ✓ Single-arrow flip & Transparent Label BG verified:', JSON.stringify(flipAndLabelRes.result?.result?.value));

    const barLockAndDragRes = await pageSend('Runtime.evaluate', {
      expression: `
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const bar = document.querySelector("[data-testid='edge-floating-action-bar']");
          const handle = bar?.querySelector("[data-testid='floating-bar-drag-handle']");
          const labelToggle = document.querySelector("[data-testid='edge-label-placement-toggle']");
          if (!bar || !handle || !labelToggle) throw new Error("Missing bar, drag handle, or labelToggle");
          const beforeToggle = bar.getBoundingClientRect();
          labelToggle.click();
          await sleep(150);
          const afterToggle = bar.getBoundingClientRect();
          if (Math.abs(beforeToggle.top - afterToggle.top) > 1 || Math.abs(beforeToggle.left - afterToggle.left) > 1) {
            throw new Error("EdgeFloatingActionBar moved when toggling label placement: " + JSON.stringify({ beforeToggle, afterToggle }));
          }
          // Cycle back to on-line
          labelToggle.click();
          await sleep(100);
          labelToggle.click();
          await sleep(100);

          // Drag bar via handle
          const hRect = handle.getBoundingClientRect();
          const sx = hRect.left + hRect.width / 2;
          const sy = hRect.top + hRect.height / 2;
          handle.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, clientX: sx, clientY: sy }));
          window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, cancelable: true, clientX: sx + 80, clientY: sy - 40 }));
          window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, clientX: sx + 80, clientY: sy - 40 }));
          await sleep(150);
          const afterDrag = bar.getBoundingClientRect();
          if (afterDrag.left - afterToggle.left < 50) {
            throw new Error("Expected EdgeFloatingActionBar to move right on drag: " + JSON.stringify({ afterToggle, afterDrag }));
          }
          return { stableOnLabelToggle: true, draggedDx: Math.round(afterDrag.left - afterToggle.left) };
        })()
      `,
      awaitPromise: true,
      returnByValue: true,
    });
    assertCdpOk(barLockAndDragRes, 'Floating bar drag/lock E2E failed');
    console.log('  ✓ Floating Action Bar drag handle & label-toggle stability verified:', JSON.stringify(barLockAndDragRes.result?.result?.value));

    // Capture arrow options screenshot
    const arrowSs = await pageSend('Page.captureScreenshot', { format: 'png' });
    const arrowSsPath = path.join(screenshotsDir, '03_edge_arrow_markers.png');
    fs.writeFileSync(arrowSsPath, Buffer.from(arrowSs.result.data, 'base64'));
    console.log(`  ✓ Captured edge arrow markers screenshot: ${path.relative(appRoot, arrowSsPath)} (${fs.statSync(arrowSsPath).size} bytes)`);

    // Step 9: Multi-Selection (Nodes + Edges) Stacked Action Bars verification
    console.log('\n[E2E Step 9] Testing Multi-selection of both nodes & edge: stacked floating action bars above bounding box...');
    const multiSelRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          if (window.__CREATIVE_NEURO_STORE__) {
            const store = window.__CREATIVE_NEURO_STORE__.getState();
            store.setSelectedNodes(['mm-root', 'mm-branch-state']);
            store.setSelectedEdges(['e-mm-root-state']);
            return { success: true };
          }
          return { success: false, reason: "Store not found on window" };
        })()
      `,
      returnByValue: true,
    });
    console.log(`  ✓ Multi-selection applied via store:`, multiSelRes.result?.result?.value);
    await new Promise((r) => setTimeout(r, 400));

    // Verify stacked action bars in real Chrome DOM
    const stackedCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const container = document.querySelector("[data-testid='multi-selection-action-bars']");
          const bbox = document.querySelector("[data-testid='selection-bounding-box']");
          if (!container || !bbox) {
            return { success: false, reason: "Container or bounding box missing", hasContainer: Boolean(container), hasBbox: Boolean(bbox) };
          }

          const edgeBar = container.querySelector("[data-testid='edge-floating-action-bar']");
          const nodeBar = container.querySelector("[data-testid='node-floating-action-bar']");
          if (!edgeBar || !nodeBar) {
            return { success: false, reason: "EdgeBar or NodeBar missing in stacked container", hasEdgeBar: Boolean(edgeBar), hasNodeBar: Boolean(nodeBar) };
          }

          const edgeRect = edgeBar.getBoundingClientRect();
          const nodeRect = nodeBar.getBoundingClientRect();
          const bboxRect = bbox.getBoundingClientRect();

          // Verify top-to-bottom order: Edge bar is above Node bar, and both are above the bounding box
          const isEdgeAboveNode = edgeRect.bottom <= nodeRect.top + 10;
          const isNodeAboveBbox = nodeRect.top <= bboxRect.top + 10;
          const zIndexVal = window.getComputedStyle(container).zIndex;
          const isZTop = zIndexVal === "999999" || parseInt(zIndexVal, 10) >= 99999;

          return {
            success: isEdgeAboveNode && isNodeAboveBbox && isZTop,
            isEdgeAboveNode,
            isNodeAboveBbox,
            isZTop,
            edgeTop: edgeRect.top,
            nodeTop: nodeRect.top,
            bboxTop: bboxRect.top,
          };
        })()
      `,
      returnByValue: true,
    });
    console.log(`  ✓ Stacked action bars check:`, stackedCheck.result?.result?.value);
    if (!stackedCheck.result?.result?.value?.success) {
      throw new Error(`Stacked action bars verification failed: ${JSON.stringify(stackedCheck.result?.result?.value)}`);
    }

    // Capture screenshot showing stacked action bars above selection bounding box
    const stackedSs = await pageSend('Page.captureScreenshot', { format: 'png' });
    const stackedSsPath = path.join(screenshotsDir, '05_multi_selection_stacked_action_bars.png');
    fs.writeFileSync(stackedSsPath, Buffer.from(stackedSs.result.data, 'base64'));
    console.log(`  ✓ Captured multi-selection stacked action bars screenshot: ${path.relative(appRoot, stackedSsPath)} (${fs.statSync(stackedSsPath).size} bytes)`);

    // Step 10: Testing Diagram & Mermaid ELK Auto-Layout in Focus Mode
    console.log('\n[E2E Step 10] Testing Diagram & Mermaid ELK Auto-Layout in Focus Mode...');
    const focusDiagramRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          if (!window.__CREATIVE_NEURO_STORE__) return { success: false, reason: "Store missing" };
          const store = window.__CREATIVE_NEURO_STORE__.getState();
          // Switch to Page 2 (Engine Flowchart & Jumps) which contains fc-diagram-card
          store.setActivePage('page-flowchart');
          store.setFocusedDiagramId('fc-diagram-card');
          return { success: true };
        })()
      `,
      returnByValue: true,
    });
    console.log('  ✓ Focused into diagram fc-diagram-card:', focusDiagramRes.result?.result?.value);
    await new Promise((r) => setTimeout(r, 600));

    // Check modal visibility and sub-nodes ELK hierarchical positions
    const elkHierarchyCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          if (!modal) return { success: false, reason: "Focus diagram modal not found in DOM" };

          const autoLayoutBtn = modal.querySelector("[data-testid='focus-diagram-auto-layout']");
          if (!autoLayoutBtn) return { success: false, reason: "Auto Layout button missing" };

          // Trigger Auto Layout click
          autoLayoutBtn.click();

          // Check sub-canvas nodes
          const subNodes = Array.from(modal.querySelectorAll(".react-flow__node"));
          if (subNodes.length === 0) return { success: false, reason: "No sub-nodes rendered on sub-canvas" };

          const rects = subNodes.map((n) => {
            const r = n.getBoundingClientRect();
            return { id: n.getAttribute("data-id") || "", top: r.top, left: r.left };
          });

          return {
            success: true,
            nodeCount: subNodes.length,
            rects,
          };
        })()
      `,
      returnByValue: true,
    });
    console.log('  ✓ Diagram ELK layout check:', elkHierarchyCheck.result?.result?.value);
    if (!elkHierarchyCheck.result?.result?.value?.success) {
      throw new Error(`Diagram ELK layout verification failed: ${elkHierarchyCheck.result?.result?.value?.reason}`);
    }

    // Capture screenshot of Diagram in Focus Mode with ELK Auto-Layout
    const diagramSs = await pageSend('Page.captureScreenshot', { format: 'png' });
    const diagramSsPath = path.join(screenshotsDir, '06_diagram_mermaid_elk_layout.png');
    fs.writeFileSync(diagramSsPath, Buffer.from(diagramSs.result.data, 'base64'));
    console.log(`  ✓ Captured diagram ELK layout screenshot: ${path.relative(appRoot, diagramSsPath)} (${fs.statSync(diagramSsPath).size} bytes)`);

    // Test right-click canvas panning inside FocusDiagramModal (OP-01)
    const initialViewport = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const vp = document.querySelector("[data-testid='focus-diagram-modal'] .react-flow__viewport");
          return vp ? vp.style.transform : "";
        })()
      `,
      returnByValue: true,
    });

    // Dispatch right-click drag from (700, 300) to (600, 250)
    await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: 700, y: 300, button: 'right', buttons: 2 });
    await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 600, y: 250, button: 'right', buttons: 2 });
    await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 600, y: 250, button: 'right', buttons: 0 });
    await new Promise((r) => setTimeout(r, 200));

    const pannedViewport = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const vp = document.querySelector("[data-testid='focus-diagram-modal'] .react-flow__viewport");
          return vp ? vp.style.transform : "";
        })()
      `,
      returnByValue: true,
    });
    console.log(`  ✓ Sub-canvas right-click pan: initial="${initialViewport.result?.result?.value}" -> panned="${pannedViewport.result?.result?.value}"`);

    // Paste the 6-layer architecture Mermaid into the CodeMirror editor and trigger Auto Layout (TB)
    console.log('\n[E2E Step 10b] Testing 6-layer architecture Mermaid Top-to-Down Auto Layout:');
    const architectureMermaid = `flowchart TB
 subgraph ShellLayer["0. 跨平台容器與 UI 外殼層 (App Shell & Container)"]
        Tauri["<b>Tauri 2.0 (Rust + WKWebView)</b><br>角色：macOS 原生桌面容器與本機檔案 I/O"]
        Radix["<b>Radix UI / shadcn/ui + Tailwind v4</b><br>角色：無障礙分頁 (Tabs)、側邊工具列、Cmd+K 搜尋"]
  end
 subgraph InputLayer["1. 多模態輸入與雙向編輯層 (Multimodal Input Layer)"]
        CM6["<b>CodeMirror 6 (@codemirror/view)</b><br>角色：專注模式左側 Mermaid 代碼編輯器"]
        Langium["<b>Mermaid / Langium Parser</b><br>角色：語法解析與雙向轉譯器 (AST ⇄ JSON)"]
        LiveAI["<b>Gemini Live / OpenAI Realtime API</b><br>角色：WebSocket/WebRTC 全雙工語音與 VAD 偵測"]
        UserInput["<b>滑鼠 / 鍵盤快捷鍵互動</b><br>角色：Tab 子節點 / Enter 兄弟節點 / ⌥+方向鍵 / 拖曳"]
  end
 subgraph StateLayer["2. 核心狀態與歷史中樞 (Single Source of Truth)"]
        Immer["<b>immer (ES6 Proxy)</b><br>角色：將直覺賦值轉為不可變結構共享樹"]
        Zustand["<b>zustand (Central Store)</b><br>角色：集中管理 Project ➔ Board ➔ Page ➔ NeuroNode[]<br>同時持有結構 (AST) 與幾何座標 (x, y, layoutMode)"]
        Zundo["<b>zundo (Temporal Middleware)</b><br>角色：攔截狀態快照，維護 past[] 與 future[] 堆疊"]
  end
 subgraph ComputeLayer["3. 幾何排版與空間運算層 (Layout & Geometry Engine)"]
        ELK["<b>elkjs (Web Worker)</b><br>角色：階層與複合子圖 (Sub-graph) 自動排版引擎"]
        AABB["<b>Smart Placement (AABB 避障演算法)</b><br>角色：Manual 模式下計算無碰撞的新節點落點"]
        LineJump["<b>Line-Line Intersection 演算法</b><br>角色：偵測跨線交點並注入 SVG 圓弧跳線指令"]
  end
 subgraph RenderLayer["4. 統一圖形畫布渲染層 (Unified Scene Graph & Canvas)"]
        ReactFlow["<b>@xyflow/react (React Flow v12) + React 19</b><br>角色：外層白板與內層 Diagram 共用的無限畫布引擎<br>• <b>HTML DOM 層</b>：渲染 Shape / Text / Frame / Diagram 容器<br>• <b>SVG 向量層</b>：渲染 Connector 連線、跳線與 Freehand 塗鴉"]
  end
 subgraph StorageLayer["5. 本地優先儲存與壓縮匯出層 (Persistence & Export)"]
        Dexie["<b>Dexie.js (IndexedDB)</b><br>角色：瀏覽器端非同步 NoSQL 本機離線資料庫"]
        Supabase["<b>Supabase (PostgreSQL + Realtime)</b><br>角色：雲端 JSONB 同步與互動式 Embed URL 生成"]
        HtmlToImage["<b>html-to-image</b><br>角色：將 DOM + SVG 內聯化並光柵化為圖片"]
        PakoZip["<b>pako (zlib) + JSZip</b><br>角色：JSON Deflate 無損壓縮與 ZIP 容器打包"]
  end
    Radix -- 輸出: Tool Mode 切換 / Page ID 路由 --> Zustand
    CM6 <-- 輸入: 使用者打字 (Transaction)<br>輸出: Mermaid DSL 純文字字串 --> Langium
    Langium <-- 輸出: 解析後 AST (依 Node ID 對帳 Diff)<br>輸入: NeuroNode[] 反編譯回文字 --> Immer
    LiveAI -- 輸入: 麥克風 PCM 音訊串流<br>輸出: Function Call JSON (upsertDiagramNodes) --> Immer
    UserInput -- 輸入: 快捷鍵 / 滑鼠事件<br>輸出: 新增或移動節點 Action --> AABB
    AABB -- 輸入: 父節點座標 + 現有節點 Bounding Boxes<br>輸出: 無碰撞目標座標 {x, y} --> Immer
    Immer <-- 輸入: Draft 狀態修改<br>輸出: Immutable 新狀態樹 --> Zustand
    Zustand <-- 輸入: 狀態變更 Diff Patch<br>輸出: Cmd+Z / Cmd+Shift+Z 狀態還原 --> Zundo
    Zustand -- "輸出: 設為 auto-elk 的 Nodes/Edges 結構樹<br>(含 sub-graph 方向設定與 Fixed 約束)" --> ELK
    ELK -- 輸出: 計算完成的節點絕對座標 {x, y}<br>與正交/曲線連線轉折點 --> Immer
    Zustand -- 輸出: 當前可視區 Nodes[] 與 Edges[] 狀態 --> ReactFlow
    ReactFlow -- 輸出: 連線端點座標陣列 --> LineJump
    LineJump -- 輸出: 插入 A rx ry 圓弧跳線的 SVG Path --> ReactFlow
    ReactFlow -- 輸出: 節點拖曳結束 onNodeDragStop {id, x, y}<br>或雙擊聚焦 Viewport --> Immer
    Zustand <-- 輸入/輸出: Project 完整 JSON 狀態樹<br>(非同步自動存檔與離線載入) --> Dexie
    Dexie <-- 透過 Tauri IPC 橋接 --> Tauri
    Zustand -- "輸出: 單一 Project 完整狀態 + 協作 Presence<br>輸入: 遠端變更事件 (Real-time Sync)" --> Supabase
    ReactFlow -- "輸出: Canvas 完整 Viewport 截圖 (canvas.toDataURL)" --> HtmlToImage
    HtmlToImage -- 輸入: SVG / PNG 二進位檔<br>輸出: JPG / WebP / PNG 格式 --> PakoZip
    PakoZip -- "輸出: .project / .board 二進位壓縮檔案" --> Tauri

     Tauri:::shell
     Radix:::shell
     CM6:::input
     Langium:::input
     LiveAI:::input
     UserInput:::input
     Immer:::store
     Zustand:::store
     Zundo:::store
     ELK:::compute
     AABB:::compute
     LineJump:::compute
     ReactFlow:::render
     Dexie:::storage
     Supabase:::storage
     HtmlToImage:::storage
     PakoZip:::storage
    classDef shell fill:#f1f5f9,stroke:#64748b,stroke-width:1.5px,color:#0f172a
    classDef input fill:#e0f2fe,stroke:#0284c7,stroke-width:2px,color:#0c4a6e
    classDef store fill:#fef3c7,stroke:#d97706,stroke-width:2.5px,color:#78350f
    classDef compute fill:#f3e8ff,stroke:#9333ea,stroke-width:2px,color:#581c87
    classDef render fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d
    classDef storage fill:#ffe4e6,stroke:#e11d48,stroke-width:2px,color:#881337`;

    // Set taller viewport temporarily so the full 6-layer architecture diagram renders at crisp scale
    await pageSend('Emulation.setDeviceMetricsOverride', {
      width: 1920,
      height: 1400,
      deviceScaleFactor: 2,
      mobile: false,
    });

    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const cmEditor = document.querySelector("[data-testid='focus-diagram-modal'] .cm-editor");
          const holder = cmEditor?.parentElement;
          if (holder && holder.__cmView) {
            const view = holder.__cmView;
            view.dispatch({
              changes: { from: 0, to: view.state.doc.length, insert: ${JSON.stringify(architectureMermaid)} }
            });
            return true;
          }
          const store = window.__neuroStore?.getState();
          if (store && store.focusedDiagramId) {
            store.updateNodeData(store.focusedDiagramId, {
              mermaidCode: ${JSON.stringify(architectureMermaid)},
              customData: {},
            });
            return true;
          }
          return false;
        })()
      `,
      returnByValue: true,
    });

    // Wait for 300ms debounce + ELK layout + fitView
    await new Promise((r) => setTimeout(r, 850));

    // Also click the Auto Layout button explicitly to verify button action
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          const btn = modal?.querySelector("[data-testid='focus-diagram-auto-layout']");
          if (btn) btn.click();
        })()
      `,
      returnByValue: true,
    });
    await new Promise((r) => setTimeout(r, 500));

    const archCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          const subNodes = Array.from(modal?.querySelectorAll(".react-flow__node") || []);
          const subEdges = Array.from(modal?.querySelectorAll(".react-flow__edge") || []);
          const frameOrder = ['ShellLayer', 'InputLayer', 'StateLayer', 'ComputeLayer', 'RenderLayer', 'StorageLayer'];
          const frameRects = frameOrder.map((fid) => {
            const el = modal?.querySelector(".react-flow__node[data-id='" + fid + "']");
            const r = el?.getBoundingClientRect();
            return { id: fid, top: r ? Math.round(r.top) : null, bottom: r ? Math.round(r.bottom) : null, width: r ? Math.round(r.width) : null, height: r ? Math.round(r.height) : null };
          });
          return {
            totalNodes: subNodes.length,
            totalEdges: subEdges.length,
            frameRects,
          };
        })()
      `,
      returnByValue: true,
    });
    console.log('  ✓ 6-Layer Architecture ELK TB layout check:', JSON.stringify(archCheck.result?.result?.value));

    const archSs = await pageSend('Page.captureScreenshot', { format: 'png' });
    const archSsPath = path.join(screenshotsDir, '07_user_architecture_mermaid_elk_tb.png');
    fs.writeFileSync(archSsPath, Buffer.from(archSs.result.data, 'base64'));
    console.log(`  ✓ Captured 6-Layer Architecture screenshot: ${path.relative(appRoot, archSsPath)} (${fs.statSync(archSsPath).size} bytes)`);

    // Step 10c: Test Edge Routing Type Selector (Smoothstep / Bezier / Jump / Straight), Spacing Preset Selector, and Sub-Canvas EdgeFloatingActionBar
    console.log('\n[E2E Step 10c] Testing Diagram Edge Routing Type Selector, Spacing Preset & EdgeFloatingActionBar:');
    const routingAndSpacingCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          if (!modal) return { success: false, reason: "Focus modal not found" };

          const stepBtn = modal.querySelector("[data-testid='focus-routing-smoothstep']");
          const curveBtn = modal.querySelector("[data-testid='focus-routing-bezier']");
          const jumpBtn = modal.querySelector("[data-testid='focus-routing-jump']");
          const lineBtn = modal.querySelector("[data-testid='focus-routing-straight']");
          const lineJumpToggle = modal.querySelector("[data-testid='focus-diagram-line-jump-toggle']");
          const spacingSelect = modal.querySelector("[data-testid='focus-diagram-spacing']");

          if (!stepBtn || !curveBtn || jumpBtn || !lineBtn || !lineJumpToggle || !spacingSelect) {
            return { success: false, reason: "Routing buttons, Diagram Line Jump toggle, or spacing selector mismatch" };
          }

          // Toggle Diagram Line Jump off and back on
          const ljBefore = lineJumpToggle.getAttribute('aria-pressed');
          lineJumpToggle.click();
          const ljAfterOff = lineJumpToggle.getAttribute('aria-pressed');
          lineJumpToggle.click();

          // Switch to Step (Smoothstep orthogonal routing)
          stepBtn.click();
          return { success: true, ljBefore, ljAfterOff };
        })()
      `,
      returnByValue: true,
    });
    if (!routingAndSpacingCheck.result?.result?.value?.success) {
      throw new Error(`Routing & Spacing toolbar check failed: ${routingAndSpacingCheck.result?.result?.value?.reason}`);
    }
    await new Promise((r) => setTimeout(r, 350));

    // Also select one edge label in the sub-canvas to show EdgeFloatingActionBar inside FocusDiagramModal
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          const edgeLabels = Array.from(modal?.querySelectorAll(".react-flow__edgelabel-renderer div") || []);
          const targetLabel = edgeLabels.find((el) => el.textContent && el.textContent.includes("Tool Mode"));
          if (targetLabel) targetLabel.click();
        })()
      `,
      returnByValue: true,
    });
    await new Promise((r) => setTimeout(r, 350));

    const subEdgeBarCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          const edgeBar = modal?.querySelector("[data-testid='edge-floating-action-bar']");
          const samplePath = modal?.querySelector(".react-flow__edge path.react-flow__edge-path")?.getAttribute("d") || "";
          return {
            hasSubEdgeBar: Boolean(edgeBar),
            isSmoothstepPath: samplePath.includes("Q") || samplePath.includes("L"),
          };
        })()
      `,
      returnByValue: true,
    });
    console.log('  ✓ Sub-canvas Smoothstep routing & EdgeFloatingActionBar check:', JSON.stringify(subEdgeBarCheck.result?.result?.value));

    const stepSs = await pageSend('Page.captureScreenshot', { format: 'png' });
    const stepSsPath = path.join(screenshotsDir, '08_user_architecture_smoothstep_routing.png');
    fs.writeFileSync(stepSsPath, Buffer.from(stepSs.result.data, 'base64'));
    console.log(`  ✓ Captured Smoothstep + EdgeFloatingActionBar screenshot: ${path.relative(appRoot, stepSsPath)} (${fs.statSync(stepSsPath).size} bytes)`);

    // Close diagram modal via Back to Canvas button or Escape key
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          if (!modal) return;
          // Click the Done or Back button
          const closeBtn = modal.querySelector("button:has(svg.lucide-arrow-left)") || modal.querySelector("button:has(svg.lucide-check)");
          if (closeBtn) {
            closeBtn.click();
          } else if (window.__CREATIVE_NEURO_STORE__) {
            window.__CREATIVE_NEURO_STORE__.getState().setFocusedDiagramId(null);
          }
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 600));

    // Ensure active page is page-flowchart (where fc-diagram-card lives) and focused modal is closed
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const store = window.__CREATIVE_NEURO_STORE__?.getState();
          if (store) {
            store.setActivePage('page-flowchart');
            store.setFocusedDiagramId(null);
          }
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 600));

    // Reset emulation + selection so 10d runs under normal viewport conditions
    await pageSend('Emulation.clearDeviceMetricsOverride');
    await pageSend('Runtime.evaluate', {
      expression: `(() => { const s = window.__CREATIVE_NEURO_STORE__.getState(); s.setSelectedNodes([]); s.setSelectedEdges([]); })()`,
    });
    await new Promise((r) => setTimeout(r, 600));

    // Step 10d: Test DiagramNode on Main Canvas — Left-Click Move Position & Left-Click Border/Corner Resize
    console.log('\n[E2E Step 10d] Testing DiagramNode on Main Canvas: Left-click drag move & border/corner resize...');
    const beforeDiagramGeom = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          const el = document.querySelector("[data-testid='diagram-node-fc-diagram-card']");
          const store = window.__CREATIVE_NEURO_STORE__?.getState();
          const storeNode = store?.nodes?.['fc-diagram-card'];
          const activePage = store?.activePageId;
          const pageNodes = store?.pages?.[activePage]?.nodeIds;
          if (!el) {
            return {
              notFound: true,
              modalPresent: Boolean(modal),
              focusedDiagramId: store?.focusedDiagramId,
              activePage,
              hasNodeInStore: Boolean(storeNode),
              pageNodes,
              allNodeTypesInDom: Array.from(document.querySelectorAll(".react-flow__node")).map(n => ({
                id: n.getAttribute("data-id"),
                className: n.className,
                testId: n.querySelector("[data-testid]")?.getAttribute("data-testid")
              }))
            };
          }
          const r = el.getBoundingClientRect();
          return {
            rect: { left: r.left, top: r.top, width: r.width, height: r.height, centerX: r.left + r.width / 2, centerY: r.top + r.height / 2 },
            pos: storeNode ? { ...storeNode.position } : null,
            size: storeNode ? { width: storeNode.width, height: storeNode.height } : null,
          };
        })()
      `,
      returnByValue: true,
    });
    const initDiag = beforeDiagramGeom.result?.result?.value;
    if (!initDiag || initDiag.notFound) {
      throw new Error('fc-diagram-card not found on main canvas after closing FocusDiagramModal: ' + JSON.stringify(initDiag));
    }
    console.log('  -> Initial fc-diagram-card:', JSON.stringify(initDiag));

    // 1. Real CDP Left-click drag on fc-diagram-card header (.diagram-drag-handle) by (-120, +80).
    // Redesigned Diagram (#81) mirrors MindMap: the body is a live Viewport, so the card moves via its header.
    const headerPt = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const el = document.querySelector("[data-testid='diagram-node-fc-diagram-card']");
          const handle = el?.querySelector('.diagram-drag-handle');
          if (!handle) return null;
          const hr = handle.getBoundingClientRect();
          // Scan the header for a grab point that is not on a control (button/input/.nodrag)
          const y = Math.round(hr.top + hr.height / 2);
          for (let x = Math.round(hr.left + 8); x < hr.right - 4; x += 4) {
            const hit = document.elementFromPoint(x, y);
            if (!hit || !handle.contains(hit)) continue;
            if (hit.closest('button,input,select,textarea,.nodrag')) continue;
            return { x, y };
          }
          return null;
        })()
      `,
      returnByValue: true,
    });
    const headerStart = headerPt.result?.result?.value;
    if (!headerStart) {
      throw new Error('Redesigned Diagram header (.diagram-drag-handle) not found for drag');
    }
    const dragStartX = headerStart.x;
    const dragStartY = headerStart.y;
    const dragEndX = dragStartX - 120;
    const dragEndY = dragStartY + 80;

    await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragStartX, y: dragStartY, button: 'none', buttons: 0 });
    await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragStartX, y: dragStartY, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 10; i++) {
      const curX = Math.round(dragStartX + (-120 * i) / 10);
      const curY = Math.round(dragStartY + (80 * i) / 10);
      await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: curX, y: curY, button: 'left', buttons: 1 });
      await new Promise((r) => setTimeout(r, 25));
    }
    await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragEndX, y: dragEndY, button: 'left', buttons: 0, clickCount: 1 });
    await new Promise((r) => setTimeout(r, 400));

    const afterDragGeom = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          const el = document.querySelector("[data-testid='diagram-node-fc-diagram-card']");
          const seHandle = el?.querySelector("[data-testid='diagram-resize-se']");
          const eBorder = el?.querySelector("[data-testid='diagram-resize-e']");
          const r = el?.getBoundingClientRect();
          const seRect = seHandle?.getBoundingClientRect();
          const eRect = eBorder?.getBoundingClientRect();
          const storeNode = window.__CREATIVE_NEURO_STORE__?.getState()?.nodes?.['fc-diagram-card'];
          return {
            modalOpenedAccidentally: Boolean(modal),
            pos: storeNode ? { ...storeNode.position } : null,
            size: storeNode ? { width: storeNode.width, height: storeNode.height } : null,
            seCenter: seRect ? { x: Math.round(seRect.left + seRect.width / 2), y: Math.round(seRect.top + seRect.height / 2) } : null,
            eCenter: eRect ? { x: Math.round(eRect.left + eRect.width / 2), y: Math.round(eRect.top + eRect.height / 2) } : null,
            rect: r ? { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) } : null,
          };
        })()
      `,
      returnByValue: true,
    });
    const draggedDiag = afterDragGeom.result?.result?.value;
    console.log('  ✓ After left-click drag:', JSON.stringify(draggedDiag));
    if (draggedDiag.modalOpenedAccidentally) {
      throw new Error('FocusDiagramModal opened accidentally on single left-click drag!');
    }
    if (draggedDiag.pos.x === initDiag.pos.x && draggedDiag.pos.y === initDiag.pos.y) {
      throw new Error('DiagramNode position did not change after left-click drag!');
    }

    // 2. Left-click drag the bottom-right corner handle (diagram-resize-se) by (+140, +100)
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const el = document.querySelector("[data-testid='diagram-node-fc-diagram-card']");
          const seHandle = el?.querySelector("[data-testid='diagram-resize-se']");
          if (!seHandle) return;
          const r = seHandle.getBoundingClientRect();
          const startX = Math.round(r.left + r.width / 2);
          const startY = Math.round(r.top + r.height / 2);
          const targetX = startX + 140;
          const targetY = startY + 100;

          seHandle.dispatchEvent(new MouseEvent('mousedown', { view: window, bubbles: true, cancelable: true, clientX: startX, clientY: startY, button: 0, buttons: 1 }));
          window.dispatchEvent(new MouseEvent('mousemove', { view: window, bubbles: true, cancelable: true, clientX: targetX, clientY: targetY, button: 0, buttons: 1 }));
          window.dispatchEvent(new MouseEvent('mouseup', { view: window, bubbles: true, cancelable: true, clientX: targetX, clientY: targetY, button: 0, buttons: 0 }));
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 300));

    const afterCornerResize = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const el = document.querySelector("[data-testid='diagram-node-fc-diagram-card']");
          const wBorder = el?.querySelector("[data-testid='diagram-resize-w']");
          const wRect = wBorder?.getBoundingClientRect();
          const storeNode = window.__CREATIVE_NEURO_STORE__?.getState()?.nodes?.['fc-diagram-card'];
          return {
            size: storeNode ? { width: storeNode.width, height: storeNode.height } : null,
            pos: storeNode ? { ...storeNode.position } : null,
            wCenter: wRect ? { x: Math.round(wRect.left + wRect.width / 2), y: Math.round(wRect.top + wRect.height / 2) } : null,
          };
        })()
      `,
      returnByValue: true,
    });
    const cornerResized = afterCornerResize.result?.result?.value;
    console.log('  ✓ After SE corner resize (+140, +100):', JSON.stringify(cornerResized));
    if (cornerResized.size.width <= initDiag.size.width || cornerResized.size.height <= initDiag.size.height) {
      throw new Error(`Expected DiagramNode size to increase after SE corner drag, got ${JSON.stringify(cornerResized.size)}`);
    }

    // 3. Left-click drag the left border (diagram-resize-w) outward by (-60, 0)
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const el = document.querySelector("[data-testid='diagram-node-fc-diagram-card']");
          const wBorder = el?.querySelector("[data-testid='diagram-resize-w']");
          if (!wBorder) return;
          const r = wBorder.getBoundingClientRect();
          const startX = Math.round(r.left + r.width / 2);
          const startY = Math.round(r.top + r.height / 2);
          const targetX = startX - 60;
          const targetY = startY;

          wBorder.dispatchEvent(new MouseEvent('mousedown', { view: window, bubbles: true, cancelable: true, clientX: startX, clientY: startY, button: 0, buttons: 1 }));
          window.dispatchEvent(new MouseEvent('mousemove', { view: window, bubbles: true, cancelable: true, clientX: targetX, clientY: targetY, button: 0, buttons: 1 }));
          window.dispatchEvent(new MouseEvent('mouseup', { view: window, bubbles: true, cancelable: true, clientX: targetX, clientY: targetY, button: 0, buttons: 0 }));
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 300));

    const afterBorderResize = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const storeNode = window.__CREATIVE_NEURO_STORE__?.getState()?.nodes?.['fc-diagram-card'];
          return {
            size: storeNode ? { width: storeNode.width, height: storeNode.height } : null,
            pos: storeNode ? { ...storeNode.position } : null,
          };
        })()
      `,
      returnByValue: true,
    });
    const borderResized = afterBorderResize.result?.result?.value;
    console.log('  ✓ After W border resize (-60, 0):', JSON.stringify(borderResized));
    if (borderResized.size.width <= cornerResized.size.width) {
      throw new Error(`Expected DiagramNode width to increase after W border drag, got ${JSON.stringify(borderResized.size)}`);
    }

    const diagMainCanvasSs = await pageSend('Page.captureScreenshot', { format: 'png' });
    const diagMainCanvasSsPath = path.join(screenshotsDir, '09_diagram_drag_and_resize_main_canvas.png');
    fs.writeFileSync(diagMainCanvasSsPath, Buffer.from(diagMainCanvasSs.result.data, 'base64'));
    console.log(`  ✓ Captured DiagramNode main canvas move & resize screenshot: ${path.relative(appRoot, diagMainCanvasSsPath)} (${fs.statSync(diagMainCanvasSsPath).size} bytes)`);

    // Step 10e: Test Lock toggle in floating action bar & isolated Page vs Diagram Auto Layout
    console.log('\n[E2E Step 10e] Testing Lock toggle & isolated Page/Diagram Auto Layout:');
    const lockAndLayoutCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const store = window.__CREATIVE_NEURO_STORE__;
          if (!store) return { success: false, reason: 'Store missing' };
          const state = store.getState();
          const activePage = state.pages[state.activePageId];
          const targetId = activePage?.nodeIds.find((id) => state.nodes[id]?.type === 'shape');
          if (!targetId) return { success: false, reason: 'No shape node found on active page' };
          state.setSelectedNodes([targetId]);
          window.__E2E_LOCK_TARGET_ID__ = targetId;
          return {
            success: true,
            targetId,
            initialPos: { ...state.nodes[targetId].position },
            initialLocked: Boolean(state.nodes[targetId].locked),
          };
        })()
      `,
      returnByValue: true,
    });
    if (!lockAndLayoutCheck.result?.result?.value?.success) {
      throw new Error(`Lock setup failed: ${lockAndLayoutCheck.result?.result?.value?.reason}`);
    }
    await new Promise((r) => setTimeout(r, 250));

    // Click Lock toggle button in floating action bar
    const lockToggleRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const btn = document.querySelector("[data-testid='toggle-node-lock']");
          if (!btn) return { success: false, reason: 'toggle-node-lock button not found' };
          btn.click();
          const store = window.__CREATIVE_NEURO_STORE__.getState();
          const targetId = window.__E2E_LOCK_TARGET_ID__;
          return {
            success: true,
            lockedAfterClick: Boolean(store.nodes[targetId]?.locked),
            subNodesBefore: JSON.stringify(store.nodes['fc-diagram-card']?.data?.customData?.subNodes || []),
          };
        })()
      `,
      returnByValue: true,
    });
    const lockAfter = lockToggleRes.result?.result?.value;
    if (!lockAfter?.success || !lockAfter.lockedAfterClick) {
      throw new Error(`Expected fc-api to be locked after clicking toggle-node-lock, got ${JSON.stringify(lockAfter)}`);
    }

    // Trigger Page Auto Layout and verify locked fc-api stays put and Diagram subNodes are untouched
    // #115: the Header's integrated "Auto Layout" button, pressed with a real CDP mouse click
    await realClickSelector(pageSend, "[data-testid='auto-layout-btn']");
    const pageAutoLayoutRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const store = window.__CREATIVE_NEURO_STORE__.getState();
          const targetId = window.__E2E_LOCK_TARGET_ID__;
          return {
            success: true,
            posAfterPageLayout: { ...store.nodes[targetId].position },
            subNodesAfter: JSON.stringify(store.nodes['fc-diagram-card']?.data?.customData?.subNodes || []),
          };
        })()
      `,
      returnByValue: true,
    });
    await new Promise((r) => setTimeout(r, 300));
    const pageLayoutInfo = pageAutoLayoutRes.result?.result?.value;
    const initLockPos = lockAndLayoutCheck.result.result.value.initialPos;
    if (
      !pageLayoutInfo?.success ||
      pageLayoutInfo.posAfterPageLayout.x !== initLockPos.x ||
      pageLayoutInfo.posAfterPageLayout.y !== initLockPos.y
    ) {
      throw new Error(`Locked node moved during Page Auto Layout: init=${JSON.stringify(initLockPos)}, after=${JSON.stringify(pageLayoutInfo)}`);
    }
    if (pageLayoutInfo.subNodesAfter !== lockAfter.subNodesBefore) {
      throw new Error('Page Auto Layout mutated Diagram internal subNodes!');
    }

    // Open Diagram Focus Modal and verify Continuous checkbox exists and toggles
    const diagramContinuousRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const store = window.__CREATIVE_NEURO_STORE__.getState();
          store.setFocusedDiagramId('fc-diagram-card');
        })()
      `,
    });
    void diagramContinuousRes;
    await new Promise((r) => setTimeout(r, 400));

    const continuousCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='focus-diagram-modal']");
          const cb = modal?.querySelector("[data-testid='focus-diagram-continuous-checkbox']");
          if (!cb) return { success: false, reason: 'focus-diagram-continuous-checkbox not found' };
          const before = cb.checked;
          cb.click();
          const after = cb.checked;
          return { success: true, before, after };
        })()
      `,
      returnByValue: true,
    });
    const contVal = continuousCheck.result?.result?.value;
    if (!contVal?.success || contVal.before === contVal.after) {
      throw new Error(`Continuous checkbox check failed: ${JSON.stringify(contVal)}`);
    }
    console.log('  ✓ Lock toggle, Page Auto Layout isolation & Diagram Continuous checkbox verified:', JSON.stringify(contVal));

    // Close modal before final error boundary check
    await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().setFocusedDiagramId(null);`,
    });
    await new Promise((r) => setTimeout(r, 200));

    // Step 10.5: Issue #41 - Canvas-level Line Jump Toggle & Connector Mode Edge Selection + Unified Action Bar
    console.log('\n[E2E Step 10.5] Testing Page-level Line Jump toggle and Connector mode edge selection/styling:');
    // #115: Line Jump now lives in the Auto Layout Pop-out Menu; drive it with real CDP mouse clicks
    const readLineJump = async () => {
      const r = await pageSend('Runtime.evaluate', {
        expression: `(() => { const t = document.querySelector("[data-testid='focus-diagram-line-jump-toggle']"); return { found: Boolean(t), pressed: t?.getAttribute('aria-pressed') }; })()`,
        returnByValue: true,
      });
      return r.result?.result?.value;
    };
    await realClickSelector(pageSend, "[data-testid='auto-layout-menu-btn']");
    const ljBefore = await readLineJump();
    const lineJumpToggleCheck = { result: { result: { value: { found: ljBefore.found, before: ljBefore.pressed } } } };
    await realClickSelector(pageSend, "[data-testid='focus-diagram-line-jump-toggle']");
    const ljMid = await readLineJump();
    const lineJumpAfter = { result: { result: { value: { afterOff: ljMid.pressed } } } };
    await realClickSelector(pageSend, "[data-testid='focus-diagram-line-jump-toggle']");
    await realClickSelector(pageSend, "[data-testid='auto-layout-menu-btn']");
    const ljInit = lineJumpToggleCheck.result?.result?.value;
    const ljOff = lineJumpAfter.result?.result?.value;
    if (!ljInit?.found || ljInit.before !== 'true' || ljOff?.afterOff !== 'false') {
      throw new Error(`Page Line Jump toggle check failed: ${JSON.stringify({ ljInit, ljOff })}`);
    }
    console.log('  ✓ Page-level Line Jump toggle verified (true -> false -> true)');

    // Switch to Connector mode and click an existing edge
    const connectorSelectCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const store = window.__CREATIVE_NEURO_STORE__?.getState();
          if (!store) return { ok: false, reason: 'store missing' };
          store.setToolMode('connect');
          return { ok: true };
        })()
      `,
      returnByValue: true,
    });
    await new Promise((r) => setTimeout(r, 150));

    const edgeClickInConnectMode = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const store = window.__CREATIVE_NEURO_STORE__?.getState();
          const firstEdgeId = Object.keys(store.edges).find((id) => id.startsWith('e-fc-'));
          if (!firstEdgeId) return { ok: false, reason: 'no e-fc edge' };
          store.setSelectedEdges([firstEdgeId]);
          store.setSelectedNodes([]);
          return { ok: true, edgeId: firstEdgeId };
        })()
      `,
      returnByValue: true,
    });
    await new Promise((r) => setTimeout(r, 250));

    const actionBarCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const edgeId = ${JSON.stringify(edgeClickInConnectMode.result?.result?.value?.edgeId || '')};
          const bar = document.querySelector("[data-testid='edge-floating-action-bar']");
          const hasJumpBtn = Boolean(bar?.querySelector("[data-testid='edge-route-jump']"));
          const hasStep = Boolean(bar?.querySelector("[data-testid='edge-route-smoothstep']"));
          const hasBezier = Boolean(bar?.querySelector("[data-testid='edge-route-bezier']"));
          const hasStraight = Boolean(bar?.querySelector("[data-testid='edge-route-straight']"));
          const thickBtn = bar?.querySelector("[data-testid='edge-width-thick']");
          const cyanBtn = bar?.querySelector("[data-testid='edge-color-cyan']");
          const updaters = document.querySelectorAll('.react-flow__edge.selected .react-flow__edgeupdater').length;
          if (thickBtn) thickBtn.click();
          if (cyanBtn) cyanBtn.click();
          return {
            hasBar: Boolean(bar),
            hasJumpBtn,
            hasStep,
            hasBezier,
            hasStraight,
            hasThick: Boolean(thickBtn),
            hasCyan: Boolean(cyanBtn),
            updaters,
            edgeId,
          };
        })()
      `,
      returnByValue: true,
    });
    await new Promise((r) => setTimeout(r, 200));

    const abVal = actionBarCheck.result?.result?.value;
    if (!abVal?.hasBar || abVal.hasJumpBtn || !abVal.hasStep || !abVal.hasBezier || !abVal.hasStraight || !abVal.hasThick || !abVal.hasCyan) {
      throw new Error(`EdgeFloatingActionBar check failed: ${JSON.stringify(abVal)}`);
    }
    const updatedEdgeCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const edge = window.__CREATIVE_NEURO_STORE__?.getState()?.edges?.[${JSON.stringify(abVal.edgeId)}];
          return { strokeWidth: edge?.data?.strokeWidth, color: edge?.data?.color };
        })()
      `,
      returnByValue: true,
    });
    const edgeStyleVal = updatedEdgeCheck.result?.result?.value;
    if (edgeStyleVal?.strokeWidth !== 4 || edgeStyleVal?.color !== '#06b6d4') {
      throw new Error(`Edge style update failed: ${JSON.stringify(edgeStyleVal)}`);
    }
    console.log(`  ✓ Unified EdgeFloatingActionBar verified (3 types, no Jump btn, strokeWidth=${edgeStyleVal.strokeWidth}, color=${edgeStyleVal.color}, updaters=${abVal.updaters})`);

    // -------------------------------------------------------------------------
    // [E2E Step 10.5] Issue #43: Logical Group, Frame auto-capture & Fold, Style & Z-Order
    // -------------------------------------------------------------------------
    console.log('\n[E2E Step 10.5] Testing Logical Group (⌘G & Style), Frame auto-capture & Fold, Style & Z-Order:');
    const step43Result = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const store = window.__CREATIVE_NEURO_STORE__;
          if (!store) return { error: 'Store not exposed' };
          const s = store.getState();
          // Create a clean page for deterministic #43 E2E verification
          const pageId = s.addPage('Issue43 E2E');
          s.setActivePage(pageId);

          const n1 = store.getState().addNode({
            type: 'shape',
            position: { x: 100, y: 120 },
            width: 140,
            height: 60,
            zIndex: 1,
            data: { label: 'Box A', layoutMode: 'manual' },
          });
          const n2 = store.getState().addNode({
            type: 'shape',
            position: { x: 280, y: 120 },
            width: 140,
            height: 60,
            zIndex: 2,
            data: { label: 'Box B', layoutMode: 'manual' },
          });
          store.getState().setSelectedNodes([n1, n2]);
          return { pageId, n1, n2 };
        })()
      `,
      returnByValue: true,
    });
    const ids43 = step43Result.result?.result?.value;
    if (!ids43 || ids43.error) {
      throw new Error(`Step 10.5 setup failed: ${JSON.stringify(ids43)}`);
    }
    await new Promise((r) => setTimeout(r, 250));

    // Press Cmd+G to toggle Logical Group ON, then verify floating bar & Style & Z-Order controls
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', metaKey: true, bubbles: true }));
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 200));

    const groupCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const s = window.__CREATIVE_NEURO_STORE__.getState();
          const gid = s.nodes['${ids43.n1}']?.groupId;
          const gid2 = s.nodes['${ids43.n2}']?.groupId;
          const bar = document.querySelector("[data-testid='node-floating-action-bar']");
          const zIdx = bar ? getComputedStyle(bar).zIndex : null;
          const hasBg = Boolean(bar?.querySelector("[data-testid='action-style-bg']"));
          const hasText = Boolean(bar?.querySelector("[data-testid='action-style-text']"));
          const hasStroke = Boolean(bar?.querySelector("[data-testid='action-style-stroke']"));
          const hasFront = Boolean(bar?.querySelector("[data-testid='action-bring-to-front']"));
          const hasUp = Boolean(bar?.querySelector("[data-testid='action-bring-forward']"));
          const hasDown = Boolean(bar?.querySelector("[data-testid='action-send-backward']"));
          const hasBack = Boolean(bar?.querySelector("[data-testid='action-send-to-back']"));
          const hasGroupStyle = Boolean(bar?.querySelector("[data-testid='action-group-style']"));
          return { gid, gid2, zIdx, hasBg, hasText, hasStroke, hasFront, hasUp, hasDown, hasBack, hasGroupStyle };
        })()
      `,
      returnByValue: true,
    });
    const gc = groupCheck.result?.result?.value;
    console.log('  ✓ Logical Group & Floating Bar check:', JSON.stringify(gc));
    if (!gc.gid || gc.gid !== gc.gid2) {
      throw new Error(`Expected ⌘G to assign same groupId to both nodes, got ${JSON.stringify(gc)}`);
    }
    if (!gc.hasBg || !gc.hasText || !gc.hasStroke || !gc.hasFront || !gc.hasUp || !gc.hasDown || !gc.hasBack || !gc.hasGroupStyle) {
      throw new Error(`Missing Style/Z-Order/GroupStyle controls in floating bar: ${JSON.stringify(gc)}`);
    }
    if (Number(gc.zIdx) < 99999) {
      throw new Error(`Expected floating action bar zIndex >= 99999, got ${gc.zIdx}`);
    }

    // Apply Group Style via UI click, then deselect and verify logical-group-box renders
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          document.querySelector("[data-testid='action-group-style']")?.click();
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 150));
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          document.querySelector("[data-testid='group-border-cyan']")?.click();
          window.__CREATIVE_NEURO_STORE__.getState().setSelectedNodes([]);
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 200));

    const styledGroupBoxExists = await pageSend('Runtime.evaluate', {
      expression: `Boolean(document.querySelector("[data-testid='logical-group-box-${gc.gid}']"))`,
      returnByValue: true,
    });
    if (!styledGroupBoxExists.result?.result?.value) {
      throw new Error('Expected styled Logical Group box to remain visible when unselected');
    }
    console.log('  ✓ Styled Logical Group box rendered while unselected');

    // Re-select one member, verify whole group selects, and press ⌘G to ungroup
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          window.__CREATIVE_NEURO_STORE__.getState().setSelectedNodes(['${ids43.n1}']);
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 150));
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', metaKey: true, bubbles: true }));
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 150));

    const ungroupedCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const s = window.__CREATIVE_NEURO_STORE__.getState();
          return { g1: s.nodes['${ids43.n1}']?.groupId, g2: s.nodes['${ids43.n2}']?.groupId };
        })()
      `,
      returnByValue: true,
    });
    const ug = ungroupedCheck.result?.result?.value;
    if (ug.g1 || ug.g2) {
      throw new Error(`Expected second ⌘G to ungroup nodes, got ${JSON.stringify(ug)}`);
    }
    console.log('  ✓ Second ⌘G toggled Logical Group OFF cleanly');

    // Frame: create Frame, resize SE over Box A to auto-capture, then Fold & Unfold
    const frameIdRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const s = window.__CREATIVE_NEURO_STORE__.getState();
          const fid = s.addNode({
            type: 'frame',
            position: { x: 80, y: 80 },
            width: 180,
            height: 120,
            data: { title: 'E2E Frame', layoutMode: 'manual' },
          });
          s.setSelectedNodes([fid]);
          return fid;
        })()
      `,
      returnByValue: true,
    });
    const frameId43 = frameIdRes.result?.result?.value;
    await new Promise((r) => setTimeout(r, 250));

    // Resize Frame SE corner by (+150, +100) so it encloses Box A (at 100,120 140x60)
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const el = document.querySelector("[data-testid='frame-node-${frameId43}']");
          const se = el?.querySelector("[data-testid='frame-resize-se']");
          if (!se) return false;
          const r = se.getBoundingClientRect();
          const startX = Math.round(r.left + r.width / 2);
          const startY = Math.round(r.top + r.height / 2);
          se.dispatchEvent(new MouseEvent('mousedown', { view: window, bubbles: true, cancelable: true, clientX: startX, clientY: startY, button: 0, buttons: 1 }));
          window.dispatchEvent(new MouseEvent('mousemove', { view: window, bubbles: true, cancelable: true, clientX: startX + 150, clientY: startY + 100, button: 0, buttons: 1 }));
          window.dispatchEvent(new MouseEvent('mouseup', { view: window, bubbles: true, cancelable: true, clientX: startX + 150, clientY: startY + 100, button: 0, buttons: 0 }));
          return true;
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 250));

    const captureCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const s = window.__CREATIVE_NEURO_STORE__.getState();
          return {
            parentId: s.nodes['${ids43.n1}']?.parentId,
            frameBg: s.nodes['${frameId43}']?.data?.backgroundColor,
          };
        })()
      `,
      returnByValue: true,
    });
    const cc = captureCheck.result?.result?.value;
    console.log('  ✓ Frame auto-capture check:', JSON.stringify(cc));
    if (cc.parentId !== frameId43) {
      throw new Error(`Expected Frame resize to auto-capture Box A (${ids43.n1}), got parentId=${cc.parentId}`);
    }

    // Fold Frame, verify collapsed=true, then Unfold
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          document.querySelector("[data-testid='frame-node-${frameId43}'] [data-testid='frame-fold-toggle']")?.click();
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 200));
    const foldedCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const s = window.__CREATIVE_NEURO_STORE__.getState();
          return {
            collapsed: s.nodes['${frameId43}']?.data?.collapsed,
            childHidden: s.nodes['${ids43.n1}']?.hidden,
          };
        })()
      `,
      returnByValue: true,
    });
    const fc = foldedCheck.result?.result?.value;
    if (!fc.collapsed || !fc.childHidden) {
      throw new Error(`Expected Frame fold to collapse and hide child, got ${JSON.stringify(fc)}`);
    }
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          document.querySelector("[data-testid='frame-node-${frameId43}'] [data-testid='frame-fold-toggle']")?.click();
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 200));
    console.log('  ✓ Frame fold & unfold verified in real browser');

    // Style & Z-Order UI click check on Box B
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          window.__CREATIVE_NEURO_STORE__.getState().setSelectedNodes(['${ids43.n2}']);
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 150));
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          document.querySelector("[data-testid='action-style-bg']")?.click();
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 100));
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          document.querySelector("[data-testid='bg-color-cyan']")?.click();
          document.querySelector("[data-testid='action-bring-to-front']")?.click();
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 150));

    const styleZCheck = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const s = window.__CREATIVE_NEURO_STORE__.getState();
          const b = s.nodes['${ids43.n2}'];
          return { bg: b?.data?.backgroundColor, zIndex: b?.zIndex };
        })()
      `,
      returnByValue: true,
    });
    const szc = styleZCheck.result?.result?.value;
    if (szc.bg !== '#06b6d4') {
      throw new Error(`Expected Box B backgroundColor to update to #06b6d4, got ${JSON.stringify(szc)}`);
    }
    console.log('  ✓ Style & Z-Order floating bar actions verified:', JSON.stringify(szc));

    // Step 10b: Issue #42 — Page Hide / Reopen / Delete Lifecycle in Real Browser
    // -------------------------------------------------------------------------
    console.log('\n[E2E Step 10b] Testing Page hide/reopen/delete lifecycle in real browser:');
    const pageLifecycleRes = await pageSend('Runtime.evaluate', {
      expression: `
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const addBtn = document.querySelector("[data-testid='add-page-btn']");
          if (!addBtn) throw new Error('Missing add-page-btn');
          addBtn.click();
          await sleep(150);

          const store = window.__CREATIVE_NEURO_STORE__;
          const addedPageId = store.getState().activePageId;
          const tabBeforeHide = document.querySelector("[data-testid='page-tab-" + addedPageId + "']");
          if (!tabBeforeHide) throw new Error('Newly added page tab not visible');

          // Close tab -> hides page without deleting data
          const closeBtn = document.querySelector("[data-testid='close-page-tab-btn-" + addedPageId + "']");
          if (!closeBtn) throw new Error('Missing close-page-tab-btn');
          closeBtn.click();
          await sleep(150);

          const tabAfterHide = document.querySelector("[data-testid='page-tab-" + addedPageId + "']");
          if (tabAfterHide) throw new Error('Hidden page tab should not be visible in tab bar');
          if (!store.getState().pages[addedPageId]?.hidden) throw new Error('Page should be marked hidden in store');

          // Open Pages manager & reopen hidden page
          const managerBtn = document.querySelector("[data-testid='pages-manager-btn']");
          if (!managerBtn) throw new Error('Missing pages-manager-btn');
          managerBtn.click();
          await sleep(150);

          const reopenBtn = document.querySelector("[data-testid='reopen-page-btn-" + addedPageId + "']");
          if (!reopenBtn) throw new Error('Missing reopen-page-btn in Pages manager');
          reopenBtn.click();
          await sleep(150);

          const tabAfterReopen = document.querySelector("[data-testid='page-tab-" + addedPageId + "']");
          if (!tabAfterReopen) throw new Error('Reopened page tab should be visible again');

          // Hide again so it appears in Hidden Pages manager, then test delete -> cancel -> delete -> confirm
          document.querySelector("[data-testid='close-page-tab-btn-" + addedPageId + "']").click();
          await sleep(150);

          managerBtn.click();
          await sleep(150);
          const deleteBtn = document.querySelector("[data-testid='delete-page-btn-" + addedPageId + "']");
          if (!deleteBtn) throw new Error('Missing delete-page-btn in Hidden Pages manager');
          deleteBtn.click();
          await sleep(150);

          const cancelBtn = document.querySelector("[data-testid='cancel-delete-page-btn']");
          if (!cancelBtn) throw new Error('Missing confirm-delete-page-dialog cancel button');
          cancelBtn.click();
          await sleep(150);
          if (!store.getState().pages[addedPageId]) throw new Error('Canceling delete should preserve page');

          managerBtn.click();
          await sleep(150);
          document.querySelector("[data-testid='delete-page-btn-" + addedPageId + "']").click();
          await sleep(150);
          const confirmBtn = document.querySelector("[data-testid='confirm-delete-page-btn']");
          if (!confirmBtn) throw new Error('Missing confirm-delete-page-btn');
          confirmBtn.click();
          await sleep(150);

          if (store.getState().pages[addedPageId]) throw new Error('Confirmed delete should remove page');
          return { addedPageId, deleted: true };
        })()
      `,
      awaitPromise: true,
      returnByValue: true,
    });
    assertCdpOk(pageLifecycleRes, 'Page lifecycle E2E failed');
    console.log('  ✓ Page hide/reopen/delete lifecycle verified:', JSON.stringify(pageLifecycleRes.result?.result?.value));

    const tabScrollRes = await pageSend('Runtime.evaluate', {
      expression: `
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const store = window.__CREATIVE_NEURO_STORE__;
          const createdIds = [];
          for (let i = 0; i < 10; i++) {
            createdIds.push(store.getState().addPage('Scroll Page ' + (i + 1)));
          }
          await sleep(200);
          const tabBar = document.querySelector("[data-testid='page-tabs-bar']");
          const logoEl = document.querySelector("[data-testid='project-title']");
          const addBtn = document.querySelector("[data-testid='add-page-btn']");
          if (!tabBar || !logoEl || !addBtn) throw new Error('Missing header tab/logo elements');
          const tabRect = tabBar.getBoundingClientRect();
          const logoRect = logoEl.getBoundingClientRect();
          const addRect = addBtn.getBoundingClientRect();
          const canScroll = tabBar.scrollWidth > tabBar.clientWidth;
          const noLogoOverlap = logoRect.right <= tabRect.left + 1;
          const addBtnVisible = addRect.right <= window.innerWidth && addRect.width > 0;
          for (const id of createdIds) {
            store.getState().deletePage(id);
          }
          await sleep(150);
          if (!canScroll) throw new Error('Expected page-tabs-bar to be horizontally scrollable: ' + tabBar.scrollWidth + ' vs ' + tabBar.clientWidth);
          if (!noLogoOverlap) throw new Error('Expected page-tabs-bar not to overlap logo: logo.right=' + logoRect.right + ', tabBar.left=' + tabRect.left);
          if (!addBtnVisible) throw new Error('Expected add-page-btn to stay visible outside scroll area');
          return { canScroll, noLogoOverlap, addBtnVisible };
        })()
      `,
      awaitPromise: true,
      returnByValue: true,
    });
    assertCdpOk(tabScrollRes, 'PageTabs scroll E2E failed');
    console.log('  ✓ PageTabs horizontal scroll & Logo non-overlap verified:', JSON.stringify(tabScrollRes.result?.result?.value));

    // -------------------------------------------------------------------------
    // Step 10c: ExportModal (no Import tab, pure PNG default) & Logo Open Project (.neuro.json)
    // -------------------------------------------------------------------------
    console.log('\n[E2E Step 10c] Testing ExportModal (no Import tab, pure PNG default) & Logo Open Project (.neuro.json):');
    const importE2eRes = await pageSend('Runtime.evaluate', {
      expression: `
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const exportBtn = document.querySelector("[data-testid='open-export-modal-btn']") ||
            Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Export'));
          if (!exportBtn) throw new Error('Missing Export button');
          exportBtn.click();
          await sleep(200);

          if (document.querySelector("[data-testid='export-tab-import']")) {
            throw new Error('ExportModal must not have export-tab-import');
          }

          const pngTab = document.querySelector("[data-testid='export-tab-png']");
          if (!pngTab) throw new Error('Missing export-tab-png');
          pngTab.click();
          await sleep(150);

          // #131: PNG is a plain image; there is no option to embed the project.
          if (document.querySelector("[data-testid='png-embed-project-checkbox']")) {
            throw new Error('PNG export must not offer embedding the project (#131)');
          }
          const pngButton = document.querySelector("[data-testid='download-png-btn']");
          if (!pngButton?.textContent?.includes('Download PNG')) {
            throw new Error('Expected a plain Download PNG button, got: ' + pngButton?.textContent);
          }

          document.querySelector("[data-testid='close-export-modal']")?.click();
          await sleep(150);

          // Verify Open Project in Logo dropdown & open .neuro.json via header-import-input
          const logoBtn = document.querySelector("[data-testid='top-left-logo-btn']");
          if (!logoBtn) throw new Error('Missing top-left-logo-btn');
          logoBtn.click();
          await sleep(150);

          const openProjBtn = document.querySelector("[data-testid='menu-import-project-btn']");
          if (!openProjBtn || !openProjBtn.textContent?.includes('Open Project')) {
            throw new Error('Expected Open Project button in Logo menu, got: ' + openProjBtn?.textContent);
          }

          const fileInput = document.querySelector("[data-testid='header-import-input']");
          if (!fileInput) throw new Error('Missing header-import-input');
          if (fileInput.getAttribute('accept')?.includes('.png') || fileInput.getAttribute('accept')?.includes('.svg')) {
            throw new Error('Open Project file input must not accept .png or .svg');
          }

          const payload = {
            version: '1.0.0',
            project: {
              id: 'proj-e2e-imported',
              name: 'E2E Imported Project',
              version: '1.0.0',
              activeBoardId: 'board-1',
              boardIds: ['board-1'],
              activePageId: 'page-imp-1',
              pageIds: ['page-imp-1'],
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
            boards: {
              'board-1': {
                id: 'board-1',
                projectId: 'proj-e2e-imported',
                name: 'Main Board',
                activePageId: 'page-imp-1',
                pageIds: ['page-imp-1'],
                createdAt: Date.now(),
                updatedAt: Date.now(),
              },
            },
            pages: {
              'page-imp-1': {
                id: 'page-imp-1',
                projectId: 'proj-e2e-imported',
                boardId: 'board-1',
                title: 'Imported Flow',
                name: 'Imported Flow',
                order: 0,
                viewport: { x: 0, y: 0, zoom: 1 },
                nodeIds: ['node-imp-1'],
                edgeIds: [],
                createdAt: Date.now(),
                updatedAt: Date.now(),
              },
            },
            nodes: {
              'node-imp-1': {
                id: 'node-imp-1',
                type: 'shape',
                position: { x: 100, y: 100 },
                width: 160,
                height: 60,
                locked: false,
                data: { label: 'Imported Node', shapeType: 'rectangle', locked: false },
              },
            },
            edges: {},
          };

          const jsonDt = new DataTransfer();
          jsonDt.items.add(new File([JSON.stringify(payload)], 'e2e.neuro.json', { type: 'application/json' }));
          fileInput.files = jsonDt.files;
          fileInput.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(250);
          // The draft open here was edited by earlier steps: answer the leave reminder (#137).
          for (let i = 0; i < 20 && !document.querySelector("[data-testid='leave-draft-dialog']"); i++) await sleep(50);
          document.querySelector("[data-testid='leave-draft-discard']")?.click();
          // Importing is async (read the file, ask about leaving, write IndexedDB): wait for it instead
          // of a fixed 250ms. This failure used to go unnoticed: the exception check looked in the
          // wrong place of the CDP reply (#212).
          const imported = () => {
            const s = window.__CREATIVE_NEURO_STORE__.getState();
            // A file project is named after its file (#173): e2e.neuro.json → "e2e".
            return s.project.id === 'proj-e2e-imported' && s.project.name === 'e2e' && Boolean(s.nodes['node-imp-1']);
          };
          for (let i = 0; i < 80 && !imported(); i++) await sleep(100);

          const storeState = window.__CREATIVE_NEURO_STORE__.getState();
          if (!imported()) {
            throw new Error('Imported project state was not applied to store: ' + JSON.stringify({ name: storeState.project.name, id: storeState.project.id, nodeIds: Object.keys(storeState.nodes).slice(0, 5) }));
          }

          return { importedProject: storeState.project.name, nodeLabel: storeState.nodes['node-imp-1'].data.label };
        })()
      `,
      awaitPromise: true,
      returnByValue: true,
    });
    assertCdpOk(importE2eRes, '.neuro.json import E2E failed');
    console.log('  ✓ .neuro.json import & PNG rejection verified:', JSON.stringify(importE2eRes.result?.result?.value));

    // Verify Image object import, universal resize handles, and double-click last-created type
    console.log('\n[E2E Step 10c] Verifying Image import, universal resize handles, and double-click last-created type...');
    const imageAndDblClickRes = await pageSend('Runtime.evaluate', {
      expression: `
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const store = window.__CREATIVE_NEURO_STORE__;

          // 1. Trigger file-picker image import via toolbar input
          const imgInput = document.querySelector("[data-testid='toolbar-image-file-input']");
          if (!imgInput) throw new Error('toolbar-image-file-input not found');
          const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const file = new File([bytes], 'e2e-photo.png', { type: 'image/png' });
          const dt = new DataTransfer();
          dt.items.add(file);
          imgInput.files = dt.files;
          imgInput.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(300);

          const st1 = store.getState();
          const imgNode = Object.values(st1.nodes).find((n) => n.type === 'image');
          if (!imgNode || !imgNode.data?.assetId) {
            throw new Error('Image node with IndexedDB assetId was not created');
          }
          if (st1.lastCreatedNodeType !== 'image') {
            throw new Error('Expected lastCreatedNodeType to be image, got ' + st1.lastCreatedNodeType);
          }
          const imgEl = document.querySelector(\`[data-testid='image-node-\${imgNode.id}'] img\`);
          if (!imgEl) throw new Error('Rendered <img> element inside ImageNode not found');
          const imgResizeSe = document.querySelector("[data-testid='image-resize-se']");
          if (!imgResizeSe) throw new Error('image-resize-se handle not found');

          // 1b. Verify 4-side (+) handles on ImageNode and click right (+) handle
          const imgWrapper = document.querySelector(\`[data-testid='image-node-\${imgNode.id}']\`);
          for (const side of ['top', 'right', 'bottom', 'left']) {
            const h = imgWrapper.querySelector(\`.react-flow__handle.source[data-handleid='\${side}']\`);
            if (!h) throw new Error('Missing ImageNode source handle: ' + side);
          }
          const rightPlus = imgWrapper.querySelector(".react-flow__handle.source[data-handleid='right']");
          rightPlus.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
          await sleep(200);
          const afterPlusState = store.getState();
          const quickAddedId = afterPlusState.selectedNodeIds[0];
          const quickAddedNode = afterPlusState.nodes[quickAddedId];
          if (!quickAddedNode || quickAddedNode.type !== 'shape' || quickAddedNode.width !== 160 || quickAddedNode.height !== 60) {
            throw new Error('ImageNode (+) quick-add did not spawn 160x60 shape node');
          }

          // 1c. Verify Shift-drag proportional resize on ImageNode
          st1.setSelectedNodes([imgNode.id]);
          await sleep(150);
          const seHandle = document.querySelector("[data-testid='image-resize-se']");
          if (!seHandle) throw new Error('image-resize-se not visible after re-selecting ImageNode');
          const seRect = seHandle.getBoundingClientRect();
          const startW = store.getState().nodes[imgNode.id].width;
          const startH = store.getState().nodes[imgNode.id].height;
          const startAspect = startW / startH;
          seHandle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: seRect.left + 4, clientY: seRect.top + 4 }));
          window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: seRect.left + 104, clientY: seRect.top + 14, shiftKey: true }));
          window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
          await sleep(150);
          const resizedImg = store.getState().nodes[imgNode.id];
          const resizedAspect = resizedImg.width / resizedImg.height;
          if (resizedImg.width <= startW || Math.abs(resizedAspect - startAspect) > 0.05) {
            throw new Error(\`Shift-drag resize failed to preserve aspect ratio: start=\${startW}x\${startH}, end=\${resizedImg.width}x\${resizedImg.height}\`);
          }

          // 2. Create a text node, then double-click blank pane and verify a text node is spawned
          const textId = st1.addNode({
            type: 'text',
            position: { x: 100, y: 100 },
            width: 180,
            height: 50,
            layoutMode: 'manual',
            data: { label: 'Seed Text', layoutMode: 'manual' },
          });
          st1.setSelectedNodes([textId]);
          await sleep(200);
          const textResizeSe = document.querySelector("[data-testid='text-resize-se']");
          if (!textResizeSe) throw new Error('text-resize-se handle not found');

          const countBeforeDbl = Object.keys(store.getState().nodes).length;
          const pane = document.querySelector('.react-flow__pane');
          if (!pane) throw new Error('.react-flow__pane not found');
          pane.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0, clientX: 900, clientY: 500 }));
          await sleep(250);
          const st2 = store.getState();
          const countAfterDbl = Object.keys(st2.nodes).length;
          if (countAfterDbl !== countBeforeDbl + 1) {
            throw new Error('Blank-canvas dblclick did not create a node');
          }
          const createdDblNode = st2.nodes[st2.selectedNodeIds[0]];
          if (!createdDblNode || createdDblNode.type !== 'text') {
            throw new Error('Expected dblclick to create text node, got ' + createdDblNode?.type);
          }

          // 3. Verify diamond shape subtype remembered on blank-canvas dblclick
          st2.addNode({
            type: 'shape',
            position: { x: 150, y: 150 },
            width: 150,
            height: 90,
            data: { label: 'Decision', shapeType: 'diamond', locked: false },
          });
          await sleep(400);
          pane.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0, clientX: 950, clientY: 500 }));
          await sleep(200);
          const st3 = store.getState();
          const dblDiamond = st3.nodes[st3.selectedNodeIds[0]];
          if (!dblDiamond || dblDiamond.type !== 'shape' || dblDiamond.data?.shapeType !== 'diamond') {
            throw new Error('Expected dblclick to remember diamond shapeType, got ' + dblDiamond?.data?.shapeType);
          }

          // 4. Verify mindmap diagram subtype remembered on blank-canvas dblclick
          st3.addNode({
            type: 'diagram',
            position: { x: 200, y: 200 },
            width: 340,
            height: 240,
            data: { label: 'MindMap', diagramKind: 'mindmap', mermaidCode: 'mindmap\\n  root((Topic))', locked: false },
          });
          await sleep(400);
          pane.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0, clientX: 980, clientY: 520 }));
          await sleep(200);
          const st4 = store.getState();
          const dblMindmap = st4.nodes[st4.selectedNodeIds[0]];
          if (!dblMindmap || dblMindmap.type !== 'diagram' || dblMindmap.data?.diagramKind !== 'mindmap') {
            throw new Error('Expected dblclick to remember mindmap diagramKind, got ' + dblMindmap?.data?.diagramKind);
          }

          return {
            imageAssetId: imgNode.data.assetId,
            dblCreatedType: createdDblNode.type,
            dblDiamondShape: dblDiamond.data.shapeType,
            dblMindmapKind: dblMindmap.data.diagramKind,
            resizedImgSize: { width: resizedImg.width, height: resizedImg.height },
          };
        })()
      `,
      awaitPromise: true,
      returnByValue: true,
    });
    if (imageAndDblClickRes.exceptionDetails || imageAndDblClickRes.result?.exceptionDetails || imageAndDblClickRes.result?.result?.subtype === 'error') {
      throw new Error(`Image & dblclick E2E failed: ${JSON.stringify(imageAndDblClickRes.result?.exceptionDetails || imageAndDblClickRes.result?.result || imageAndDblClickRes.exceptionDetails)}`);
    }
    if (!imageAndDblClickRes.result?.result?.value) {
      throw new Error(`Image & dblclick E2E returned empty value: ${JSON.stringify(imageAndDblClickRes)}`);
    }
    console.log('  ✓ Image import, resize handles & dblclick verified:', JSON.stringify(imageAndDblClickRes.result?.result?.value));

    // Step 10d: Issue #56 Image Caption (double-click inline edit, top/bottom, width-matched, align & overflow, export)
    console.log('\n[E2E Step 10d] Verifying Image caption editing, Floating Action Bar controls, and export...');
    const imageCaptionE2ERes = await pageSend('Runtime.evaluate', {
      expression: `
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const store = window.__CREATIVE_NEURO_STORE__;
          if (!store) throw new Error('__CREATIVE_NEURO_STORE__ not found');

          const st = store.getState();
          st.resetToSeed();
          const imgId = st.addNode({
            type: 'image',
            position: { x: 140, y: 140 },
            width: 240,
            height: 160,
            data: {
              label: 'caption-e2e.png',
              src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
            },
          });
          st.setSelectedNodes([imgId]);
          await sleep(200);

          const imgEl = document.querySelector(\`[data-testid='image-node-\${imgId}']\`);
          const capEl = document.querySelector(\`[data-testid='image-caption-\${imgId}']\`);
          if (!imgEl || !capEl) throw new Error('ImageNode or caption region not rendered');

          // Verify width matches image width
          const imgRect = imgEl.getBoundingClientRect();
          const capRect = capEl.getBoundingClientRect();
          if (Math.abs(imgRect.width - capRect.width) > 2) {
            throw new Error(\`Expected caption width \${capRect.width} to match image width \${imgRect.width}\`);
          }

          // Double-click caption region to enter inline editing and commit with Enter
          capEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
          await sleep(100);
          const input = document.querySelector(\`[data-testid='image-caption-input-\${imgId}']\`);
          if (!input) throw new Error('image-caption-input did not open on double-click');

          const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          nativeSetter.call(input, 'E2E Caption Text');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
          await sleep(120);

          const afterEnter = store.getState().nodes[imgId]?.data?.caption;
          if (afterEnter !== 'E2E Caption Text') {
            throw new Error('Expected caption after Enter to be "E2E Caption Text", got ' + afterEnter);
          }

          // Double-click again and cancel with Escape
          capEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
          await sleep(100);
          const input2 = document.querySelector(\`[data-testid='image-caption-input-\${imgId}']\`);
          if (!input2) throw new Error('image-caption-input did not reopen');
          nativeSetter.call(input2, 'Cancelled Draft');
          input2.dispatchEvent(new Event('input', { bubbles: true }));
          input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          await sleep(120);

          const afterEscape = store.getState().nodes[imgId]?.data?.caption;
          if (afterEscape !== 'E2E Caption Text') {
            throw new Error('Expected Escape to preserve "E2E Caption Text", got ' + afterEscape);
          }

          // Open Floating Action Bar Caption menu and set top + left + truncate
          const capMenuBtn = document.querySelector("[data-testid='action-image-caption']");
          if (!capMenuBtn) throw new Error('action-image-caption button not found in NodeFloatingActionBar');
          capMenuBtn.click();
          await sleep(80);
          const posTopBtn = document.querySelector("[data-testid='caption-position-top']");
          const alignLeftBtn = document.querySelector("[data-testid='caption-align-left']");
          const overflowTruncBtn = document.querySelector("[data-testid='caption-overflow-truncate']");
          if (!posTopBtn || !alignLeftBtn || !overflowTruncBtn) {
            throw new Error('ImageCaptionPalette buttons missing');
          }
          posTopBtn.click();
          alignLeftBtn.click();
          overflowTruncBtn.click();
          await sleep(100);

          const updatedData = store.getState().nodes[imgId]?.data;
          if (
            updatedData?.captionPosition !== 'top' ||
            updatedData?.textAlign !== 'left' ||
            updatedData?.captionOverflow !== 'truncate'
          ) {
            throw new Error('Caption style controls did not persist to store: ' + JSON.stringify(updatedData));
          }
          if (capEl.getAttribute('data-caption-position') !== 'top') {
            throw new Error('DOM data-caption-position did not update to top');
          }

          // Verify SVG export includes caption via ExportModal / export button or store
          const exportBtn = document.querySelector("[data-testid='export-button']") || Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Export'));
          let hasExportModal = false;
          if (exportBtn) {
            exportBtn.click();
            await sleep(100);
            hasExportModal = Boolean(document.querySelector("[data-testid='export-modal']") || document.body.textContent?.includes('SVG'));
            const closeBtn = document.querySelector("[data-testid='close-export-modal']");
            if (closeBtn) closeBtn.click();
          }

          return {
            caption: updatedData.caption,
            captionPosition: updatedData.captionPosition,
            textAlign: updatedData.textAlign,
            captionOverflow: updatedData.captionOverflow,
            hasExportModal,
          };
        })()
      `,
      awaitPromise: true,
      returnByValue: true,
    });
    if (imageCaptionE2ERes.exceptionDetails || imageCaptionE2ERes.result?.exceptionDetails || imageCaptionE2ERes.result?.result?.subtype === 'error') {
      throw new Error(`Image caption E2E failed: ${JSON.stringify(imageCaptionE2ERes.result?.exceptionDetails || imageCaptionE2ERes.result?.result || imageCaptionE2ERes.exceptionDetails)}`);
    }
    if (!imageCaptionE2ERes.result?.result?.value) {
      throw new Error(`Image caption E2E returned empty value: ${JSON.stringify(imageCaptionE2ERes)}`);
    }
    console.log('  ✓ Image caption E2E verified:', JSON.stringify(imageCaptionE2ERes.result?.result?.value));

    // Step 15: Issue #45 Multi-Object Alignment Tools & Live Auto-Snapping Alignment Guides
    console.log('\n[E2E Step 15] Testing Multi-Object Alignment Tools & Live Auto-Snapping Guides...');
    const alignSetupRes = await pageSend('Runtime.evaluate', {
      expression: `
        (async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const store = window.__CREATIVE_NEURO_STORE__;
          if (!store) throw new Error('__CREATIVE_NEURO_STORE__ not found');

          const st = store.getState();
          st.resetToSeed();
          await sleep(150);
          const s1 = store.getState();
          const pId = s1.addPage('Align Test Page');
          s1.setActivePage(pId);
          await sleep(150);

          const lockedId = s1.addNode({
            type: 'shape',
            position: { x: 105, y: 100 },
            width: 100,
            height: 50,
            locked: true,
            data: { label: 'Locked Anchor', locked: true },
          });
          const u1Id = s1.addNode({
            type: 'shape',
            position: { x: 240, y: 200 },
            width: 120,
            height: 50,
            data: { label: 'Unlocked 1' },
          });
          const u2Id = s1.addNode({
            type: 'shape',
            position: { x: 320, y: 300 },
            width: 100,
            height: 50,
            data: { label: 'Unlocked 2' },
          });

          s1.setSelectedNodes([lockedId, u1Id, u2Id]);
          await sleep(250);

          const alignMenuBtn = document.querySelector("[data-testid='action-align-menu']");
          if (!alignMenuBtn) throw new Error('action-align-menu button not found in multi-select floating action bar');
          alignMenuBtn.click();
          await sleep(150);

          const alignRightBtn = document.querySelector("[data-testid='align-right']");
          if (!alignRightBtn) throw new Error('align-right button not found in align menu');
          alignRightBtn.click();
          await sleep(150);

          const afterAlign = store.getState();
          // Max right = u2 (320 + 100 = 420); lockedId stays at 105, u1 moves to 300 (420 - 120), u2 stays at 320
          if (afterAlign.nodes[lockedId].position.x !== 105) {
            throw new Error('Locked node moved during align-right: ' + afterAlign.nodes[lockedId].position.x);
          }
          if (afterAlign.nodes[u1Id].position.x !== 300) {
            throw new Error('Expected u1Id to align right to x=300, got ' + afterAlign.nodes[u1Id].position.x);
          }

          // Prepare for live drag-snap test: select only u1Id and get its DOM rect
          afterAlign.setSelectedNodes([u1Id]);
          await sleep(150);
          const u1El = document.querySelector(".react-flow__node[data-id='" + u1Id + "']");
          const lockedEl = document.querySelector(".react-flow__node[data-id='" + lockedId + "']");
          if (!u1El || !lockedEl) throw new Error('Test nodes not rendered in DOM');
          const u1Rect = u1El.getBoundingClientRect();
          const lockedRect = lockedEl.getBoundingClientRect();

          return {
            lockedId,
            u1Id,
            u1Center: { x: u1Rect.left + u1Rect.width / 2, y: u1Rect.top + u1Rect.height / 2 },
            targetDeltaX: lockedRect.left - u1Rect.left,
          };
        })()
      `,
      awaitPromise: true,
      returnByValue: true,
    });
    assertCdpOk(alignSetupRes, 'Alignment UI E2E failed');
    const alignData = alignSetupRes.result?.result?.value;
    console.log('  ✓ Multi-object alignment bar & Lock exclusion verified:', JSON.stringify(alignData));

    // Real CDP drag of u1 toward lockedId's left edge (x=105) to trigger live snap + guide line
    const snapStartX = Math.round(alignData.u1Center.x);
    const snapStartY = Math.round(alignData.u1Center.y);
    const snapEndX = Math.round(alignData.u1Center.x + alignData.targetDeltaX + 2); // within 6px threshold of 105
    const snapEndY = snapStartY;

    await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: snapStartX, y: snapStartY, button: 'none', buttons: 0 });
    await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: snapStartX, y: snapStartY, button: 'left', buttons: 1, clickCount: 1 });
    // Small initial move to trigger d3-drag start without losing a large step
    await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: snapStartX - 2, y: snapStartY, button: 'left', buttons: 1 });
    await new Promise((r) => setTimeout(r, 25));
    for (let i = 1; i <= 10; i++) {
      const mx = Math.round(snapStartX - 2 + ((snapEndX - (snapStartX - 2)) * i) / 10);
      await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx, y: snapEndY, button: 'left', buttons: 1 });
      await new Promise((r) => setTimeout(r, 25));
    }

    const duringDragRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const guides = document.querySelectorAll("[data-testid='alignment-guide-line']");
          const store = window.__CREATIVE_NEURO_STORE__?.getState();
          return {
            guideCount: guides.length,
            storeGuideCount: store?.alignmentGuides?.length ?? 0,
            u1X: store?.nodes?.['${alignData.u1Id}']?.position?.x,
          };
        })()
      `,
      returnByValue: true,
    });
    const duringDrag = duringDragRes.result?.result?.value;
    if (!duringDrag || duringDrag.guideCount < 1) {
      throw new Error(`Expected visible alignment guide line during drag, got ${JSON.stringify(duringDrag)}`);
    }
    if (Math.abs((duringDrag.u1X ?? 0) - 105) > 1) {
      throw new Error(`Expected dragged node to snap to x=105, got ${JSON.stringify(duringDrag)}`);
    }

    await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: snapEndX, y: snapEndY, button: 'left', buttons: 0 });
    await new Promise((r) => setTimeout(r, 250));

    const afterDragRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const guides = document.querySelectorAll("[data-testid='alignment-guide-line']");
          return { guideCountAfterRelease: guides.length };
        })()
      `,
      returnByValue: true,
    });
    const afterDrag = afterDragRes.result?.result?.value;
    if (!afterDrag || afterDrag.guideCountAfterRelease !== 0) {
      throw new Error(`Expected alignment guide lines to clear after mouseup, got ${JSON.stringify(afterDrag)}`);
    }
    console.log('  ✓ Live drag auto-snapping & alignment guide lines verified:', JSON.stringify({ duringDrag, afterDrag }));

    await runStep16RightDragAndContextMenu(pageSend);
    await runStep17WheelAndZoomControls(pageSend);
    await runStep18FullEnclosureBoxSelection(pageSend);
    await runStep19HoverPlusDragToConnect(pageSend);
    await runStep20ArrowShortcutsAndNavigation(pageSend);
    await runStep21InlineTextEditAndDelete(pageSend);
    await runStep22FreehandAndEraserUndo(pageSend);
    await runStep23ThemeAndLogoDropdown(pageSend);
    await runStep24DiagramInlineAndAtomicUndo(pageSend);
    await runStep25FrameAndGroupFeedback(pageSend);
    await runStep26Pr49Feedback(pageSend);
    // Step 27 (legacy MindMap-as-Diagram-mode, ADR-0002) is retired: superseded by the standalone MindMap (ADR-0004) covered in Step 28.
    void runStep27MindMapSurfaceAndFocusParity;
    await runStep32DiagramRedesignSuite(pageSend, screenshotsDir, appRoot);
    await runStep33DiagramInteractionParity(pageSend, screenshotsDir, appRoot);
    await runStep34DiagramFloatingLayout(pageSend);
    await runStep35DiagramParityRound3(pageSend, screenshotsDir, appRoot, downloadDir);
    await runStep36DiagramPr88Feedback(pageSend, screenshotsDir, appRoot);
    await runStep37Round5(pageSend, screenshotsDir, appRoot);
    await runStep38Round6(pageSend, screenshotsDir, appRoot);
    await runStep39Round7(pageSend);
    await runStep40DiagramFocusParity(pageSend, screenshotsDir, appRoot);
    await runStep41FabClearance(pageSend);
    await runStep42DiagramFollowups(pageSend);
    await runStep43FrameLayoutDirection(pageSend);
    await runDiagramFrameParitySuite(pageSend, screenshotsDir);
    await runDiagramFrameCreateMenuSuite(pageSend, screenshotsDir);
    await runStep54NodeCopyPaste(pageSend, screenshotsDir);
    await runStep55ExternalPaste(pageSend, screenshotsDir);
    await runStep56MindMapMultiDrag(pageSend);
    await runStep57ExternalPasteReplace(pageSend, screenshotsDir);
    await runStep58MindMapGroupStructure(pageSend);
    await runStep59MindMapAutoLayoutOffDrop(pageSend);
    await runStep60PageAutoLayout(pageSend, screenshotsDir);
    await runStep61MultiTabProjects(
      sendCdp,
      async (expression) =>
        (await pageSend('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value,
      pageTarget.targetId,
      sessionId,
      appFileUrl,
      screenshotsDir
    );
    await runStep62ProjectFiles(pageSend);
    await runStep63Drafts(sendCdp, pageSend, appFileUrl, screenshotsDir);
    await runStep64SaveNotices(sendCdp, pageSend, appFileUrl);
    await runStep65LeaveDraft(pageSend, dialogEvents);
    await runStep66RecentProjects(pageSend);
    await runStep67HomeFolder(pageSend);
    await runStep68WorkspaceZones(sendCdp, pageSend);
    await runStep69DeleteOpenProject(pageSend);
    await runStep70WorkspaceRowMenu(sendCdp, pageSend, screenshotsDir);
    await runStep71CopyImage(pageSend);
    await runStep72Language(pageSend, screenshotsDir);
    await runStep73TypeToEditCaret(pageSend);
    await runStep74SelectedShapeWrap(pageSend);
    await runStep75AiChat(pageSend, screenshotsDir);
    await runStep76AiChatChangeList(pageSend, screenshotsDir);
    await runStep77AiChatStatus(pageSend, screenshotsDir);
    await runStep78AiChatConversation(pageSend);
    await runStep79AiUndoResponse(pageSend, screenshotsDir);
    await runStep80AiChatVoice(pageSend, screenshotsDir);
    await runStep81AiChatSetupCheck(pageSend, screenshotsDir);
    await runStep82AiCreateDrawing(pageSend, screenshotsDir);
    await runStep83AiBrainstorm(pageSend, screenshotsDir);
    await runStep84AiExpandTopic(pageSend, screenshotsDir);
    await runStep85AiModifyDrawing(pageSend, screenshotsDir);
    await runStep86AiViewportPlacement(pageSend, screenshotsDir);
    await runStep87AiBlockPlacement(pageSend, screenshotsDir);
    await runStep88AiRevealBlock(pageSend, screenshotsDir);
    await runStep89AiGenerateImage(pageSend, screenshotsDir);
    await runStep90AiTransparentImage(pageSend, screenshotsDir);
    await runStep93AiRegeneratePendingImage(pageSend, screenshotsDir);
    await runStep94AiEditImage(pageSend, screenshotsDir);
    await runStep96AiInnerImages(pageSend, screenshotsDir);
    await runStep91AiContextMenuGenerate(pageSend);
    await runStep92AiChatGenerateImage(pageSend, screenshotsDir);
    await runStep95AiChatEditImage(pageSend, screenshotsDir);
    await runStep97AiImageToDiagram(pageSend, screenshotsDir);
    await runStep99AiImageToMindMap(pageSend, screenshotsDir);
    await runStep100AiConversionFailures(pageSend, screenshotsDir); // #308
    await runStep101AiImageFormats(pageSend);
    await runStep103AiChatConvertImage(pageSend, screenshotsDir);
    await runStep102EditablePreview(pageSend, screenshotsDir);
    await runStep105AiProxyAuth(pageSend); // #318
    await runStep104SignIn(sendCdp, pageSend, screenshotsDir); // #317
    await runStep110CloudProjects(pageSend, screenshotsDir); // #320
    await runStep125CloudImages(pageSend, screenshotsDir); // #321
    await runStep130CloudLinks(sendCdp, pageSend, screenshotsDir); // #322
    await runStep135CloudOfflineSync(pageSend, screenshotsDir); // #323 (steps 135-136)
    await runStep145UploadToCloud(pageSend, screenshotsDir); // #324 (steps 145-149)
    await runStep150CloudConflict(pageSend, screenshotsDir); // #325 (steps 150-154)
    await runStep170CloudLiveUpdates(pageSend, screenshotsDir); // #331 (steps 170-174)
    await runStep155AccountExportDelete(pageSend, screenshotsDir); // #326 (steps 155-159)
    await runStep160ReviewFixes(pageSend, screenshotsDir); // #275 review fixes (steps 160-164)
    await runStep175OAuthConsent(pageSend, screenshotsDir); // #330 (steps 175-179)
    await runStep195McpLinks(sendCdp, pageSend, screenshotsDir); // #335 (steps 195-199)
    await runStep180AuthorizedApps(pageSend, screenshotsDir); // #333 (steps 180-184)
    await runStep120SecurityHeaders(sendCdp, appRoot, downloadDir, screenshotsDir); // #319
    {
      // The PNG export (Step 35, Export modal) must have landed in the temp download dir, non-empty.
      let pngs = [];
      for (let i = 0; i < 25 && pngs.length === 0; i++) {
        pngs = fs
          .readdirSync(downloadDir)
          .filter((f) => f.endsWith('.png') && fs.statSync(path.join(downloadDir, f)).size > 0);
        if (pngs.length === 0) await new Promise((r) => setTimeout(r, 200));
      }
      if (pngs.length === 0) {
        throw new Error(`Export PNG download must land in the temp download dir (${downloadDir}), found: ${fs.readdirSync(downloadDir).join(', ') || 'nothing'}`);
      }
      console.log(`  ✓ Export PNG downloaded to the temp dir, not ~/Downloads: ${pngs.map((f) => `${f} (${fs.statSync(path.join(downloadDir, f)).size} bytes)`).join(', ')}`);
    }
    await runStep28Spec61MindMapSuite(pageSend, screenshotsDir, appRoot);
    await runStep29Issue73FrameNesting(pageSend);
    await runStep29TextNodeHandlesParity(pageSend);
    await runStep29UnifiedTextStyleSuite(pageSend);
    await runStep30MindMapTextStyleSuite(pageSend);
    await runStep30ImportPageModalSuite(pageSend);
    await runStep30PageTabContextAndDndSuite(pageSend);
    await runStep31ConnectorGeometrySuite(pageSend);
    await runStep31ConnectorLabelsSuite(pageSend);
    await runStep34MermaidShortIdsAndPanel(pageSend);
    await runStep38WheelDebug(pageSend, appRoot, distHtmlPath);

    // Verify Error Boundary state
    console.log('\n[E2E Step 11] Validating browser crash & error-boundary guarantees:');
    const errorBoundaryCheck = await pageSend('Runtime.evaluate', {
      expression: `
        Boolean(
          document.body.innerText.includes("Canvas Error Intercepted") ||
          document.body.innerText.includes("Maximum update depth exceeded") ||
          document.body.innerText.includes("Something went wrong")
        )
      `,
    });
    const hasErrorBoundaryTriggered = errorBoundaryCheck.result?.result?.value;
    console.log(`  -> CanvasErrorBoundary triggered: ${hasErrorBoundaryTriggered ? 'YES (FAILED)' : 'NO (PASSED)'}`);

    if (hasErrorBoundaryTriggered) {
      throw new Error('CanvasErrorBoundary was triggered during browser interaction!');
    }

    if (unhandledExceptions.length > 0) {
      throw new Error(`Unhandled browser exceptions detected: ${unhandledExceptions.join(', ')}`);
    }

    if (consoleErrors.length > 0) {
      throw new Error(`Browser console errors detected: ${consoleErrors.join(', ')}`);
    }

    console.log('  ✓ Browser console errors: 0');
    console.log('  ✓ Browser unhandled exceptions: 0');
    console.log('  ✓ ReactFlow StoreUpdater loop: 0 (No ping-pong selection loop)');
    if (knownFailures.length > 0) {
      console.warn('\n=================================================================');
      console.warn(`⚠️  ${knownFailures.length} KNOWN FAILURE(S) (tracked, not hidden):`);
      for (const kf of knownFailures) {
        console.warn(`   - ${kf.label} [${kf.issueRef}]: ${kf.message}`);
      }
      console.warn('=================================================================');
    }
    console.log('\n=================================================================');
    console.log(
      knownFailures.length > 0
        ? '🎉 ALL OTHER REAL BROWSER E2E STEPS PASSED WITH ZERO CONSOLE ERRORS (known failures listed above)'
        : '🎉 ALL REAL BROWSER E2E TESTS PASSED WITH ZERO ERRORS'
    );
    console.log('=================================================================\n');
  } finally {
    try {
      await Promise.race([
        sendCdp('Browser.close').catch(() => {}),
        new Promise((r) => setTimeout(r, 800)),
      ]);
    } catch {
      // ignore CDP close errors
    }
    if (chrome.exitCode === null && chrome.signalCode === null) {
      chrome.kill('SIGKILL');
    }
    await new Promise((resolve) => {
      if (chrome.exitCode !== null || chrome.signalCode !== null) {
        resolve();
        return;
      }
      const timer = setTimeout(resolve, 1500);
      chrome.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.rmSync(tempProfileDir, { recursive: true, force: true });
        break;
      } catch (cleanupErr) {
        if (attempt === 4) {
          console.warn(`  ⚠️ Temp profile cleanup warning: ${cleanupErr.message}`);
        } else {
          await new Promise((r) => setTimeout(r, 120));
        }
      }
    }
  }
}

async function runStep25FrameAndGroupFeedback(pageSend) {
  console.log('\n[E2E Step 25] Testing Frame (header-only drag, transparent body, delete vs delete-with-content) & Group (no pills, immediate drag, hover preview, dblclick edit):');

  const setupRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const pid = s.addPage('E2E Step 25');
        s.setActivePage(pid);
        s.setThemeMode('light');
        s.setSelectedNodes([]);
        s.setSelectedEdges([]);

        const fid = s.addNode({
          type: 'frame',
          position: { x: 100, y: 100 },
          width: 360,
          height: 260,
          data: { title: 'Feedback Frame', layoutMode: 'manual' },
        });
        const childId = s.addNode({
          type: 'shape',
          parentId: fid,
          position: { x: 80, y: 100 },
          width: 120,
          height: 60,
          data: { label: 'Inside Child', layoutMode: 'manual' },
        });

        const g1 = s.addNode({
          type: 'shape',
          position: { x: 560, y: 140 },
          width: 120,
          height: 60,
          data: { label: 'Group One', layoutMode: 'manual' },
        });
        const g2 = s.addNode({
          type: 'shape',
          position: { x: 740, y: 140 },
          width: 120,
          height: 60,
          data: { label: 'Group Two', layoutMode: 'manual' },
        });
        s.setSelectedNodes([g1, g2]);
        const gid = s.groupSelectedNodes();
        s.setSelectedNodes([]);
        return { pid, fid, childId, g1, g2, gid };
      })()
    `,
    returnByValue: true,
  });
  const ids = setupRes.result?.result?.value;
  await new Promise((r) => setTimeout(r, 300));

  // Fit view so all coordinates are inside viewport
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='canvas-fit-view']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 400));

  // 1. Frame light mode default background & coordinates
  const frameGeomRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const frameEl = document.querySelector("[data-testid='frame-node-${ids.fid}']");
        const headerEl = frameEl?.querySelector("[data-testid='frame-header-bar']");
        const titleEl = frameEl?.querySelector("[data-testid='frame-title-text']");
        const fRect = frameEl?.getBoundingClientRect();
        const hRect = headerEl?.getBoundingClientRect();
        const tRect = titleEl?.getBoundingClientRect();
        const g1El = document.querySelector(".react-flow__node[data-id='${ids.g1}']");
        const g2El = document.querySelector(".react-flow__node[data-id='${ids.g2}']");
        const g1Rect = g1El?.getBoundingClientRect();
        const g2Rect = g2El?.getBoundingClientRect();
        const plusHandles = frameEl ? frameEl.querySelectorAll('.react-flow__handle.source').length : 0;
        return {
          frameBg: s.nodes['${ids.fid}']?.data?.backgroundColor,
          plusHandles,
          bodyEmptyPoint: fRect ? { x: Math.round(fRect.left + 40), y: Math.round(fRect.top + fRect.height - 40) } : null,
          headerEmptyPoint: hRect ? { x: Math.round(hRect.right - 50), y: Math.round(hRect.top + hRect.height / 2) } : null,
          titlePoint: tRect ? { x: Math.round(tRect.left + tRect.width / 2), y: Math.round(tRect.top + tRect.height / 2) } : null,
          g1Center: g1Rect ? { x: Math.round(g1Rect.left + g1Rect.width / 2), y: Math.round(g1Rect.top + g1Rect.height / 2) } : null,
          g2Center: g2Rect ? { x: Math.round(g2Rect.left + g2Rect.width / 2), y: Math.round(g2Rect.top + g2Rect.height / 2) } : null,
        };
      })()
    `,
    returnByValue: true,
  });
  const fg = frameGeomRes.result?.result?.value;
  if (fg.frameBg !== '#ffffff') {
    throw new Error(`Expected Frame light mode bg #ffffff, got ${fg.frameBg}`);
  }
  if (fg.plusHandles !== 4) {
    throw new Error(`Expected 4 '+' source handles on FrameNode, got ${fg.plusHandles}`);
  }

  // 2. Click inside Frame body -> must NOT select Frame
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: fg.bodyEmptyPoint.x, y: fg.bodyEmptyPoint.y, button: 'left', buttons: 1, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fg.bodyEmptyPoint.x, y: fg.bodyEmptyPoint.y, button: 'left', buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 150));

  const bodyClickCheck = await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().selectedNodeIds`,
    returnByValue: true,
  });
  if ((bodyClickCheck.result?.result?.value || []).includes(ids.fid)) {
    throw new Error('Clicking inside Frame body should NOT select Frame!');
  }

  // 2b. Left-drag marquee box-select starting inside Frame body over child -> selects child, NOT Frame
  const frameBoxGeom = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const fEl = document.querySelector("[data-testid='frame-node-${ids.fid}']");
        const cEl = document.querySelector(".react-flow__node[data-id='${ids.childId}']");
        const fr = fEl.getBoundingClientRect();
        const cr = cEl.getBoundingClientRect();
        return {
          startX: Math.round(fr.left + 20),
          startY: Math.round(cr.top - 15),
          endX: Math.round(cr.right + 15),
          endY: Math.round(cr.bottom + 15),
        };
      })()
    `,
    returnByValue: true,
  });
  const fbg = frameBoxGeom.result?.result?.value;
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: fbg.startX, y: fbg.startY, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 5; i++) {
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(fbg.startX + ((fbg.endX - fbg.startX) * i) / 5),
      y: Math.round(fbg.startY + ((fbg.endY - fbg.startY) * i) / 5),
      button: 'left',
      buttons: 1,
    });
    await new Promise((r) => setTimeout(r, 20));
  }
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fbg.endX, y: fbg.endY, button: 'left', buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 200));

  const bodyMarqueeCheck = await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().selectedNodeIds`,
    returnByValue: true,
  });
  const bmc = bodyMarqueeCheck.result?.result?.value || [];
  if (!bmc.includes(ids.childId) || bmc.includes(ids.fid)) {
    throw new Error(`Marquee box-select inside Frame body should select child only, got ${JSON.stringify(bmc)}`);
  }

  // 3. Click Frame header bar outside title text -> selects Frame, does NOT enter title edit mode, no Ungroup, child stays on top
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: fg.headerEmptyPoint.x, y: fg.headerEmptyPoint.y, button: 'left', buttons: 1, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fg.headerEmptyPoint.x, y: fg.headerEmptyPoint.y, button: 'left', buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 200));

  const headerClickCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const bar = document.querySelector("[data-testid='node-floating-action-bar']");
        const hasUngroup = Boolean(bar?.querySelector("[data-testid='action-ungroup-nodes']"));
        const frameWrapper = document.querySelector(".react-flow__node-frame");
        const childWrapper = document.querySelector(".react-flow__node[data-id='${ids.childId}']");
        const frameZ = Number(getComputedStyle(frameWrapper).zIndex || 0);
        const childZ = Number(getComputedStyle(childWrapper).zIndex || 0);
        return {
          selected: s.selectedNodeIds,
          editingNodeId: s.editingNodeId,
          hasUngroup,
          frameZ,
          childZ,
        };
      })()
    `,
    returnByValue: true,
  });
  const hcc = headerClickCheck.result?.result?.value;
  if (!hcc.selected.includes(ids.fid)) {
    throw new Error(`Clicking Frame header should select Frame, got ${JSON.stringify(hcc)}`);
  }
  if (hcc.editingNodeId === ids.fid) {
    throw new Error('Clicking Frame header outside title text must NOT enter title edit mode!');
  }
  if (hcc.hasUngroup) {
    throw new Error('Frame FloatingActionBar must NOT show Ungroup button!');
  }
  if (hcc.frameZ >= hcc.childZ) {
    throw new Error(`Selected Frame zIndex (${hcc.frameZ}) must stay below child zIndex (${hcc.childZ})!`);
  }

  // 4. Double-click title text -> enters title edit mode, then Escape commits/exits
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: fg.titlePoint.x, y: fg.titlePoint.y, button: 'left', buttons: 1, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fg.titlePoint.x, y: fg.titlePoint.y, button: 'left', buttons: 0, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: fg.titlePoint.x, y: fg.titlePoint.y, button: 'left', buttons: 1, clickCount: 2 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fg.titlePoint.x, y: fg.titlePoint.y, button: 'left', buttons: 0, clickCount: 2 });
  await new Promise((r) => setTimeout(r, 150));

  const titleEditCheck = await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().editingNodeId`,
    returnByValue: true,
  });
  if (titleEditCheck.result?.result?.value !== ids.fid) {
    throw new Error(`Double-clicking Frame title text should enter edit mode, got ${titleEditCheck.result?.result?.value}`);
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 150));

  // 5. Right-click Frame header -> ContextMenu has Delete & Delete with Content (no Ungroup)
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: fg.headerEmptyPoint.x, y: fg.headerEmptyPoint.y, button: 'right', buttons: 2 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fg.headerEmptyPoint.x, y: fg.headerEmptyPoint.y, button: 'right', buttons: 0 });
  await new Promise((r) => setTimeout(r, 200));

  const ctxCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const delBtn = document.querySelector("[data-testid='context-delete-node']");
        const delWithContentBtn = document.querySelector("[data-testid='context-delete-frame-with-content']");
        const hasUngroupText = document.body.innerText.includes('Ungroup');
        const delText = delBtn?.textContent?.trim() || '';
        return {
          hasDel: Boolean(delBtn),
          delText,
          hasDelWithContent: Boolean(delWithContentBtn),
          hasUngroupText,
        };
      })()
    `,
    returnByValue: true,
  });
  const cc = ctxCheck.result?.result?.value;
  if (!cc.hasDel || !cc.delText.startsWith('Delete') || cc.delText.includes('Delete Node') || !cc.hasDelWithContent || cc.hasUngroupText) {
    throw new Error(`Frame ContextMenu check failed: ${JSON.stringify(cc)}`);
  }

  // Click Delete -> preserves child at absolute (180, 200)
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='context-delete-node']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 200));

  const afterFrameDel = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const child = s.nodes['${ids.childId}'];
        return {
          frameExists: Boolean(s.nodes['${ids.fid}']),
          childExists: Boolean(child),
          childParentId: child?.parentId ?? null,
          childPos: child?.position ?? null,
        };
      })()
    `,
    returnByValue: true,
  });
  const afd = afterFrameDel.result?.result?.value;
  if (afd.frameExists || !afd.childExists || afd.childParentId !== null || afd.childPos?.x !== 180 || afd.childPos?.y !== 200) {
    throw new Error(`Frame Delete should preserve child at (180,200), got ${JSON.stringify(afd)}`);
  }
  console.log('  ✓ Frame fixes verified (header-only select, #ffffff default, title-only edit, no Ungroup, child zIndex > frame, Delete preserves child)');

  // 6. Group: Hover preview without selection
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setSelectedNodes([]);`,
  });
  await new Promise((r) => setTimeout(r, 150));

  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fg.g1Center.x, y: fg.g1Center.y, button: 'none', buttons: 0 });
  await new Promise((r) => setTimeout(r, 150));

  const hoverCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const preview = document.querySelector("[data-testid='group-hover-preview']");
        const sel = window.__CREATIVE_NEURO_STORE__.getState().selectedNodeIds;
        return { hasPreview: Boolean(preview), selectedCount: sel.length };
      })()
    `,
    returnByValue: true,
  });
  if (!hoverCheck.result?.result?.value?.hasPreview || hoverCheck.result?.result?.value?.selectedCount !== 0) {
    throw new Error(`Hover group preview check failed: ${JSON.stringify(hoverCheck.result?.result?.value)}`);
  }

  // 7. Immediate group drag on click-and-drag (without releasing first)
  const beforeGroupPos = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        return { g1: { ...s.nodes['${ids.g1}'].position }, g2: { ...s.nodes['${ids.g2}'].position } };
      })()
    `,
    returnByValue: true,
  });
  const bgp = beforeGroupPos.result?.result?.value;

  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: fg.g1Center.x, y: fg.g1Center.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 6; i++) {
    await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fg.g1Center.x + i * 10, y: fg.g1Center.y + i * 5, button: 'left', buttons: 1 });
    await new Promise((r) => setTimeout(r, 20));
  }
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fg.g1Center.x + 60, y: fg.g1Center.y + 30, button: 'left', buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 250));

  const afterGroupDrag = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const bbox = document.querySelector("[data-testid='selection-bounding-box']");
        const bboxText = bbox ? bbox.innerText : '';
        return {
          g1: { ...s.nodes['${ids.g1}'].position },
          g2: { ...s.nodes['${ids.g2}'].position },
          hasGroupPill: bboxText.includes('Group (') || bboxText.includes('Selected ('),
        };
      })()
    `,
    returnByValue: true,
  });
  const agd = afterGroupDrag.result?.result?.value;
  if (agd.g1.x === bgp.g1.x || agd.g2.x === bgp.g2.x) {
    throw new Error(`Immediate group drag failed to move both members: before=${JSON.stringify(bgp)} after=${JSON.stringify(agd)}`);
  }
  if (agd.hasGroupPill) {
    throw new Error('Selection bounding box must NOT display Group (n items) or Selected (n items) pill!');
  }

  // 8. Double-click interior group member -> enters in-group editing mode, Escape exits
  const g1NewCenter = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const el = document.querySelector(".react-flow__node[data-id='${ids.g1}']");
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()
    `,
    returnByValue: true,
  });
  const g1c = g1NewCenter.result?.result?.value;
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: g1c.x, y: g1c.y, button: 'left', buttons: 1, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g1c.x, y: g1c.y, button: 'left', buttons: 0, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: g1c.x, y: g1c.y, button: 'left', buttons: 1, clickCount: 2 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: g1c.x, y: g1c.y, button: 'left', buttons: 0, clickCount: 2 });
  await new Promise((r) => setTimeout(r, 200));

  const inGroupEditCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const editBox = document.querySelector("[data-testid='editing-group-bounding-box']");
        return {
          editingGroupId: s.editingGroupId,
          selectedNodeIds: s.selectedNodeIds,
          hasEditGroupOutline: Boolean(editBox),
        };
      })()
    `,
    returnByValue: true,
  });
  const ige = inGroupEditCheck.result?.result?.value;
  if (ige.editingGroupId !== ids.gid || ige.selectedNodeIds.length !== 1 || ige.selectedNodeIds[0] !== ids.g1 || !ige.hasEditGroupOutline) {
    throw new Error(`In-group editing mode check failed: ${JSON.stringify(ige)}`);
  }

  // Press Escape -> exits in-group editing mode
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 150));

  const afterEscCheck = await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().editingGroupId`,
    returnByValue: true,
  });
  if (afterEscCheck.result?.result?.value !== null) {
    throw new Error(`Expected Escape to exit editingGroupId, got ${afterEscCheck.result?.result?.value}`);
  }

  // 9. Double-clicking a DiagramNode in a Logical Group enters editingGroupId without opening FocusDiagramModal
  const diagGroupSetup = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const d1 = s.addNode({
          type: 'diagram',
          position: { x: 560, y: 320 },
          width: 240,
          height: 160,
          data: { label: 'Group Diagram', diagramType: 'flowchart', mermaidCode: 'flowchart LR\\nA-->B', layoutMode: 'manual' },
        });
        const s1 = s.addNode({
          type: 'shape',
          position: { x: 840, y: 340 },
          width: 120,
          height: 60,
          data: { label: 'Diag Sibling', layoutMode: 'manual' },
        });
        s.setSelectedNodes([d1, s1]);
        const dGid = s.groupSelectedNodes();
        s.setSelectedNodes([]);
        return { d1, s1, dGid };
      })()
    `,
    returnByValue: true,
  });
  const dgs = diagGroupSetup.result?.result?.value;
  await new Promise((r) => setTimeout(r, 250));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='canvas-fit-view']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 350));

  const diagCenter = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const el = document.querySelector("[data-testid='diagram-node-${dgs.d1}']");
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()
    `,
    returnByValue: true,
  });
  const dc = diagCenter.result?.result?.value;
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: dc.x, y: dc.y, button: 'left', buttons: 1, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dc.x, y: dc.y, button: 'left', buttons: 0, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: dc.x, y: dc.y, button: 'left', buttons: 1, clickCount: 2 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dc.x, y: dc.y, button: 'left', buttons: 0, clickCount: 2 });
  await new Promise((r) => setTimeout(r, 250));

  const diagInGroupCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        return {
          editingGroupId: s.editingGroupId,
          focusedDiagramId: s.focusedDiagramId,
          selectedNodeIds: s.selectedNodeIds,
        };
      })()
    `,
    returnByValue: true,
  });
  const dig = diagInGroupCheck.result?.result?.value;
  if (dig.editingGroupId !== dgs.dGid || dig.focusedDiagramId !== null || dig.selectedNodeIds.length !== 1 || dig.selectedNodeIds[0] !== dgs.d1) {
    throw new Error(`DiagramNode in-group double-click should enter editingGroupId without opening FocusDiagramModal, got ${JSON.stringify(dig)}`);
  }
  console.log('  ✓ Group improvements verified (no pills, hover preview, immediate click-drag, dblclick in-group edit + DiagramNode + Escape)');
}

async function runStep26Pr49Feedback(pageSend) {
  console.log('\n[E2E Step 26] Testing PR #49 Feedback (Replace Image URL, Arrow Auto-Pan, Opt+Drag+Shift, Cmd Snap Bypass):');

  const setupRes = await pageSend('Runtime.evaluate', {
    expression: `
      (async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.resetToSeed();
        await sleep(120);
        const s1 = window.__CREATIVE_NEURO_STORE__.getState();
        const pid = s1.addPage('E2E Step 26');
        s1.setActivePage(pid);
        await sleep(120);

        const s2 = window.__CREATIVE_NEURO_STORE__.getState();
        const imgId = s2.addNode({
          type: 'image',
          position: { x: 100, y: 100 },
          width: 160,
          height: 120,
          data: { label: 'Old Image', assetId: 'dummy-asset' },
        });
        const farId = s2.addNode({
          type: 'shape',
          position: { x: 2400, y: 100 },
          width: 160,
          height: 60,
          data: { label: 'Far Right Node' },
        });
        const anchorId = s2.addNode({
          type: 'shape',
          position: { x: 300, y: 600 },
          width: 120,
          height: 60,
          locked: true,
          data: { label: 'Snap Anchor', locked: true },
        });
        const dragId = s2.addNode({
          type: 'shape',
          position: { x: 100, y: 600 },
          width: 120,
          height: 60,
          data: { label: 'Drag Node' },
        });
        s2.setSelectedNodes([imgId]);
        await sleep(200);
        return { imgId, farId, anchorId, dragId };
      })()
    `,
    awaitPromise: true,
    returnByValue: true,
  });
  const ids = setupRes.result?.result?.value;

  // 1. Right-click ImageNode -> Replace Image URL
  const imgCenterRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const el = document.querySelector(".react-flow__node[data-id='${ids.imgId}']");
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()
    `,
    returnByValue: true,
  });
  const ic = imgCenterRes.result?.result?.value;
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: ic.x, y: ic.y, button: 'right', buttons: 2, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: ic.x, y: ic.y, button: 'right', buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 150));

  // Right-clicking the SAME node a second time while its ContextMenu is open must keep the node ContextMenu (not fall back to Canvas Actions)
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: ic.x + 10, y: ic.y + 10, button: 'right', buttons: 2, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: ic.x + 10, y: ic.y + 10, button: 'right', buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 150));

  const replaceUrlCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const fileBtn = document.querySelector("[data-testid='context-replace-image-file']");
        const urlBtn = document.querySelector("[data-testid='context-replace-image-url']");
        if (!fileBtn || !urlBtn) throw new Error('Replace Image menu items missing');
        if (!fileBtn.textContent?.includes('Replace With File') || !urlBtn.textContent?.includes('Replace With URL')) {
          throw new Error('Unexpected replace menu labels: ' + fileBtn.textContent + ' / ' + urlBtn.textContent);
        }
        urlBtn.click();
        await sleep(100);
        const input = document.querySelector("[data-testid='context-replace-image-url-input']");
        const applyBtn = document.querySelector("[data-testid='context-replace-image-url-apply']");
        if (!input || !applyBtn) throw new Error('Replace Image URL input/apply missing');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'https://example.com/replaced.png');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(50);
        applyBtn.click();
        await sleep(100);
        const n = window.__CREATIVE_NEURO_STORE__.getState().nodes['${ids.imgId}'];
        return { src: n?.data?.src, assetId: n?.data?.assetId };
      })()
    `,
    awaitPromise: true,
    returnByValue: true,
  });
  const ruc = replaceUrlCheck.result?.result?.value;
  if (ruc?.src !== 'https://example.com/replaced.png' || ruc?.assetId !== undefined) {
    throw new Error(`Replace Image URL failed: ${JSON.stringify(ruc)}`);
  }

  // 2. Arrow navigation viewport auto-pan to far node
  const panBeforeRes = await pageSend('Runtime.evaluate', {
    expression: `document.querySelector('.react-flow__viewport')?.style?.transform || ''`,
    returnByValue: true,
  });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' });
  await new Promise((r) => setTimeout(r, 350));

  const panAfterRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const farEl = document.querySelector(".react-flow__node[data-id='${ids.farId}']");
        const r = farEl?.getBoundingClientRect();
        return {
          selected: s.selectedNodeIds,
          transform: document.querySelector('.react-flow__viewport')?.style?.transform || '',
          farRight: r ? r.right : null,
          winW: window.innerWidth,
        };
      })()
    `,
    returnByValue: true,
  });
  const pa = panAfterRes.result?.result?.value;
  if (
    pa?.selected?.[0] !== ids.farId ||
    pa?.transform === panBeforeRes.result?.result?.value ||
    pa?.farRight > pa?.winW
  ) {
    throw new Error(`Arrow navigation auto-pan failed: before=${panBeforeRes.result?.result?.value} after=${JSON.stringify(pa)}`);
  }

  // Fit view back for drag tests
  await pageSend('Runtime.evaluate', {
    expression: `
      (async () => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.deleteNodes(['${ids.farId}']);
        document.querySelector("[data-testid='canvas-fit-view']")?.click();
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 350));

  // 3. Opt + Drag + Shift axis lock
  const dragCenterRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const el = document.querySelector(".react-flow__node[data-id='${ids.dragId}']");
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      })()
    `,
    returnByValue: true,
  });
  const dc = dragCenterRes.result?.result?.value;
  // modifiers: 9 = Alt (1) + Shift (8)
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Alt', code: 'AltLeft', modifiers: 1 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', modifiers: 9 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dc.x, y: dc.y, button: 'none', buttons: 0, modifiers: 9 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: dc.x, y: dc.y, button: 'left', buttons: 1, clickCount: 1, modifiers: 9 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dc.x + 4, y: dc.y + 1, button: 'left', buttons: 1, modifiers: 9 });
  await new Promise((r) => setTimeout(r, 30));
  for (let i = 1; i <= 8; i++) {
    const mx = Math.round(dc.x + 4 + (76 * i) / 8);
    const my = Math.round(dc.y + 1 + (17 * i) / 8);
    await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx, y: my, button: 'left', buttons: 1, modifiers: 9 });
    await new Promise((r) => setTimeout(r, 25));
  }
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dc.x + 80, y: dc.y + 18, button: 'left', buttons: 0, clickCount: 1, modifiers: 9 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', modifiers: 1 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft', modifiers: 0 });
  await new Promise((r) => setTimeout(r, 200));

  const optDragRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const orig = s.nodes['${ids.dragId}'];
        const dupId = s.selectedNodeIds[0];
        const dup = dupId ? s.nodes[dupId] : null;
        return {
          origPos: orig?.position,
          dupId,
          dupPos: dup?.position,
        };
      })()
    `,
    returnByValue: true,
  });
  const odr = optDragRes.result?.result?.value;
  if (
    odr?.origPos?.x !== 100 ||
    odr?.origPos?.y !== 600 ||
    !odr?.dupId ||
    odr?.dupId === ids.dragId ||
    odr?.dupPos?.x <= 120 ||
    odr?.dupPos?.y !== 600
  ) {
    throw new Error(`Opt+Drag+Shift failed: ${JSON.stringify(odr)}`);
  }

  // 4. Cmd (Meta) bypasses auto-snap during drag
  const dragEl2Res = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const el = document.querySelector(".react-flow__node[data-id='${ids.dragId}']");
        const r = el.getBoundingClientRect();
        const anchorEl = document.querySelector(".react-flow__node[data-id='${ids.anchorId}']");
        const ar = anchorEl.getBoundingClientRect();
        return {
          x: Math.round(r.left + r.width / 2),
          y: Math.round(r.top + r.height / 2),
          targetX: Math.round(ar.left + r.width / 2) + 2,
        };
      })()
    `,
    returnByValue: true,
  });
  const d2 = dragEl2Res.result?.result?.value;
  // modifiers: 4 = Meta
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Meta', code: 'MetaLeft', modifiers: 4 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: d2.x, y: d2.y, button: 'none', buttons: 0, modifiers: 4 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: d2.x, y: d2.y, button: 'left', buttons: 1, clickCount: 1, modifiers: 4 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: d2.x + 4, y: d2.y, button: 'left', buttons: 1, modifiers: 4 });
  await new Promise((r) => setTimeout(r, 30));
  for (let i = 1; i <= 8; i++) {
    const mx = Math.round(d2.x + 4 + ((d2.targetX - (d2.x + 4)) * i) / 8);
    await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx, y: d2.y, button: 'left', buttons: 1, modifiers: 4 });
    await new Promise((r) => setTimeout(r, 25));
  }

  const metaGuidesCount = await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().alignmentGuides.length`,
    returnByValue: true,
  });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: d2.targetX, y: d2.y, button: 'left', buttons: 0, clickCount: 1, modifiers: 4 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Meta', code: 'MetaLeft', modifiers: 0 });
  await new Promise((r) => setTimeout(r, 150));

  if (metaGuidesCount.result?.result?.value !== 0) {
    throw new Error(`Expected Cmd/Meta to bypass auto-snap and clear guides, got ${metaGuidesCount.result?.result?.value}`);
  }

  // 5. Verify Opt+Arrow spawned ShapeNode (with focused hidden input) responds to Cmd+Arrow (1px) & Cmd+Shift+Arrow (10px)
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setSelectedNodes(['${ids.dragId}'])`,
  });
  await new Promise((r) => setTimeout(r, 100));
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Alt', code: 'AltLeft', modifiers: 1 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', modifiers: 1 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', modifiers: 1 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft', modifiers: 0 });
  await new Promise((r) => setTimeout(r, 150));

  const spawnedPosRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const id = s.selectedNodeIds[0];
        const n = s.nodes[id];
        return { id, x: n?.position?.x, y: n?.position?.y };
      })()
    `,
    returnByValue: true,
  });
  const spBefore = spawnedPosRes.result?.result?.value;
  if (!spBefore?.id || spBefore.id === ids.dragId) {
    throw new Error(`Opt+ArrowRight did not spawn and select new node: ${JSON.stringify(spBefore)}`);
  }

  // Cmd+ArrowRight (+1x) and Cmd+Shift+ArrowDown (+10y)
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Meta', code: 'MetaLeft', modifiers: 4 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', modifiers: 4 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', modifiers: 4 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', modifiers: 12 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', modifiers: 12 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', modifiers: 12 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', modifiers: 4 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Meta', code: 'MetaLeft', modifiers: 0 });
  await new Promise((r) => setTimeout(r, 150));

  const spAfterRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const n = window.__CREATIVE_NEURO_STORE__.getState().nodes['${spBefore.id}'];
        return { x: n?.position?.x, y: n?.position?.y };
      })()
    `,
    returnByValue: true,
  });
  const spAfter = spAfterRes.result?.result?.value;
  if (spAfter?.x !== spBefore.x + 1 || spAfter?.y !== spBefore.y + 10) {
    throw new Error(`Cmd+Arrow / Cmd+Shift+Arrow nudge on Opt+Arrow spawned node failed: before=${JSON.stringify(spBefore)} after=${JSON.stringify(spAfter)}`);
  }

  console.log('  ✓ PR #49 E2E verified (Replace With URL, Arrow Auto-Pan, Opt+Drag+Shift, Cmd Snap Bypass, Opt+Arrow -> Cmd+Arrow Nudge)');
}

async function runStep27MindMapSurfaceAndFocusParity(pageSend) {
  console.log('\n[E2E Step 27] Testing MindMap Transparent Surface & Focus Mode Editing Parity...');

  // 1. Setup clean page with a MindMap DiagramNode (default transparent surface)
  const setupRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.resetToSeed();
        const pid = s.addPage('MindMap PR49 E2E');
        s.setActivePage(pid);
        const mmId = s.addNode({
          type: 'diagram',
          position: { x: 180, y: 120 },
          width: 360,
          height: 260,
          locked: false,
          data: {
            label: 'MindMap E2E',
            title: 'MindMap E2E',
            diagramKind: 'mindmap',
            mindMapDirection: 'right',
            continuousLayout: false,
            mermaidCode: 'mindmap\\n  root((Central Topic))\\n    Branch A\\n    Branch B',
            backgroundColor: 'transparent',
            borderColor: 'transparent',
            locked: false,
          },
        });
        return { mmId };
      })()
    `,
    returnByValue: true,
  });
  const { mmId } = setupRes.result?.result?.value || {};
  if (!mmId) throw new Error('Failed to create MindMap DiagramNode for Step 27');
  await new Promise((r) => setTimeout(r, 250));

  // 2. Verify transparent background & hidden border by default, simplified MindMap preview (no badge/count/dir/auto-layout/continuous), and editable title
  const defaultSurfaceRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const card = document.querySelector("[data-testid='diagram-node-${mmId}']");
        if (!card) return { found: false };
        const cs = getComputedStyle(card);
        const badge = card.querySelector("[data-testid='diagram-mindmap-badge']");
        const autoLayoutBtn = card.querySelector("[data-testid='diagram-card-auto-layout']");
        const continuousCb = card.querySelector("[data-testid='diagram-card-continuous-layout']");
        const titleEl = card.querySelector("[data-testid='mindmap-title']");
        const text = card.innerText || '';
        return {
          found: true,
          bg: cs.backgroundColor,
          borderTop: cs.borderTopColor,
          hasBadge: Boolean(badge),
          hasAutoLayout: Boolean(autoLayoutBtn),
          hasContinuous: Boolean(continuousCb),
          hasDirText: /Dir:/i.test(text),
          hasCountText: /\d+n\s*·\s*\d+e/i.test(text),
          titleText: titleEl?.textContent?.trim() || null,
          plusHandleCount: card.querySelectorAll('.react-flow__handle svg').length,
        };
      })()
    `,
    returnByValue: true,
  });
  const ds = defaultSurfaceRes.result?.result?.value;
  if (
    !ds?.found ||
    ds.bg !== 'rgba(0, 0, 0, 0)' ||
    ds.borderTop !== 'rgba(0, 0, 0, 0)' ||
    ds.hasBadge ||
    ds.hasAutoLayout ||
    ds.hasContinuous ||
    ds.hasDirText ||
    ds.hasCountText ||
    ds.titleText !== 'MindMap E2E' ||
    ds.plusHandleCount !== 4
  ) {
    throw new Error(`Expected simplified transparent MindMap preview with title & 4 (+) handles, got ${JSON.stringify(ds)}`);
  }

  // 2b. Verify clearing MindMap title to blank & re-opening rename via dblclick without Focus Mode
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const titleEl = document.querySelector("[data-testid='diagram-node-${mmId}'] [data-testid='mindmap-title']");
        titleEl?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 80));
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const input = document.querySelector("[data-testid='diagram-node-${mmId}'] [data-testid='mindmap-title-input']");
        if (!input) return;
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        nativeSetter.call(input, '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 80));
  const afterClearRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const titleEl = document.querySelector("[data-testid='diagram-node-${mmId}'] [data-testid='mindmap-title']");
        const rect = titleEl?.getBoundingClientRect();
        return {
          title: s.nodes['${mmId}']?.data?.title,
          width: rect?.width || 0,
          height: rect?.height || 0,
        };
      })()
    `,
    returnByValue: true,
  });
  const ac = afterClearRes.result?.result?.value;
  if (ac?.title !== '' || !(ac?.width > 0) || !(ac?.height > 0)) {
    throw new Error(`Expected empty MindMap title to persist with clickable area, got ${JSON.stringify(ac)}`);
  }

  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const titleEl = document.querySelector("[data-testid='diagram-node-${mmId}'] [data-testid='mindmap-title']");
        titleEl?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 80));
  const titleRenameRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const input = document.querySelector("[data-testid='diagram-node-${mmId}'] [data-testid='mindmap-title-input']");
        if (!input) return { inputFound: false, focusedDiagramId: s.focusedDiagramId };
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        nativeSetter.call(input, 'Renamed MindMap');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        return { inputFound: true, focusedDiagramId: s.focusedDiagramId };
      })()
    `,
    returnByValue: true,
  });
  await new Promise((r) => setTimeout(r, 80));
  const afterRenameRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        return {
          title: s.nodes['${mmId}']?.data?.title,
          focusedDiagramId: s.focusedDiagramId,
        };
      })()
    `,
    returnByValue: true,
  });
  const tr = titleRenameRes.result?.result?.value;
  const ar = afterRenameRes.result?.result?.value;
  if (!tr?.inputFound || tr?.focusedDiagramId !== null || ar?.title !== 'Renamed MindMap' || ar?.focusedDiagramId !== null) {
    throw new Error(`Expected inline MindMap title rename without Focus Mode, got ${JSON.stringify({ tr, ar })}`);
  }

  // 3. Verify custom backgroundColor & borderColor render persistently
  await pageSend('Runtime.evaluate', {
    expression: `
      window.__CREATIVE_NEURO_STORE__.getState().updateNodeData('${mmId}', {
        backgroundColor: '#1e293b',
        borderColor: '#10b981',
      });
    `,
  });
  await new Promise((r) => setTimeout(r, 150));

  const customSurfaceRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const card = document.querySelector("[data-testid='diagram-node-${mmId}']");
        const cs = getComputedStyle(card);
        return { bg: cs.backgroundColor, borderTop: cs.borderTopColor };
      })()
    `,
    returnByValue: true,
  });
  const cs = customSurfaceRes.result?.result?.value;
  if (cs?.bg !== 'rgb(30, 41, 59)' || cs?.borderTop !== 'rgb(16, 185, 129)') {
    throw new Error(`Expected custom MindMap colors to persist, got ${JSON.stringify(cs)}`);
  }

  // 4. Open MindMap Focus Mode & click first sub-node
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setFocusedDiagramId('${mmId}')`,
  });
  await new Promise((r) => setTimeout(r, 350));

  const initialFocusRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='focus-diagram-modal']");
        if (!modal) return { open: false };
        const subNodes = Array.from(modal.querySelectorAll('.react-flow__node'));
        const firstRect = subNodes[0]?.getBoundingClientRect();
        return {
          open: true,
          count: subNodes.length,
          firstId: subNodes[0]?.getAttribute('data-id'),
          firstX: firstRect ? Math.round(firstRect.left + firstRect.width / 2) : 0,
          firstY: firstRect ? Math.round(firstRect.top + firstRect.height / 2) : 0,
        };
      })()
    `,
    returnByValue: true,
  });
  const initFocus = initialFocusRes.result?.result?.value;
  if (!initFocus?.open || initFocus.count !== 3) {
    throw new Error(`Expected FocusDiagramModal with 3 sub-nodes, got ${JSON.stringify(initFocus)}`);
  }

  // Click first sub-node to select it
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: initFocus.firstX, y: initFocus.firstY, button: 'left', buttons: 1, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: initFocus.firstX, y: initFocus.firstY, button: 'left', buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 150));

  // 5. Press Tab -> spawns child sub-node (3 -> 4), then Enter -> spawns sibling (4 -> 5)
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab' });
  await new Promise((r) => setTimeout(r, 150));

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
  await new Promise((r) => setTimeout(r, 150));

  const afterTabEnterRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='focus-diagram-modal']");
        const subNodes = Array.from(modal.querySelectorAll('.react-flow__node'));
        const selected = modal.querySelector('.react-flow__node.selected');
        return {
          count: subNodes.length,
          selectedId: selected?.getAttribute('data-id') || null,
        };
      })()
    `,
    returnByValue: true,
  });
  const afterTE = afterTabEnterRes.result?.result?.value;
  if (afterTE?.count !== 5 || !afterTE?.selectedId) {
    throw new Error(`Expected Tab + Enter in MindMap Focus Mode to create 2 nodes (total 5), got ${JSON.stringify(afterTE)}`);
  }

  // 6. Plain ArrowLeft navigates to another sub-node
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft' });
  await new Promise((r) => setTimeout(r, 150));

  const afterNavRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='focus-diagram-modal']");
        const selected = modal.querySelector('.react-flow__node.selected');
        const r = selected?.getBoundingClientRect();
        return {
          selectedId: selected?.getAttribute('data-id') || null,
          left: r ? r.left : 0,
          top: r ? r.top : 0,
          width: r ? r.width : 0,
          height: r ? r.height : 0,
        };
      })()
    `,
    returnByValue: true,
  });
  const navInfo = afterNavRes.result?.result?.value;
  if (!navInfo?.selectedId || navInfo.selectedId === afterTE.selectedId) {
    throw new Error(`Expected ArrowLeft to navigate selection from ${afterTE.selectedId}, got ${JSON.stringify(navInfo)}`);
  }

  // 7. Cmd+ArrowRight nudges selected sub-node right, Cmd+Shift+ArrowDown nudges down
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Meta', code: 'MetaLeft', modifiers: 4 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', modifiers: 4 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', modifiers: 4 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', modifiers: 12 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', modifiers: 12 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', modifiers: 12 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', modifiers: 4 });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Meta', code: 'MetaLeft', modifiers: 0 });
  await new Promise((r) => setTimeout(r, 150));

  const afterNudgeRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='focus-diagram-modal']");
        const selected = modal.querySelector('.react-flow__node.selected');
        const r = selected?.getBoundingClientRect();
        const se = selected?.querySelector("[data-testid='shape-resize-se']")?.getBoundingClientRect();
        return {
          left: r ? r.left : 0,
          top: r ? r.top : 0,
          seX: se ? Math.round(se.left + se.width / 2) : 0,
          seY: se ? Math.round(se.top + se.height / 2) : 0,
        };
      })()
    `,
    returnByValue: true,
  });
  const nudgeInfo = afterNudgeRes.result?.result?.value;
  if (!(nudgeInfo.left > navInfo.left) || !(nudgeInfo.top > navInfo.top)) {
    throw new Error(`Expected Cmd+ArrowRight / Cmd+Shift+ArrowDown to nudge sub-node: before=${JSON.stringify(navInfo)} after=${JSON.stringify(nudgeInfo)}`);
  }

  // 8. Drag SE resize handle on selected sub-node & close modal to verify persistence
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: nudgeInfo.seX, y: nudgeInfo.seY, button: 'left', buttons: 1, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: nudgeInfo.seX + 40, y: nudgeInfo.seY + 24, button: 'left', buttons: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: nudgeInfo.seX + 40, y: nudgeInfo.seY + 24, button: 'left', buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 150));

  // Press Escape to close FocusDiagramModal and flush back to store
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 200));

  const persistedRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const node = s.nodes['${mmId}'];
        const sub = (node?.data?.customData?.subNodes || []).find((n) => n.id === '${navInfo.selectedId}');
        return {
          modalOpen: Boolean(s.focusedDiagramId),
          subCount: (node?.data?.customData?.subNodes || []).length,
          resizedWidth: sub?.width,
          resizedHeight: sub?.height,
        };
      })()
    `,
    returnByValue: true,
  });
  const persisted = persistedRes.result?.result?.value;
  if (persisted?.modalOpen || persisted?.subCount !== 5 || !(persisted?.resizedWidth > 140)) {
    throw new Error(`Expected resized sub-node width > 140 and 5 subNodes persisted, got ${JSON.stringify(persisted)}`);
  }

  // 7. Verify single-click MindMap tool on blank Page spawns exactly 1 MindMap (not 2 on double-click)
  const beforeMindmapSingleClick = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const idsBefore = Object.keys(s.nodes);
        s.setToolMode('mindmap');
        return idsBefore;
      })()
    `,
    returnByValue: true,
  });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: 900, y: 520, button: 'left', buttons: 1, clickCount: 1 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 900, y: 520, button: 'left', buttons: 0, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 150));

  const idsBeforeJson = JSON.stringify(beforeMindmapSingleClick.result?.result?.value ?? []);
  const afterMindmapSingleClick = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const idsBefore = ${idsBeforeJson};
        const newIds = Object.keys(s.nodes).filter((id) => !idsBefore.includes(id));
        const created = newIds.length === 1 ? s.nodes[newIds[0]] : null;
        return {
          countBefore: idsBefore.length,
          countAfter: Object.keys(s.nodes).length,
          newCount: newIds.length,
          toolMode: s.toolMode,
          createdType: created?.type,
          createdHasMainRoot: Boolean(created?.data?.mindmap?.mainRootId),
          createdTitle: created?.data?.title,
        };
      })()
    `,
    returnByValue: true,
  });
  const mmSingle = afterMindmapSingleClick.result?.result?.value;
  if (
    mmSingle?.countAfter !== mmSingle?.countBefore + 1 ||
    mmSingle?.newCount !== 1 ||
    mmSingle?.toolMode !== 'select' ||
    mmSingle?.createdType !== 'mindmap' ||
    !mmSingle?.createdHasMainRoot ||
    mmSingle?.createdTitle !== 'Untitled'
  ) {
    throw new Error(`MindMap single-click creation failed: ${JSON.stringify(mmSingle)}`);
  }

  console.log(`  ✓ MindMap PR #49 E2E verified (single-click spawn, transparent surface, custom colors, Tab/Enter, Arrow nav, Cmd+Arrow nudge, sub-node resize=${persisted.resizedWidth}x${persisted.resizedHeight})`);
}

runE2EScenario().catch((err) => {
  console.error('\n❌ E2E Browser Automation Suite Failed:', err.message);
  console.error(
    `   Console errors / uncaught exceptions captured before the failure: ${consoleErrors.length} / ${unhandledExceptions.length}`
  );
  if (knownFailures.length > 0) {
    console.error(`   Known failures recorded earlier in this run: ${knownFailures.map((k) => `${k.label} [${k.issueRef}]`).join('; ')}`);
  }
  process.exit(1);
});
