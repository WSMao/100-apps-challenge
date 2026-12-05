/**
 * Creative-Neuro Real-Browser Chrome CDP E2E Verification Suite for Spec #81 (Diagram redesign, #82-#87)
 *
 * Covers (against the real dist/index.html in Headless Chrome):
 *  - #82: Page adaptive transparent surface (light & dark), Workflow header icon, 4-edge '+' ConnectorHandles
 *         (real hover + click quick-add), independent viewport (wheel zoom + Fit), header drag keeps inner layout,
 *         Page Auto Layout vs Diagram Auto Layout isolation
 *  - #83: Page Direct Editing via the shared left Toolbar (creates inner objects, not Page objects),
 *         Reading mode guard, clicking outside reverts the toolbar target back to Page level
 *  - #84: Auto Layout 1s flash + Continuous persistent highlight + Auto Layout Pop-out Menu settings, Focus Mode toolbar
 *  - #85: Right-side Mermaid panel (Page + Focus), strict scope non-destructive sync, syntax-error guard
 *  - #86: Mermaid Pop-out Menu (Mermaid Type, Pure Mermaid Mode warning / highlight / cancel / confirm)
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

function assert(cond, message, detail) {
  if (!cond) {
    throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
  }
}

async function screenshot(pageSend, screenshotsDir, appRoot, name) {
  const ss = await pageSend('Page.captureScreenshot', { format: 'png' });
  const file = path.join(screenshotsDir, name);
  fs.writeFileSync(file, Buffer.from(ss.result.data, 'base64'));
  console.log(
    `  ✓ Captured real browser screenshot: ${path.relative(appRoot, file)} (${fs.statSync(file).size} bytes)`
  );
}

/** Returns the center of an element (by selector) as viewport coordinates, or null. */
async function centerOf(pageSend, selector) {
  return evalExpr(
    pageSend,
    `
    (() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: r.width, h: r.height };
    })()
  `
  );
}

async function hoverAt(pageSend, x, y) {
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: Math.round(x),
    y: Math.round(y),
    button: 'none',
    buttons: 0,
  });
  await sleep(80);
}

async function readDiagram(pageSend, id) {
  return evalExpr(
    pageSend,
    `
    (() => {
      const s = ${STORE}.getState();
      const n = s.nodes[${JSON.stringify(id)}];
      const d = n?.data?.diagram;
      return d
        ? {
            mode: d.mode,
            nodeCount: d.nodes.length,
            edgeCount: d.edges.length,
            nodes: d.nodes.map((x) => ({ id: x.id, type: x.type, x: Math.round(x.position.x), y: Math.round(x.position.y), locked: Boolean(x.locked || x.data?.locked), label: x.data?.label })),
            viewport: d.viewport,
            continuousLayout: d.continuousLayout,
            orientation: d.diagramOrientation,
            spacing: d.layoutSpacing,
            routing: d.connectorRouting,
            lineJumps: d.lineJumpsEnabled,
            mermaidPanelOpen: d.mermaidPanelOpen,
            mermaidSyncEnabled: d.mermaidSyncEnabled,
            mermaidType: d.mermaidType,
            pureMermaidMode: d.pureMermaidMode,
            mermaidCode: d.mermaidCode,
            width: n.width,
            height: n.height,
            position: n.position,
          }
        : null;
    })()
  `
  );
}

function setSelectValue(pageSend, selector, value) {
  return evalExpr(
    pageSend,
    `
    (() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()
  `
  );
}

export async function runStep32DiagramRedesignSuite(pageSend, screenshotsDir, appRoot) {
  console.log('\n[E2E Step 32] Testing redesigned Diagram (Spec #81: #82-#87) in real browser...');

  // ---------------------------------------------------------------------------
  // Setup: clean page, light theme, one Diagram + one Page-level Shape
  // ---------------------------------------------------------------------------
  const setup = await evalExpr(
    pageSend,
    `
    (async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      window.__E2E_PRIOR_THEME__ = s.themeMode;
      s.resetToSeed();
      s.setThemeMode('light');
      const pid = s.addPage('Diagram Redesign E2E');
      s.setActivePage(pid);
      await sleep(150);
      const st = ${STORE}.getState();
      const diagId = st.addNode({
        type: 'diagram',
        position: { x: 220, y: 140 },
        width: 520,
        height: 340,
        locked: false,
        data: { label: 'Redesign E2E', title: 'Redesign E2E', locked: false },
      });
      const pageShapeId = st.addNode({
        type: 'shape',
        position: { x: 900, y: 160 },
        width: 160,
        height: 60,
        data: { label: 'Page Shape', locked: false },
      });
      await sleep(200);
      await sleep(500);
      return { diagId, pageShapeId };
    })()
  `
  );
  const { diagId, pageShapeId } = setup || {};
  assert(diagId && pageShapeId, 'Step 32 setup failed', setup);

  const nodeSel = `[data-testid='diagram-node-${diagId}']`;
  const rfSel = `.react-flow__node[data-id='${diagId}']`;

  // ---------------------------------------------------------------------------
  // #82-A: default state, adaptive transparent surface (light + dark), header icon, 4-edge '+' handles
  // ---------------------------------------------------------------------------
  const initial = await readDiagram(pageSend, diagId);
  assert(
    initial &&
      initial.mode === 'editing' &&
      initial.mermaidPanelOpen === false &&
      initial.pureMermaidMode === false &&
      initial.mermaidType === 'flowchart' &&
      initial.continuousLayout === false &&
      initial.orientation === 'TB',
    'Expected new Diagram defaults (editing / panel closed / not pure / flowchart / not continuous / TB)',
    initial
  );

  const surfaceInfo = await evalExpr(
    pageSend,
    `
    (() => {
      const card = document.querySelector(${JSON.stringify(nodeSel)});
      const rf = document.querySelector(${JSON.stringify(rfSel)});
      if (!card || !rf) return { found: false };
      const cs = getComputedStyle(card);
      const header = card.querySelector("[data-testid='diagram-header-${diagId}']");
      const targets = Array.from(rf.querySelectorAll('.react-flow__handle.target'));
      const sources = Array.from(rf.querySelectorAll('.react-flow__handle.source'));
      return {
        found: true,
        transparentAttr: card.getAttribute('data-transparent'),
        bg: cs.backgroundColor,
        hasIconSvg: Boolean(header?.querySelector('svg')),
        hasLegacyDot: Boolean(header?.querySelector('span.rounded-full.bg-indigo-500')),
        titleText: header?.querySelector("[data-testid='diagram-title']")?.textContent?.trim() ?? null,
        targetCount: targets.length,
        sourceCount: sources.length,
        plusSvgCount: sources.filter((h) => Boolean(h.querySelector('svg'))).length,
        restOpacities: sources.map((h) => getComputedStyle(h).opacity),
        legacyDotHandles: rf.querySelectorAll('.\\\\!w-2\\\\.5.\\\\!h-2\\\\.5').length,
      };
    })()
  `
  );
  assert(
    surfaceInfo.found &&
      surfaceInfo.transparentAttr === 'true' &&
      surfaceInfo.bg === 'rgba(0, 0, 0, 0)' &&
      surfaceInfo.hasIconSvg &&
      !surfaceInfo.hasLegacyDot &&
      surfaceInfo.titleText === 'Redesign E2E' &&
      surfaceInfo.targetCount === 4 &&
      surfaceInfo.sourceCount === 4 &&
      surfaceInfo.plusSvgCount === 4 &&
      surfaceInfo.restOpacities.every((o) => Number(o) === 0) &&
      surfaceInfo.legacyDotHandles === 0,
    'Expected transparent light surface, header icon, title and 4 hidden (+) handles on Diagram',
    surfaceInfo
  );

  await evalExpr(pageSend, `${STORE}.getState().setThemeMode('dark')`);
  await sleep(250);
  const darkSurface = await evalExpr(
    pageSend,
    `
    (() => {
      const card = document.querySelector(${JSON.stringify(nodeSel)});
      const cs = getComputedStyle(card);
      return { transparentAttr: card.getAttribute('data-transparent'), bg: cs.backgroundColor };
    })()
  `
  );
  assert(
    darkSurface.transparentAttr === 'true' && darkSurface.bg === 'rgba(0, 0, 0, 0)',
    'Expected Diagram surface to stay adaptive-transparent in dark theme',
    darkSurface
  );
  await evalExpr(pageSend, `${STORE}.getState().setThemeMode('light')`);
  await sleep(250);
  console.log('  ✓ #82 adaptive transparent surface (light/dark), header icon & 4 hidden (+) handles verified');

  // ---------------------------------------------------------------------------
  // #82-B: real hover + click on right '+' handle quick-adds a 160x60 Shape connected to the Diagram
  // ---------------------------------------------------------------------------
  const diagCenter = await centerOf(pageSend, rfSel);
  await hoverAt(pageSend, diagCenter.x, diagCenter.y);
  const rightPlus = await centerOf(pageSend, `${rfSel} .react-flow__handle.source[data-handleid='right']`);
  assert(rightPlus, 'Right (+) source handle not found on Diagram');
  const beforeAdd = await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); const p = s.pages[s.activePageId]; return { n: p.nodeIds.length, e: Object.keys(s.edges).length }; })()`
  );
  await hoverAt(pageSend, rightPlus.x, rightPlus.y);
  await clickAt(pageSend, rightPlus.x, rightPlus.y);
  await sleep(300);
  const afterAdd = await evalExpr(
    pageSend,
    `
    (() => {
      const s = ${STORE}.getState();
      const p = s.pages[s.activePageId];
      const edge = Object.values(s.edges).find((e) => e.source === ${JSON.stringify(diagId)});
      const spawned = edge ? s.nodes[edge.target] : null;
      return {
        n: p.nodeIds.length,
        e: Object.keys(s.edges).length,
        sourceHandle: edge?.sourceHandle,
        targetHandle: edge?.targetHandle,
        spawnedType: spawned?.type,
        w: spawned?.width,
        h: spawned?.height,
      };
    })()
  `
  );
  assert(
    afterAdd.n === beforeAdd.n + 1 &&
      afterAdd.e === beforeAdd.e + 1 &&
      afterAdd.sourceHandle === 'right' &&
      afterAdd.targetHandle === 'left' &&
      afterAdd.spawnedType === 'shape' &&
      afterAdd.w === 160 &&
      afterAdd.h === 60,
    'Expected clicking Diagram right (+) to spawn a 160x60 Shape connected via right->left',
    { beforeAdd, afterAdd }
  );
  console.log('  ✓ #82 real hover + click on Diagram (+) quick-adds a 160x60 connected Shape:', JSON.stringify(afterAdd));

  // ---------------------------------------------------------------------------
  // Seed inner objects (via the Diagram's own store actions) for viewport/layout isolation checks
  // ---------------------------------------------------------------------------
  const seeded = await evalExpr(
    pageSend,
    `
    (() => {
      const s = ${STORE}.getState();
      const a = s.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'shape', position: { x: 40, y: 40 }, width: 120, height: 50, data: { label: 'Alpha' } });
      const b = s.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'shape', position: { x: 700, y: 520 }, width: 120, height: 50, data: { label: 'Beta' } });
      const c = s.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'shape', position: { x: 60, y: 520 }, width: 120, height: 50, data: { label: 'Gamma' } });
      s.addDiagramInnerEdge(${JSON.stringify(diagId)}, { source: a, target: b, sourceHandle: 'right', targetHandle: 'left' });
      s.addDiagramInnerEdge(${JSON.stringify(diagId)}, { source: a, target: c, sourceHandle: 'bottom', targetHandle: 'top' });
      return { a, b, c };
    })()
  `
  );
  assert(seeded?.a && seeded?.b && seeded?.c, 'Failed to seed Diagram inner objects', seeded);
  await sleep(250);

  // ---------------------------------------------------------------------------
  // #82-C: independent viewport (real wheel zoom inside viewport + Fit) & isolation from Page
  // ---------------------------------------------------------------------------
  const vpBefore = (await readDiagram(pageSend, diagId)).viewport;
  const pageShapeBefore = await evalExpr(
    pageSend,
    `(() => { const n = ${STORE}.getState().nodes[${JSON.stringify(pageShapeId)}]; return { x: n.position.x, y: n.position.y }; })()`
  );
  const vpCenter = await centerOf(pageSend, `${nodeSel} [data-diagram-viewport='true']`);
  assert(vpCenter, 'Diagram viewport element not found');
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: vpCenter.x,
    y: vpCenter.y,
    deltaX: 0,
    deltaY: -240,
    modifiers: 0,
  });
  await sleep(250);
  const vpAfterWheel = (await readDiagram(pageSend, diagId)).viewport;
  assert(
    vpAfterWheel.zoom !== vpBefore.zoom || vpAfterWheel.x !== vpBefore.x || vpAfterWheel.y !== vpBefore.y,
    'Expected wheel inside Diagram viewport to change its internal viewport',
    { vpBefore, vpAfterWheel }
  );
  const pageVp = await evalExpr(
    pageSend,
    `document.querySelector('.react-flow__viewport')?.style.transform || ''`
  );

  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-fit-${diagId}']")?.click()`);
  await sleep(300);
  const vpFit = (await readDiagram(pageSend, diagId)).viewport;
  assert(
    vpFit.zoom < 1 || vpFit.x !== vpBefore.x || vpFit.y !== vpBefore.y,
    'Expected Fit to adjust viewport so far-apart inner objects are visible',
    { vpFit }
  );
  const pageShapeAfterFit = await evalExpr(
    pageSend,
    `(() => { const n = ${STORE}.getState().nodes[${JSON.stringify(pageShapeId)}]; return { x: n.position.x, y: n.position.y }; })()`
  );
  assert(
    pageShapeAfterFit.x === pageShapeBefore.x && pageShapeAfterFit.y === pageShapeBefore.y,
    'Diagram viewport interaction must not move Page objects',
    { pageShapeBefore, pageShapeAfterFit }
  );
  console.log('  ✓ #82 independent viewport wheel zoom + Fit verified:', JSON.stringify({ vpBefore, vpAfterWheel, vpFit, pageVp }));

  // Header drag moves the Diagram on Page while inner relative positions stay identical
  const innerBeforeDrag = (await readDiagram(pageSend, diagId)).nodes.map((n) => `${n.id}:${n.x},${n.y}`).join('|');
  const posBeforeDrag = (await readDiagram(pageSend, diagId)).position;
  const grab = await evalExpr(
    pageSend,
    `
    (() => {
      const handle = document.querySelector(${JSON.stringify(nodeSel)})?.querySelector('.diagram-drag-handle');
      if (!handle) return null;
      const hr = handle.getBoundingClientRect();
      const y = Math.round(hr.top + hr.height / 2);
      for (let x = Math.round(hr.left + 8); x < hr.right - 4; x += 4) {
        const hit = document.elementFromPoint(x, y);
        if (!hit || !handle.contains(hit)) continue;
        if (hit.closest('button,input,select,textarea,.nodrag')) continue;
        return { x, y };
      }
      return null;
    })()
  `
  );
  assert(grab, 'No draggable header point found on Diagram');
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: grab.x, y: grab.y, button: 'none', buttons: 0 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: grab.x, y: grab.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 8; i += 1) {
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: grab.x + i * 10,
      y: grab.y + i * 6,
      button: 'left',
      buttons: 1,
    });
    await sleep(25);
  }
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: grab.x + 80, y: grab.y + 48, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(350);
  const afterDrag = await readDiagram(pageSend, diagId);
  const innerAfterDrag = afterDrag.nodes.map((n) => `${n.id}:${n.x},${n.y}`).join('|');
  assert(
    afterDrag.position.x !== posBeforeDrag.x || afterDrag.position.y !== posBeforeDrag.y,
    'Expected header drag to move the Diagram on the Page',
    { posBeforeDrag, after: afterDrag.position }
  );
  assert(innerAfterDrag === innerBeforeDrag, 'Dragging the Diagram must not change inner object positions', {
    innerBeforeDrag,
    innerAfterDrag,
  });
  console.log('  ✓ #82 Diagram header drag moves the card with inner relative positions unchanged');

  // Page Auto Layout must not touch Diagram internals; Diagram Auto Layout must not touch Page objects
  await evalExpr(pageSend, `${STORE}.getState().autoLayoutPage('TB')`);
  await sleep(500);
  const afterPageLayout = await readDiagram(pageSend, diagId);
  assert(
    afterPageLayout.nodes.map((n) => `${n.id}:${n.x},${n.y}`).join('|') === innerBeforeDrag,
    'Page Auto Layout must not change Diagram inner positions',
    { innerBeforeDrag, after: afterPageLayout.nodes }
  );
  const pageShapeBeforeDiagLayout = await evalExpr(
    pageSend,
    `(() => { const n = ${STORE}.getState().nodes[${JSON.stringify(pageShapeId)}]; return { x: Math.round(n.position.x), y: Math.round(n.position.y) }; })()`
  );
  await evalExpr(pageSend, `${STORE}.getState().runDiagramAutoLayout(${JSON.stringify(diagId)})`);
  await sleep(500);
  const afterDiagLayout = await readDiagram(pageSend, diagId);
  const pageShapeAfterDiagLayout = await evalExpr(
    pageSend,
    `(() => { const n = ${STORE}.getState().nodes[${JSON.stringify(pageShapeId)}]; return { x: Math.round(n.position.x), y: Math.round(n.position.y) }; })()`
  );
  assert(
    afterDiagLayout.nodes.map((n) => `${n.id}:${n.x},${n.y}`).join('|') !== innerBeforeDrag,
    'Expected Diagram Auto Layout to rearrange inner objects',
    { before: innerBeforeDrag, after: afterDiagLayout.nodes }
  );
  assert(
    pageShapeAfterDiagLayout.x === pageShapeBeforeDiagLayout.x && pageShapeAfterDiagLayout.y === pageShapeBeforeDiagLayout.y,
    'Diagram Auto Layout must not change Page object positions',
    { pageShapeBeforeDiagLayout, pageShapeAfterDiagLayout }
  );
  console.log('  ✓ #82 Page / Diagram Auto Layout scopes are mutually isolated');

  await screenshot(pageSend, screenshotsDir, appRoot, '11_diagram_redesign_page_surface.png');

  // ---------------------------------------------------------------------------
  // #84: Auto Layout 1s flash, Continuous persistent highlight, and Pop-out Menu settings
  // ---------------------------------------------------------------------------
  const autoSel = `[data-testid='diagram-auto-layout-${diagId}']`;
  const flashIdle = await evalExpr(
    pageSend,
    `document.querySelector(${JSON.stringify(autoSel)})?.getAttribute('data-auto-layout-active')`
  );
  assert(flashIdle === 'false', 'Expected Auto Layout button idle before click', flashIdle);
  await evalExpr(pageSend, `document.querySelector(${JSON.stringify(autoSel)})?.click()`);
  await sleep(150);
  const flashOn = await evalExpr(
    pageSend,
    `document.querySelector(${JSON.stringify(autoSel)})?.getAttribute('data-auto-layout-active')`
  );
  await sleep(1250);
  const flashOff = await evalExpr(
    pageSend,
    `document.querySelector(${JSON.stringify(autoSel)})?.getAttribute('data-auto-layout-active')`
  );
  assert(flashOn === 'true' && flashOff === 'false', 'Expected Auto Layout button to flash ~1s then return to idle', {
    flashOn,
    flashOff,
  });

  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-auto-layout-menu-btn-${diagId}']")?.click()`);
  await sleep(150);
  const popoverOpen = await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='diagram-auto-layout-popover']"))`);
  assert(popoverOpen, 'Expected Auto Layout Pop-out Menu to open');

  assert(await setSelectValue(pageSend, "[data-testid='focus-diagram-direction']", 'LR'), 'Direction select missing');
  assert(await setSelectValue(pageSend, "[data-testid='focus-diagram-spacing']", 'compact'), 'Spacing select missing');
  await evalExpr(pageSend, `document.querySelector("[data-testid='focus-routing-bezier']")?.click()`);
  await evalExpr(pageSend, `document.querySelector("[data-testid='focus-diagram-line-jump-toggle']")?.click()`);
  await sleep(200);
  const menuSettings = await readDiagram(pageSend, diagId);
  assert(
    menuSettings.orientation === 'LR' &&
      menuSettings.spacing === 'compact' &&
      menuSettings.routing === 'bezier' &&
      menuSettings.lineJumps === true,
    'Expected Pop-out Menu to persist direction / spacing / routing / line jump settings',
    menuSettings
  );

  await evalExpr(pageSend, `document.querySelector("[data-testid='focus-diagram-continuous-checkbox']")?.click()`);
  await sleep(1400);
  const continuousOn = await evalExpr(
    pageSend,
    `({ attr: document.querySelector(${JSON.stringify(autoSel)})?.getAttribute('data-auto-layout-active') })`
  );
  const continuousDoc = await readDiagram(pageSend, diagId);
  assert(
    continuousDoc.continuousLayout === true && continuousOn.attr === 'true',
    'Expected Continuous=true to keep Auto Layout highlighted beyond 1s',
    { continuousDoc: continuousDoc.continuousLayout, continuousOn }
  );

  // Continuous: adding an inner node triggers automatic re-layout (and Lock=true objects are skipped)
  const lockedProbe = await evalExpr(
    pageSend,
    `
    (() => {
      const s = ${STORE}.getState();
      const lockedId = s.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'shape', position: { x: 333, y: 444 }, width: 100, height: 40, locked: true, data: { label: 'Locked', locked: true } });
      // #84 Floating: an unconnected object is Floating and stays in place (default 不排列), so connect it
      // to an existing unlocked object to make it part of the laid-out graph.
      const addedId = s.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'shape', position: { x: 10, y: 10 }, width: 100, height: 40, data: { label: 'Continuous Add' } });
      const peer = ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.nodes.find((n) => n.id !== addedId && n.id !== lockedId && !n.locked && n.type === 'shape');
      ${STORE}.getState().addDiagramInnerEdge(${JSON.stringify(diagId)}, { source: peer.id, target: addedId, type: 'smoothstep' });
      return { lockedId };
    })()
  `
  );
  await sleep(600);
  const afterContinuousAdd = await readDiagram(pageSend, diagId);
  const lockedNode = afterContinuousAdd.nodes.find((n) => n.id === lockedProbe.lockedId);
  assert(
    lockedNode && lockedNode.x === 333 && lockedNode.y === 444,
    'Expected Lock=true Diagram object to be skipped by Continuous Auto Layout',
    lockedNode
  );
  const addedNode = afterContinuousAdd.nodes.find((n) => n.label === 'Continuous Add');
  assert(
    addedNode && !(addedNode.x === 10 && addedNode.y === 10),
    'Expected Continuous Auto Layout to reposition newly added inner node',
    addedNode
  );
  await evalExpr(pageSend, `document.querySelector("[data-testid='focus-diagram-continuous-checkbox']")?.click()`);
  await sleep(200);
  console.log('  ✓ #84 Auto Layout 1s flash, Continuous persistent highlight & Pop-out Menu settings verified');

  // ---------------------------------------------------------------------------
  // #83: Page Direct Editing via shared left Toolbar + Reading guard + exit on outside click
  // ---------------------------------------------------------------------------
  await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); s.setSelectedNodes([${JSON.stringify(diagId)}]); })()`
  );
  await sleep(250);
  const toolbarTarget = await evalExpr(
    pageSend,
    `document.querySelector("[data-testid='workspace-toolbar']")?.getAttribute('data-active-diagram-target')`
  );
  assert(toolbarTarget === diagId, 'Expected shared Toolbar to target the selected editing Diagram', toolbarTarget);

  const nodeCountsBeforeCreate = await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); return { page: s.pages[s.activePageId].nodeIds.length, inner: s.nodes[${JSON.stringify(diagId)}].data.diagram.nodes.length }; })()`
  );
  await evalExpr(pageSend, `document.querySelector("[data-testid='tool-btn-text']")?.click()`);
  await sleep(150);
  // Pick an empty spot inside the Diagram viewport (re-resolve after layout changes)
  const emptySpot = await evalExpr(
    pageSend,
    `
    (() => {
      const vp = document.querySelector(${JSON.stringify(nodeSel + " [data-diagram-viewport='true']")});
      if (!vp) return null;
      const r = vp.getBoundingClientRect();
      for (let fy = 0.9; fy >= 0.1; fy -= 0.1) {
        for (let fx = 0.1; fx <= 0.9; fx += 0.1) {
          const x = Math.round(r.left + r.width * fx);
          const y = Math.round(r.top + r.height * fy);
          const hit = document.elementFromPoint(x, y);
          if (hit && vp.contains(hit) && !hit.closest("[data-testid^='diagram-inner-node-'],svg,button,input")) return { x, y };
        }
      }
      return null;
    })()
  `
  );
  assert(emptySpot, 'No empty spot found inside Diagram viewport');
  await clickAt(pageSend, emptySpot.x, emptySpot.y);
  await sleep(350);
  const nodeCountsAfterCreate = await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); return { page: s.pages[s.activePageId].nodeIds.length, inner: s.nodes[${JSON.stringify(diagId)}].data.diagram.nodes.length, tool: s.toolMode }; })()`
  );
  assert(
    nodeCountsAfterCreate.inner === nodeCountsBeforeCreate.inner + 1 &&
      nodeCountsAfterCreate.page === nodeCountsBeforeCreate.page,
    'Expected Page Toolbar Text tool to create the object inside the Diagram, not on the Page',
    { nodeCountsBeforeCreate, nodeCountsAfterCreate }
  );

  // Reading mode: Direct editing guard (toolbar creation / inner add rejected)
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-mode-toggle-${diagId}']")?.click()`);
  await sleep(200);
  const readingState = await evalExpr(
    pageSend,
    `
    (() => {
      const s = ${STORE}.getState();
      const id = s.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'shape', position: { x: 5, y: 5 }, data: { label: 'Should Not Exist' } });
      const d = s.nodes[${JSON.stringify(diagId)}].data.diagram;
      return {
        mode: d.mode,
        attr: document.querySelector(${JSON.stringify(nodeSel)})?.getAttribute('data-mode'),
        rejected: id === null || id === undefined,
        exists: d.nodes.some((n) => n.data?.label === 'Should Not Exist'),
        toolbarTarget: document.querySelector("[data-testid='workspace-toolbar']")?.getAttribute('data-active-diagram-target'),
      };
    })()
  `
  );
  assert(
    readingState.mode === 'reading' && readingState.attr === 'reading' && !readingState.exists && readingState.toolbarTarget === '',
    'Expected Reading mode to block inner edits and release the Toolbar target',
    readingState
  );
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-mode-toggle-${diagId}']")?.click()`);
  await sleep(200);

  // Clicking Page-level empty space reverts toolbar targeting back to the Page
  await evalExpr(pageSend, `document.querySelector("[data-testid='tool-btn-select']")?.click()`);
  const pageEmpty = await evalExpr(
    pageSend,
    `
    (() => {
      const pane = document.querySelector('.react-flow__pane');
      if (!pane) return null;
      const r = pane.getBoundingClientRect();
      for (let fy = 0.95; fy >= 0.5; fy -= 0.05) {
        for (let fx = 0.05; fx <= 0.95; fx += 0.05) {
          const x = Math.round(r.left + r.width * fx);
          const y = Math.round(r.top + r.height * fy);
          const hit = document.elementFromPoint(x, y);
          if (hit && hit.classList.contains('react-flow__pane')) return { x, y };
        }
      }
      return null;
    })()
  `
  );
  assert(pageEmpty, 'No empty Page-level pane spot found');
  await clickAt(pageSend, pageEmpty.x, pageEmpty.y);
  await sleep(300);
  const afterOutside = await evalExpr(
    pageSend,
    `
    (() => {
      const s = ${STORE}.getState();
      return {
        target: document.querySelector("[data-testid='workspace-toolbar']")?.getAttribute('data-active-diagram-target'),
        selected: s.selectedNodeIds,
        activeDiagramSelection: s.activeDiagramSelection,
      };
    })()
  `
  );
  assert(
    afterOutside.target === '' && !afterOutside.selected.includes(diagId),
    'Expected clicking Page empty space to revert Toolbar targeting to the Page',
    afterOutside
  );
  console.log('  ✓ #83 shared Toolbar targets the Diagram when active, Reading guard & outside-click revert verified');

  // ---------------------------------------------------------------------------
  // #85: right-side Mermaid panel on Page (toggle), strict scope + non-destructive sync + syntax guard
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `${STORE}.getState().setSelectedNodes([${JSON.stringify(diagId)}])`);
  await sleep(150);
  const outOfScope = await evalExpr(
    pageSend,
    `
    (() => {
      const s = ${STORE}.getState();
      const imgId = s.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'image', position: { x: 500, y: 60 }, width: 100, height: 80, data: { label: 'Pic', imageUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' } });
      const penId = s.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'freehand', position: { x: 520, y: 200 }, width: 80, height: 40, data: { label: '' } });
      const lockedShape = s.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'shape', position: { x: 640, y: 300 }, width: 110, height: 46, data: { label: 'KeepMe' } });
      return { imgId, penId, lockedShape };
    })()
  `
  );
  assert(outOfScope?.imgId && outOfScope?.penId, 'Failed to create out-of-scope Diagram objects', outOfScope);

  const panelClosed = await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='diagram-mermaid-panel-${diagId}']"))`);
  assert(panelClosed === false, 'Mermaid panel must default to closed');
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-mermaid-toggle-${diagId}']")?.click()`);
  await sleep(300);
  const panelGeom = await evalExpr(
    pageSend,
    `
    (() => {
      const panel = document.querySelector("[data-testid='diagram-mermaid-panel-${diagId}']");
      const vp = document.querySelector(${JSON.stringify(nodeSel + " [data-diagram-viewport='true']")});
      if (!panel || !vp) return { found: false };
      const pr = panel.getBoundingClientRect();
      // Compare against the clipped viewport host (overflow-hidden wrapper), not the raw viewport box
      const vr = (vp.parentElement || vp).getBoundingClientRect();
      return {
        found: true,
        side: panel.getAttribute('data-side'),
        panelRightOfViewport: pr.left >= vr.right - 2,
        buttons: ['open', 'save', 'save-as', 'to-canvas', 'sync-toggle'].map((k) => Boolean(panel.querySelector("[data-testid='diagram-mermaid-" + k + "']"))),
        canvasToMermaid: Boolean(panel.querySelector("[data-testid='diagram-canvas-to-mermaid']")),
        hasTooltips: Array.from(panel.querySelectorAll('button[title]')).length >= 6,
      };
    })()
  `
  );
  assert(
    panelGeom.found &&
      panelGeom.side === 'right' &&
      panelGeom.panelRightOfViewport &&
      panelGeom.buttons.every(Boolean) &&
      panelGeom.canvasToMermaid &&
      panelGeom.hasTooltips,
    'Expected right-side Mermaid panel with 6 compact icon buttons + tooltips on Page',
    panelGeom
  );

  // ← Canvas -> Mermaid: only in-scope objects exported
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-canvas-to-mermaid']")?.click()`);
  await sleep(250);
  const exported = (await readDiagram(pageSend, diagId)).mermaidCode;
  assert(
    typeof exported === 'string' &&
      exported.includes('Alpha') &&
      exported.includes('KeepMe') &&
      !exported.includes('Pic') &&
      !/freehand/i.test(exported),
    'Expected exported Mermaid to include in-scope Shapes and drop Image / Freehand',
    exported
  );
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-canvas-to-mermaid']")?.click()`);
  await sleep(200);

  // → Mermaid -> Canvas: import new Mermaid, keep out-of-scope objects + preserve existing coordinates
  const preImportAlpha = (await readDiagram(pageSend, diagId)).nodes.find((n) => n.label === 'Alpha');
  const importCode = 'flowchart TD\n  AlphaId["Alpha"] --> NewOne["Imported One"]\n  NewOne --> NewTwo{"Decide"}';
  await evalExpr(
    pageSend,
    `${STORE}.getState().setDiagramMermaidCode(${JSON.stringify(diagId)}, ${JSON.stringify(importCode)})`
  );
  await sleep(250);
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-mermaid-to-canvas']")?.click()`);
  await sleep(500);
  const imported = await readDiagram(pageSend, diagId);
  const labels = imported.nodes.map((n) => n.label);
  assert(
    labels.includes('Imported One') && labels.includes('Decide'),
    'Expected → to import Mermaid nodes onto the Diagram canvas',
    labels
  );
  assert(
    imported.nodes.some((n) => n.type === 'image') && imported.nodes.some((n) => n.type === 'freehand'),
    'Expected Mermaid import to non-destructively preserve out-of-scope Image / Freehand objects',
    imported.nodes.map((n) => n.type)
  );
  assert(!preImportAlpha || imported.nodes.some((n) => n.label === 'Alpha'), 'Existing in-scope node vanished on import');

  // Syntax error guard: invalid Mermaid keeps the canvas intact and shows an error banner
  const beforeBad = (await readDiagram(pageSend, diagId)).nodes.length;
  await evalExpr(
    pageSend,
    `${STORE}.getState().setDiagramMermaidCode(${JSON.stringify(diagId)}, ${JSON.stringify('flowchart TD\n  A[Unclosed --> ((')})`
  );
  await sleep(250);
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-mermaid-to-canvas']")?.click()`);
  await sleep(400);
  const afterBad = await evalExpr(
    pageSend,
    `({ count: ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.nodes.length, banner: Boolean(document.querySelector("[data-testid='diagram-mermaid-syntax-error']")) })`
  );
  assert(
    afterBad.count === beforeBad && afterBad.banner === true,
    'Expected invalid Mermaid to keep the canvas intact and show a syntax error banner',
    { beforeBad, afterBad }
  );
  // Restore a valid document for later steps
  await evalExpr(
    pageSend,
    `${STORE}.getState().setDiagramMermaidCode(${JSON.stringify(diagId)}, ${JSON.stringify(importCode)})`
  );
  await sleep(200);
  await screenshot(pageSend, screenshotsDir, appRoot, '12_diagram_redesign_mermaid_panel.png');
  console.log('  ✓ #85 right-side Mermaid panel, strict scope, non-destructive sync & syntax guard verified');

  // ---------------------------------------------------------------------------
  // #86: Mermaid Pop-out Menu (type + Pure Mermaid Mode warning / highlight / cancel / confirm)
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-mermaid-menu-btn-${diagId}']")?.click()`);
  await sleep(200);
  const typeInfo = await evalExpr(
    pageSend,
    `
    (() => {
      const sel = document.querySelector("[data-testid='diagram-mermaid-type-select']");
      return sel
        ? { value: sel.value, options: Array.from(sel.options).map((o) => o.value), hasPreview: Boolean(document.querySelector("[data-testid='diagram-mermaid-type-preview']")?.textContent?.trim()) }
        : null;
    })()
  `
  );
  assert(
    typeInfo && typeInfo.value === 'flowchart' && typeInfo.options.length >= 4 && typeInfo.hasPreview,
    'Expected Mermaid Pop-out Menu with Flowchart default + common types + preview',
    typeInfo
  );

  // Enabling Pure Mermaid Mode with out-of-scope objects -> warning + highlight, nothing removed yet
  const beforePure = (await readDiagram(pageSend, diagId)).nodes.length;
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-pure-mermaid-checkbox']")?.click()`);
  await sleep(300);
  const warning = await evalExpr(
    pageSend,
    `
    (() => ({
      warning: Boolean(document.querySelector("[data-testid='diagram-pure-mermaid-warning']")),
      highlighted: document.querySelectorAll("[data-out-of-scope-highlight='true']").length,
      count: ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.nodes.length,
      pure: ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.pureMermaidMode,
    }))()
  `
  );
  assert(
    warning.warning && warning.highlighted >= 2 && warning.count === beforePure && warning.pure === false,
    'Expected Pure Mermaid Mode to warn + highlight out-of-scope objects without removing them yet',
    warning
  );
  await screenshot(pageSend, screenshotsDir, appRoot, '13_diagram_redesign_pure_mermaid_warning.png');

  // Cancel keeps everything intact
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-pure-mermaid-cancel']")?.click()`);
  await sleep(250);
  const afterCancel = await readDiagram(pageSend, diagId);
  assert(
    afterCancel.nodeCount === beforePure && afterCancel.pureMermaidMode === false,
    'Expected Cancel to keep objects and leave Pure Mermaid Mode off',
    { beforePure, afterCancel: afterCancel.nodeCount, pure: afterCancel.pureMermaidMode }
  );

  // Confirm removes only out-of-scope objects, then toolbar disables out-of-scope tools
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-pure-mermaid-checkbox']")?.click()`);
  await sleep(250);
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-pure-mermaid-confirm']")?.click()`);
  await sleep(350);
  const afterConfirm = await readDiagram(pageSend, diagId);
  assert(
    afterConfirm.pureMermaidMode === true &&
      !afterConfirm.nodes.some((n) => n.type === 'image' || n.type === 'freehand') &&
      afterConfirm.nodes.some((n) => n.label === 'Imported One'),
    'Expected Confirm to remove only out-of-scope objects and enable Pure Mermaid Mode',
    afterConfirm.nodes.map((n) => `${n.type}:${n.label}`)
  );
  const toolState = await evalExpr(
    pageSend,
    `
    (() => {
      const dis = (id) => {
        const b = document.querySelector("[data-testid='tool-btn-" + id + "']");
        return b ? b.disabled || b.getAttribute('aria-disabled') === 'true' || b.getAttribute('data-pure-mermaid-disabled') === 'true' : null;
      };
      return { image: dis('image'), draw: dis('draw'), shape: dis('shape'), connect: dis('connect') };
    })()
  `
  );
  assert(
    toolState.image === true && toolState.shape === false,
    'Expected Pure Mermaid Mode to disable unsupported tools (Image) while keeping Shape available',
    toolState
  );

  // Turning it back off re-enables the tools without any confirmation
  await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-pure-mermaid-checkbox']")?.click()`);
  await sleep(250);
  const pureOff = await readDiagram(pageSend, diagId);
  assert(pureOff.pureMermaidMode === false, 'Expected Pure Mermaid Mode to switch off directly', pureOff.pureMermaidMode);
  console.log('  ✓ #86 Mermaid Pop-out Menu type list + Pure Mermaid Mode warning / highlight / cancel / confirm verified');

  // ---------------------------------------------------------------------------
  // #84/#85: Focus Mode — full left Toolbar + right-side Mermaid panel + Auto Layout controls
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `${STORE}.getState().setFocusedDiagramId(${JSON.stringify(diagId)})`);
  await sleep(500);
  const focusInfo = await evalExpr(
    pageSend,
    `
    (() => {
      const modal = document.querySelector("[data-testid='focus-diagram-modal']");
      if (!modal) return { open: false };
      const toolbar = modal.querySelector("[data-testid='workspace-toolbar']");
      const toggle = modal.querySelector("[data-testid='diagram-focus-mermaid-toggle']");
      return {
        open: true,
        hasToolbar: Boolean(toolbar),
        toolButtons: toolbar ? toolbar.querySelectorAll("[data-testid^='tool-btn-']").length : 0,
        toolbarTarget: toolbar?.getAttribute('data-active-diagram-target'),
        hasAuto: Boolean(modal.querySelector("[data-testid='focus-diagram-auto-layout']")),
        hasAutoMenu: Boolean(modal.querySelector("[data-testid='focus-diagram-auto-layout-menu-btn']")),
        hasToggle: Boolean(toggle),
        hasMermaidMenu: Boolean(modal.querySelector("[data-testid='focus-diagram-mermaid-menu-btn']")),
        panelOpen: Boolean(modal.querySelector("[data-side='right']")),
      };
    })()
  `
  );
  assert(
    focusInfo.open &&
      focusInfo.hasToolbar &&
      focusInfo.toolButtons >= 8 &&
      focusInfo.toolbarTarget === diagId &&
      focusInfo.hasAuto &&
      focusInfo.hasAutoMenu &&
      focusInfo.hasToggle &&
      focusInfo.hasMermaidMenu,
    'Expected Focus Mode with left Page Toolbar, Auto Layout + menu, and Mermaid toggle + menu',
    focusInfo
  );
  // Focus Mode opens with the Mermaid panel already visible; only click the toggle when it is closed.
  await evalExpr(
    pageSend,
    `(() => {
      const t = document.querySelector("[data-testid='diagram-focus-mermaid-toggle']");
      const modal = document.querySelector("[data-testid='focus-diagram-modal']");
      if (t && !modal?.querySelector("[data-side='right']")) t.click();
    })()`
  );
  await sleep(300);
  const focusPanel = await evalExpr(
    pageSend,
    `
    (() => {
      const modal = document.querySelector("[data-testid='focus-diagram-modal']");
      const panel = modal?.querySelector("[data-side='right']");
      const vp = modal?.querySelector("[data-diagram-viewport='true']");
      if (!panel || !vp) return { found: false };
      return {
        found: true,
        right: panel.getBoundingClientRect().left >= (vp.parentElement || vp).getBoundingClientRect().right - 2,
        open: Boolean(panel.querySelector("[data-testid='diagram-mermaid-open']")),
        sync: Boolean(panel.querySelector("[data-testid='diagram-mermaid-sync-toggle']")),
      };
    })()
  `
  );
  assert(
    focusPanel.found && focusPanel.right && focusPanel.open && focusPanel.sync,
    'Expected Focus Mode Mermaid panel to open on the right of the canvas',
    focusPanel
  );
  await screenshot(pageSend, screenshotsDir, appRoot, '14_diagram_redesign_focus_mode.png');
  await evalExpr(pageSend, `${STORE}.getState().setFocusedDiagramId(null)`);
  await sleep(300);
  console.log('  ✓ #84/#85 Focus Mode left Toolbar, Auto Layout controls & right-side Mermaid panel verified');

  // Restore pre-suite state so later suites start clean
  await evalExpr(
    pageSend,
    `(() => { const s = ${STORE}.getState(); s.setToolMode?.('select'); s.setThemeMode(window.__E2E_PRIOR_THEME__ || 'dark'); })()`
  );
  // Release the shared wheel-gesture owner lock (stationary-pointer lock) by wheeling far away from prior spots
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 560, deltaX: 0, deltaY: 0 });
  await sleep(300);
  console.log('  ✓ Spec #81 redesigned Diagram real-browser suite verified (console errors asserted at suite end)');
}
