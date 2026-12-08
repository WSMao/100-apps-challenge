/**
 * Creative-Neuro Real-Browser Chrome CDP E2E Verification Suite for Spec #61 (#62-#67)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

async function cdpMoveDrag(pageSend, startX, startY, endX, endY, steps = 5) {
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: Math.round(startX),
    y: Math.round(startY),
    button: 'none',
    buttons: 0,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: Math.round(startX),
    y: Math.round(startY),
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 30));
  for (let i = 1; i <= steps; i++) {
    const mx = Math.round(startX + ((endX - startX) * i) / steps);
    const my = Math.round(startY + ((endY - startY) * i) / steps);
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: mx,
      y: my,
      button: 'left',
      buttons: 1,
    });
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function cdpClick(pageSend, x, y) {
  const px = Math.round(x);
  const py = Math.round(y);
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: px,
    y: py,
    button: 'none',
    buttons: 0,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: px,
    y: py,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: px,
    y: py,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
}

async function cdpRightClick(pageSend, x, y) {
  const px = Math.round(x);
  const py = Math.round(y);
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: px,
    y: py,
    button: 'none',
    buttons: 0,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: px,
    y: py,
    button: 'right',
    buttons: 2,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 30));
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: px,
    y: py,
    button: 'right',
    buttons: 0,
    clickCount: 1,
  });
}

async function cdpRightDrag(pageSend, startX, startY, endX, endY, steps = 6) {
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: Math.round(startX),
    y: Math.round(startY),
    button: 'none',
    buttons: 0,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: Math.round(startX),
    y: Math.round(startY),
    button: 'right',
    buttons: 2,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 30));
  for (let i = 1; i <= steps; i++) {
    const mx = Math.round(startX + ((endX - startX) * i) / steps);
    const my = Math.round(startY + ((endY - startY) * i) / steps);
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: mx,
      y: my,
      button: 'right',
      buttons: 2,
    });
    await new Promise((r) => setTimeout(r, 20));
  }
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: Math.round(endX),
    y: Math.round(endY),
    button: 'right',
    buttons: 0,
    clickCount: 1,
  });
}

export async function runStep28Spec61MindMapSuite(pageSend, screenshotsDir, appRoot) {
  console.log('\n[E2E Step 28] Testing Spec #61 Independent MindMap Suite (#62-#67)...');

  // 1. Setup clean page & insert standalone MindMap via Toolbar + verify transparent default surface
  const setupRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.resetToSeed();
        const pid = s.addPage('Spec61 MindMap E2E');
        s.setActivePage(pid);
        return { pid };
      })()
    `,
    returnByValue: true,
  });
  if (!setupRes.result?.result?.value?.pid) {
    throw new Error('Failed to create Spec61 E2E Page');
  }
  await new Promise((r) => setTimeout(r, 150));

  // Single-click MindMap tool button, then click Page canvas
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setToolMode('mindmap');
      })()
    `,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: 260,
    y: 140,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: 260,
    y: 140,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 250));

  // Verify standalone MindMap created with transparent default & outer frame resize decoupling (#62)
  const mmInfoRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const activeIds = s.pages[s.activePageId]?.nodeIds || [];
        const mm = activeIds.map((id) => s.nodes[id]).find((n) => n?.type === 'mindmap');
        if (!mm) return { found: false };
        const el = document.querySelector("[data-testid='mindmap-node-" + mm.id + "']");
        const cs = el ? getComputedStyle(el) : null;
        const se = el ? el.querySelector("[data-testid='mindmap-resize-se']") : null;
        const seRect = se ? se.getBoundingClientRect() : null;
        const hdr = el ? el.querySelector("[data-testid='mindmap-header-" + mm.id + "']") : null;
        const hdrRect = hdr ? hdr.getBoundingClientRect() : null;
        return {
          found: true,
          id: mm.id,
          mainRootId: mm.data.mindmap?.mainRootId,
          width: mm.width,
          height: mm.height,
          zoom: mm.data.mindmap?.viewport?.zoom,
          bg: cs?.backgroundColor,
          transparentAttr: el?.getAttribute('data-transparent'),
          seX: seRect ? Math.round(seRect.left + seRect.width / 2) : null,
          seY: seRect ? Math.round(seRect.top + seRect.height / 2) : null,
          hdrX: hdrRect ? Math.round(hdrRect.left + 40) : null,
          hdrY: hdrRect ? Math.round(hdrRect.top + hdrRect.height / 2) : null,
        };
      })()
    `,
    returnByValue: true,
  });
  const mmInfo = mmInfoRes.result?.result?.value;
  if (
    !mmInfo?.found ||
    mmInfo.transparentAttr !== 'true' ||
    mmInfo.bg !== 'rgba(0, 0, 0, 0)' ||
    !mmInfo.seX
  ) {
    throw new Error(`Spec61 #62 creation/transparency check failed: ${JSON.stringify(mmInfo)}`);
  }

  // Drag SE resize handle by +140x+80 -> outer frame grows, internal viewport.zoom stays 1
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: mmInfo.seX,
    y: mmInfo.seY,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: mmInfo.seX + 140,
    y: mmInfo.seY + 80,
    button: 'left',
    buttons: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: mmInfo.seX + 140,
    y: mmInfo.seY + 80,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 150));

  const afterResizeRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'];
        return {
          width: mm.width,
          height: mm.height,
          zoom: mm.data.mindmap.viewport.zoom,
        };
      })()
    `,
    returnByValue: true,
  });
  const afterResize = afterResizeRes.result?.result?.value;
  if (!(afterResize?.width > mmInfo.width + 80) || afterResize?.zoom !== 1) {
    throw new Error(`Spec61 #62 decoupled resize failed: ${JSON.stringify(afterResize)}`);
  }

  // Click outer MindMap header -> double-Enter enters Focus Mode, double-Esc exits Focus Mode (#62)
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: mmInfo.hdrX,
    y: mmInfo.hdrY,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: mmInfo.hdrX,
    y: mmInfo.hdrY,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 100));

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
  await new Promise((r) => setTimeout(r, 60));
  const afterFirstEnter = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid='mindmap-focus-modal']"))`,
    returnByValue: true,
  });
  if (afterFirstEnter.result?.result?.value !== false) {
    throw new Error('Single Enter on outer MindMap frame must NOT open Focus Modal');
  }

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
  await new Promise((r) => setTimeout(r, 200));

  const focusOpenRes = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid='mindmap-focus-modal']"))`,
    returnByValue: true,
  });
  if (focusOpenRes.result?.result?.value !== true) {
    throw new Error('Double Enter on selected outer MindMap frame must open Focus Modal');
  }

  // Double-Esc closes Focus Modal
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 80));
  const escHintVisible = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid='mindmap-focus-esc-hint']"))`,
    returnByValue: true,
  });
  if (!escHintVisible.result?.result?.value) {
    throw new Error('First Esc inside MindMapFocusModal must arm exit hint without closing');
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 180));

  const focusClosedRes = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid='mindmap-focus-modal']"))`,
    returnByValue: true,
  });
  if (focusClosedRes.result?.result?.value !== false) {
    throw new Error('Double Esc inside MindMapFocusModal must close Focus Modal');
  }

  // 2. #63 & #64 & #65 & #66: Inner nodes, Tab/Enter/Space/Esc, Double-Click Floating Node,
  // Nested MindMap mouse-target wheel priority, Multi-level Theme + Style override, Summary & Boundary + Connector
  const populateRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mmId = '${mmInfo.id}';
        const rootId = '${mmInfo.mainRootId}';
        const c1 = s.addMindMapChild([mmId], rootId, 'Research');
        const c2 = s.addMindMapChild([mmId], rootId, 'Design');
        const c1a = s.addMindMapChild([mmId], c1, 'User Interviews');

        const nestedId = s.addMindMapInnerNode([mmId], {
          type: 'mindmap',
          position: { x: 460, y: 275 },
          width: 280,
          height: 165,
          label: 'Nested Map',
        });
        const freshStore = window.__CREATIVE_NEURO_STORE__.getState();
        const nestedRoot = freshStore.nodes[mmId].data.mindmap.nodes.find((n) => n.id === nestedId).data.mindmap.mainRootId;
        freshStore.addMindMapChild([mmId, nestedId], nestedRoot, 'Overflowing Leaf Beyond 240px');
        freshStore.addMindMapChild([mmId, nestedId], nestedRoot, 'Second Overflowing Leaf');

        // Summary + Boundary + Connector to Image (positioned clear of tree, nested map, and summary)
        const imgId = s.addMindMapInnerNode([mmId], {
          type: 'image',
          position: { x: 765, y: 275 },
          width: 120,
          height: 80,
          label: 'Ref Img',
          data: {
            src: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"><rect width="80" height="50" fill="%234f46e5"/></svg>',
          },
        });
        const sumId = s.addMindMapSummary([mmId], [c1, c2], 'Phase 1 Summary');
        const bndId = s.addMindMapBoundary([mmId], [c1, c2], 'Core Scope');
        s.addMindMapConnector([mmId], { source: bndId, target: imgId, label: 'ref' });

        // Style override + Ocean Teal Theme
        s.updateMindMapInnerNode([mmId], c2, {
          data: {
            backgroundColor: '#fef08a',
            borderColor: '#ca8a04',
            color: '#713f12',
            mindMapStyleOverrides: ['backgroundColor', 'borderColor', 'color'],
          },
        });
        s.setMindMapTheme([mmId], {
          level1: { backgroundColor: '#0f766e', borderColor: '#115e59', color: '#ffffff', borderWidth: 2 },
          level2: { backgroundColor: '#ccfbf1', borderColor: '#0d9488', color: '#134e4a', borderWidth: 1.5 },
          level3Plus: { backgroundColor: '#f0fdfa', borderColor: '#5eead4', color: '#115e59', borderWidth: 1.5 },
        });
        return { c1, c2, c1a, nestedId, imgId, sumId, bndId };
      })()
    `,
    returnByValue: true,
  });
  const pop = populateRes.result?.result?.value;
  if (!pop) {
    throw new Error(`populateRes failed: ${JSON.stringify(populateRes)}`);
  }
  await new Promise((r) => setTimeout(r, 250));

  // Verify nested MindMap wheel isolation: side-wheel over nested MindMap zooms ONLY nestedId!
  const nestedRectRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const vp = document.querySelector("[data-testid='mindmap-viewport-${pop.nestedId}']");
        const r = vp?.getBoundingClientRect();
        const outerEl = document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const or = outerEl?.getBoundingClientRect();
        let emptyX = null;
        let emptyY = null;
        if (outerEl && or) {
          for (const [px, py] of [
            [155, 255],
            [155, 290],
            [155, 55],
            [250, 275],
            [or.width - 40, or.height - 80],
          ]) {
            const cx = Math.round(or.left + px);
            const cy = Math.round(or.top + py);
            const hit = document.elementFromPoint(cx, cy);
            if (hit === outerEl || hit?.dataset?.mindmapWorld === 'true') {
              emptyX = cx;
              emptyY = cy;
              break;
            }
          }
        }
        return {
          nx: r ? Math.round(r.left + r.width / 2) : null,
          ny: r ? Math.round(r.top + r.height / 2) : null,
          emptyX,
          emptyY,
        };
      })()
    `,
    returnByValue: true,
  });
  const nr = nestedRectRes.result?.result?.value;
  if (!nr?.nx || !nr?.emptyX) {
    throw new Error(`Nested MindMap DOM viewport not found: ${JSON.stringify(nr)}`);
  }

  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: nr.nx,
    y: nr.ny,
    deltaX: -120,
    deltaY: 0,
  });
  await new Promise((r) => setTimeout(r, 120));

  // Double-click empty area inside MindMap -> spawns Floating Node!
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: nr.emptyX,
    y: nr.emptyY,
    button: 'left',
    buttons: 1,
    clickCount: 2,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: nr.emptyX,
    y: nr.emptyY,
    button: 'left',
    buttons: 0,
    clickCount: 2,
  });
  await new Promise((r) => setTimeout(r, 200));

  const domVerifyRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const nestedNode = mm.nodes.find((n) => n.id === '${pop.nestedId}');
        const floatingNodes = mm.nodes.filter((n) => n.data.isFloating);
        const c2 = mm.nodes.find((n) => n.id === '${pop.c2}');
        const c1 = mm.nodes.find((n) => n.id === '${pop.c1}');
        return {
          outerZoom: mm.viewport.zoom,
          nestedZoom: nestedNode?.data?.mindmap?.viewport?.zoom,
          floatingCount: floatingNodes.length,
          c2Bg: c2?.data?.backgroundColor,
          c1Bg: c1?.data?.backgroundColor,
          hasSummaryDom: Boolean(document.querySelector("[data-testid='mindmap-summary-${pop.sumId}']")),
          hasBoundaryDom: Boolean(document.querySelector("[data-testid='mindmap-boundary-${pop.bndId}']")),
          hasBoundaryTitle: document.querySelector("[data-testid='mindmap-boundary-title-${pop.bndId}']")?.textContent,
        };
      })()
    `,
    returnByValue: true,
  });
  const dv = domVerifyRes.result?.result?.value;
  if (
    dv?.outerZoom !== 1 ||
    !(dv?.nestedZoom > 1) ||
    dv?.floatingCount < 1 ||
    dv?.c2Bg !== '#fef08a' ||
    dv?.c1Bg !== '#ccfbf1' ||
    !dv?.hasSummaryDom ||
    !dv?.hasBoundaryDom ||
    dv?.hasBoundaryTitle !== 'Core Scope'
  ) {
    throw new Error(`Spec61 DOM/Isolation/Theme/Summary/Boundary verification failed: ${JSON.stringify(dv)}`);
  }

  // Fit Nested Map & Direct Editing MindMap viewports and deselect inner floating action bar so screenshots are unobstructed
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        document.querySelector("[data-testid='mindmap-fit-${pop.nestedId}']")?.click();
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 80));
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        window.__CREATIVE_NEURO_STORE__.getState().setActiveMindMapSelection(null);
        document.querySelector("[data-testid='mindmap-fit-${mmInfo.id}']")?.click();
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 150));

  const directBoundsRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const vp = document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const vpRect = vp?.getBoundingClientRect();
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const fl = mm.nodes.find((n) => n.data.isFloating);
        const ui = mm.nodes.find((n) => n.data.label === 'User Interviews');
        const flRect = fl && vp?.querySelector("[data-testid='mindmap-inner-node-" + fl.id + "']")?.getBoundingClientRect();
        const uiRect = ui && vp?.querySelector("[data-testid='mindmap-inner-node-" + ui.id + "']")?.getBoundingClientRect();
        const imgRect = vp?.querySelector("[data-testid='mindmap-inner-node-${pop.imgId}']")?.getBoundingClientRect();
        const imgOverlapsUi = Boolean(
          imgRect && uiRect &&
          imgRect.left < uiRect.right && imgRect.right > uiRect.left &&
          imgRect.top < uiRect.bottom && imgRect.bottom > uiRect.top
        );
        return {
          floatingUnclipped: Boolean(vpRect && flRect && flRect.left >= vpRect.left - 1 && flRect.right <= vpRect.right + 1),
          imgOverlapsUi,
        };
      })()
    `,
    returnByValue: true,
  });
  const db = directBoundsRes.result?.result?.value;
  if (!db?.floatingUnclipped || db?.imgOverlapsUi) {
    throw new Error(`Direct Editing screenshot framing check failed: ${JSON.stringify(db)}`);
  }

  // Capture Direct Editing MindMap screenshot
  const ss1 = await pageSend('Page.captureScreenshot', { format: 'png' });
  const ss1Path = path.join(screenshotsDir, '09_mindmap_spec61_direct_editing.png');
  fs.writeFileSync(ss1Path, Buffer.from(ss1.result.data, 'base64'));
  console.log(`  ✓ Captured Spec61 Direct Editing screenshot: ${path.relative(appRoot, ss1Path)}`);

  // 3. #67 Focus Mode Mermaid Panel + Invalid Syntax Error Dialog (Cancel & Raw Text) + Non-Destructive Sync
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setFocusedMindMapId('${mmInfo.id}', ['${mmInfo.id}']);`,
  });
  await new Promise((r) => setTimeout(r, 200));

  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-focus-mermaid-toggle']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 200));

  const beforeCancelSnap = (
    await pageSend('Runtime.evaluate', {
      expression: `JSON.stringify(window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap.nodes.map((n) => n.id + ':' + n.data.label))`,
      returnByValue: true,
    })
  ).result?.result?.value;

  // Type invalid Mermaid & click Import -> verify Error Dialog -> Cancel keeps visual MindMap intact!
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const cmHost = Array.from(document.querySelectorAll("[data-testid='mindmap-mermaid-panel'] *")).find((el) => el.__cmView);
        const cmView = cmHost?.__cmView;
        if (!cmView) throw new Error('CodeMirror view (__cmView) not found inside mindmap-mermaid-panel');
        cmView.dispatch({
          changes: { from: 0, to: cmView.state.doc.length, insert: 'flowchart TD\\n  A --> B' },
        });
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 350));

  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-mermaid-apply-btn']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));

  const errDialogVisible = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid='mindmap-mermaid-error-dialog']"))`,
    returnByValue: true,
  });
  if (!errDialogVisible.result?.result?.value) {
    throw new Error('Expected mindmap-mermaid-error-dialog to open on invalid Mermaid import');
  }

  // Click Cancel first and confirm MindMap remains untouched and rawMode remains false
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-mermaid-error-cancel']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));

  const afterCancelCheck = (
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
          return {
            dialogClosed: !document.querySelector("[data-testid='mindmap-mermaid-error-dialog']"),
            rawMode: Boolean(mm.mermaidRawMode),
            snap: JSON.stringify(mm.nodes.map((n) => n.id + ':' + n.data.label)),
          };
        })()
      `,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!afterCancelCheck?.dialogClosed || afterCancelCheck?.rawMode || afterCancelCheck?.snap !== beforeCancelSnap) {
    throw new Error(`Mermaid Error Dialog Cancel must keep visual MindMap intact: ${JSON.stringify(afterCancelCheck)}`);
  }

  // Click Import again -> choose Display Raw Text
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-mermaid-apply-btn']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));

  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-mermaid-error-raw']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));

  const rawModeRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        return {
          rawBadge: Boolean(document.querySelector("[data-testid='mindmap-mermaid-raw-badge']")),
          rawMode: mm.mermaidRawMode,
          imgStillThere: mm.nodes.some((n) => n.id === '${pop.imgId}'),
        };
      })()
    `,
    returnByValue: true,
  });
  const rm = rawModeRes.result?.result?.value;
  if (!rm?.rawBadge || !rm?.rawMode || !rm?.imgStillThere) {
    throw new Error(`Expected Raw Text Mode preserving visual objects: ${JSON.stringify(rm)}`);
  }

  // Enable Sync checkbox & edit Mermaid cleanly -> verify Sync + non-destructive preservation
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const cb = document.querySelector("[data-testid='mindmap-mermaid-sync-checkbox']");
        if (cb && !cb.checked) cb.click();
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 150));

  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const cmHost = Array.from(document.querySelectorAll("[data-testid='mindmap-mermaid-panel'] *")).find((el) => el.__cmView);
        const cmView = cmHost?.__cmView;
        if (!cmView) throw new Error('CodeMirror view (__cmView) not found inside mindmap-mermaid-panel');
        cmView.dispatch({
          changes: {
            from: 0,
            to: cmView.state.doc.length,
            insert: 'mindmap\\n  root((Main Synced))\\n    Research\\n      User Interviews\\n    Design\\n    Launch',
          },
        });
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 400));

  const syncFinalRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        return {
          syncEnabled: mm.mermaidSyncEnabled,
          hasLaunch: mm.nodes.some((n) => n.data.label === 'Launch'),
          hasImg: mm.nodes.some((n) => n.id === '${pop.imgId}'),
          hasNestedMm: mm.nodes.some((n) => n.id === '${pop.nestedId}'),
          summaryCount: mm.summaries.length,
          boundaryCount: mm.boundaries.length,
          connectorCount: mm.edges.filter((e) => e.data?.edgeKind === 'connector').length,
        };
      })()
    `,
    returnByValue: true,
  });
  const sf = syncFinalRes.result?.result?.value;
  if (
    !sf?.syncEnabled ||
    !sf?.hasLaunch ||
    !sf?.hasImg ||
    !sf?.hasNestedMm ||
    sf?.summaryCount !== 1 ||
    sf?.boundaryCount !== 1 ||
    sf?.connectorCount !== 1
  ) {
    throw new Error(`Spec61 #67 non-destructive Mermaid sync failed: ${JSON.stringify(sf)}`);
  }

  // Fit Focus Mode canvas and clear inner floating action bar before capturing Focus Mermaid Sync screenshot
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        window.__CREATIVE_NEURO_STORE__.getState().setActiveMindMapSelection(null);
        document.querySelector("[data-testid='mindmap-focus-fit']")?.click();
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 150));

  const focusBoundsRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const vp = modal?.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const vpRect = vp?.getBoundingClientRect();
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const fl = mm.nodes.find((n) => n.data.isFloating);
        const ui = mm.nodes.find((n) => n.data.label === 'User Interviews');
        const flRect = fl && vp?.querySelector("[data-testid='mindmap-inner-node-" + fl.id + "']")?.getBoundingClientRect();
        const uiRect = ui && vp?.querySelector("[data-testid='mindmap-inner-node-" + ui.id + "']")?.getBoundingClientRect();
        const imgRect = vp?.querySelector("[data-testid='mindmap-inner-node-${pop.imgId}']")?.getBoundingClientRect();
        const imgOverlapsUi = Boolean(
          imgRect && uiRect &&
          imgRect.left < uiRect.right && imgRect.right > uiRect.left &&
          imgRect.top < uiRect.bottom && imgRect.bottom > uiRect.top
        );
        return {
          floatingUnclipped: Boolean(vpRect && flRect && flRect.left >= vpRect.left - 1 && flRect.right <= vpRect.right + 1),
          imgOverlapsUi,
        };
      })()
    `,
    returnByValue: true,
  });
  const fb = focusBoundsRes.result?.result?.value;
  if (!fb?.floatingUnclipped || fb?.imgOverlapsUi) {
    throw new Error(`Focus Mermaid Sync screenshot framing check failed: ${JSON.stringify(fb)}`);
  }

  // Capture Focus Mode + Mermaid Split Sync screenshot
  const ss2 = await pageSend('Page.captureScreenshot', { format: 'png' });
  const ss2Path = path.join(screenshotsDir, '10_mindmap_spec61_focus_mermaid_sync.png');
  fs.writeFileSync(ss2Path, Buffer.from(ss2.result.data, 'base64'));
  console.log(`  ✓ Captured Spec61 Focus Mermaid Sync screenshot: ${path.relative(appRoot, ss2Path)}`);

  // Close Focus Modal cleanly (and collapse Mermaid panel so Focus Mode drag tests have full screen)
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        document.querySelector("[data-testid='mindmap-focus-mermaid-toggle']")?.click();
        window.__CREATIVE_NEURO_STORE__.getState().setFocusedMindMapId(null);
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 150));

  // 4. Regression & Interaction Verification: Hover Collapse Pill, Inline Click-to-Caret,
  // Real Pointer Drag Preview/Detach/Cancel, Right-Click Radial Layout, Inner Resize Undo
  // Fit outer MindMap viewport first so all inner nodes sit cleanly visible inside the frame
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        document.querySelector("[data-testid='mindmap-fit-${mmInfo.id}']")?.click();
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 150));

  // 4a. Hover Collapse toggle button on parent 'Research' (must reveal opacity: 1 on hover & toggle collapse)
  const researchNodeName = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const r = mm.nodes.find((n) => n.data.label === 'Research');
        if (!r) return { found: false };
        const el = document.querySelector("[data-testid='mindmap-inner-node-" + r.id + "']");
        const btn = document.querySelector("[data-testid='mindmap-collapse-toggle-" + r.id + "']");
        const rect = el?.getBoundingClientRect();
        return {
          found: Boolean(el && btn && rect),
          id: r.id,
          cx: rect ? rect.left + rect.width / 2 : 0,
          cy: rect ? rect.top + rect.height / 2 : 0,
          beforeOpacity: btn ? getComputedStyle(btn).opacity : null,
        };
      })()
    `,
    returnByValue: true,
  });
  const rInfo = researchNodeName.result?.result?.value;
  if (!rInfo?.found) {
    throw new Error(`Research node DOM/collapse button not found: ${JSON.stringify(rInfo)}`);
  }
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: rInfo.cx,
    y: rInfo.cy,
  });
  await new Promise((r) => setTimeout(r, 120));
  const hoverCollapseOp = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const btn = document.querySelector("[data-testid='mindmap-collapse-toggle-${rInfo.id}']");
        return btn ? getComputedStyle(btn).opacity : null;
      })()
    `,
    returnByValue: true,
  });
  if (Number(hoverCollapseOp.result?.result?.value) < 0.9) {
    throw new Error(`Expected collapse toggle opacity ~1 on hover, got ${hoverCollapseOp.result?.result?.value}`);
  }
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-collapse-toggle-${rInfo.id}']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 120));
  const afterCollapseCount = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        return mm.nodes.filter((n) => n.hidden).length;
      })()
    `,
    returnByValue: true,
  });
  if (!(afterCollapseCount.result?.result?.value >= 1)) {
    throw new Error('Clicking collapse toggle must hide child subtree');
  }
  // Re-expand so nodes stay visible
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-collapse-toggle-${rInfo.id}']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 120));

  // 4b. Inline Edit Input: Double-click 'Design' -> click inside <input> must NOT unmount/blur it!
  const designTarget = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const d = mm.nodes.find((n) => n.data.label === 'Design');
        const el = d && document.querySelector("[data-testid='mindmap-inner-node-" + d.id + "']");
        const r = el?.getBoundingClientRect();
        return d && r ? { id: d.id, cx: r.left + r.width / 2, cy: r.top + r.height / 2 } : null;
      })()
    `,
    returnByValue: true,
  });
  const dt = designTarget.result?.result?.value;
  if (!dt) throw new Error('Design inner node not found for inline edit E2E test');

  for (const clickCount of [1, 2]) {
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: dt.cx,
      y: dt.cy,
      button: 'left',
      buttons: 1,
      clickCount,
    });
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: dt.cx,
      y: dt.cy,
      button: 'left',
      buttons: 0,
      clickCount,
    });
  }
  await new Promise((r) => setTimeout(r, 100));
  // Click inside the opened <input> to verify mousedown stopPropagation keeps editing alive
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: dt.cx + 5,
    y: dt.cy,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: dt.cx + 5,
    y: dt.cy,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 80));
  const inputAlive = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid='mindmap-inner-edit-input-${dt.id}']"))`,
    returnByValue: true,
  });
  if (!inputAlive.result?.result?.value) {
    throw new Error('Clicking inside inner MindMap edit <input> unexpectedly closed inline edit mode');
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 80));

  // 4c. Real Chrome Pointer Drag (in Focus Mode for unobstructed space): Esc-cancel, Detach -> Floating, Attach!
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setActiveMindMapSelection(null);
        s.setFocusedMindMapId('${mmInfo.id}', ['${mmInfo.id}']);
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 150));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-focus-fit']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));

  // 4c.0 Focus Mode Esc while editing Boundary title & Edge label must dismiss inline input WITHOUT arming Focus exit!
  const bndHitPtRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const bnd = modal?.querySelector("[data-testid='mindmap-boundary-${pop.bndId}']");
        if (!bnd) return null;
        const r = bnd.getBoundingClientRect();
        const candidates = [
          [r.left + 16, r.bottom - 6],
          [r.left + r.width / 2, r.bottom - 6],
          [r.left + 16, r.top + 8],
          [r.right - 12, r.top + 10],
          [r.right - 12, r.bottom - 8],
        ];
        for (const [cx, cy] of candidates) {
          const hit = document.elementFromPoint(cx, cy);
          if (hit === bnd || bnd.contains(hit)) {
            return { x: Math.round(cx), y: Math.round(cy) };
          }
        }
        return null;
      })()
    `,
    returnByValue: true,
  });
  const bndPt = bndHitPtRes.result?.result?.value;
  if (!bndPt) throw new Error('Boundary double-click target not found in Focus Mode');
  for (const clickCount of [1, 2]) {
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: bndPt.x,
      y: bndPt.y,
      button: 'left',
      buttons: 1,
      clickCount,
    });
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: bndPt.x,
      y: bndPt.y,
      button: 'left',
      buttons: 0,
      clickCount,
    });
  }
  await new Promise((r) => setTimeout(r, 120));
  const bndInputOpen = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid='mindmap-boundary-title-input-${pop.bndId}']"))`,
    returnByValue: true,
  });
  if (!bndInputOpen.result?.result?.value) {
    throw new Error('Double-clicking Boundary in Focus Mode did not open title input');
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 100));
  const afterBndEsc = await pageSend('Runtime.evaluate', {
    expression: `
      (() => ({
        inputGone: !document.querySelector("[data-testid='mindmap-boundary-title-input-${pop.bndId}']"),
        escHintVisible: Boolean(document.querySelector("[data-testid='mindmap-focus-esc-hint']")),
        modalOpen: Boolean(document.querySelector("[data-testid='mindmap-focus-modal']")),
      }))()
    `,
    returnByValue: true,
  });
  const abe = afterBndEsc.result?.result?.value;
  if (!abe?.inputGone || abe?.escHintVisible || !abe?.modalOpen) {
    throw new Error(`Focus Mode Esc on Boundary title input failed: ${JSON.stringify(abe)}`);
  }
  // Verify next single Esc arms Focus exit (proving Boundary Esc did NOT arm Focus exit)
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 80));
  const armedAfterBndEsc = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid='mindmap-focus-esc-hint']"))`,
    returnByValue: true,
  });
  if (!armedAfterBndEsc.result?.result?.value) {
    throw new Error('Expected subsequent single Esc after Boundary edit cancel to arm Focus exit hint');
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' });
  await new Promise((r) => setTimeout(r, 80));

  // Focus Mode Esc while editing Edge label (editingEdgeId)
  const edgeHitPtRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const hitPath = modal?.querySelector("[data-edge-kind='connector'] path[stroke='transparent']");
        if (!hitPath || typeof hitPath.getTotalLength !== 'function') return null;
        const len = hitPath.getTotalLength();
        const ctm = hitPath.getScreenCTM();
        if (!ctm) return null;
        for (const frac of [0.5, 0.35, 0.65, 0.25, 0.75]) {
          const pt = hitPath.getPointAtLength(len * frac);
          const cx = Math.round(pt.x * ctm.a + pt.y * ctm.c + ctm.e);
          const cy = Math.round(pt.x * ctm.b + pt.y * ctm.d + ctm.f);
          const hit = document.elementFromPoint(cx, cy);
          if (hit === hitPath) {
            return { x: cx, y: cy };
          }
        }
        return null;
      })()
    `,
    returnByValue: true,
  });
  const edgePt = edgeHitPtRes.result?.result?.value;
  if (!edgePt) throw new Error('Connector edge hit-path point not found in Focus Mode');
  for (const clickCount of [1, 2]) {
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: edgePt.x,
      y: edgePt.y,
      button: 'left',
      buttons: 1,
      clickCount,
    });
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: edgePt.x,
      y: edgePt.y,
      button: 'left',
      buttons: 0,
      clickCount,
    });
  }
  await new Promise((r) => setTimeout(r, 120));
  const edgeInputOpen = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid^='mindmap-edge-label-input-']"))`,
    returnByValue: true,
  });
  if (!edgeInputOpen.result?.result?.value) {
    throw new Error('Double-clicking Connector edge in Focus Mode did not open edge label input');
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 100));
  const afterEdgeEsc = await pageSend('Runtime.evaluate', {
    expression: `
      (() => ({
        inputGone: !document.querySelector("[data-testid^='mindmap-edge-label-input-']"),
        escHintVisible: Boolean(document.querySelector("[data-testid='mindmap-focus-esc-hint']")),
        modalOpen: Boolean(document.querySelector("[data-testid='mindmap-focus-modal']")),
      }))()
    `,
    returnByValue: true,
  });
  const aee = afterEdgeEsc.result?.result?.value;
  if (!aee?.inputGone || aee?.escHintVisible || !aee?.modalOpen) {
    throw new Error(`Focus Mode Esc on Edge label input failed: ${JSON.stringify(aee)}`);
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 80));
  const armedAfterEdgeEsc = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector("[data-testid='mindmap-focus-esc-hint']"))`,
    returnByValue: true,
  });
  if (!armedAfterEdgeEsc.result?.result?.value) {
    throw new Error('Expected subsequent single Esc after Edge edit cancel to arm Focus exit hint');
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' });
  await new Promise((r) => setTimeout(r, 80));

  const dragTargetRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const n = mm.nodes.find((it) => it.data.label === 'Launch');
        const el = n && modal?.querySelector("[data-testid='mindmap-inner-node-" + n.id + "']");
        const r = el?.getBoundingClientRect();
        const design = mm.nodes.find((it) => it.data.label === 'Design');
        const designEl = design && modal?.querySelector("[data-testid='mindmap-inner-node-" + design.id + "']");
        const dr = designEl?.getBoundingClientRect();
        const zoom = mm.viewport?.zoom || 1;
        const px = r ? Math.round(r.left + Math.min(24, r.width * 0.2)) : 0;
        const py = r ? Math.round(r.top + r.height / 2) : 0;
        const hitEl = r ? document.elementFromPoint(px, py) : null;
        return n && r && dr
          ? {
              id: n.id,
              designId: design.id,
              x: px,
              y: py,
              designX: Math.round(dr.left + dr.width / 2),
              designY: Math.round(dr.top + dr.height / 2),
              stepY: Math.max(180, Math.round(240 * zoom)),
              stepX: -Math.max(80, Math.round(140 * zoom)),
              hitMatches: Boolean(hitEl && el.contains(hitEl)),
              hitTestId: hitEl?.closest?.('[data-testid]')?.getAttribute('data-testid') || hitEl?.tagName,
            }
          : null;
      })()
    `,
    returnByValue: true,
  });
  const lt = dragTargetRes.result?.result?.value;
  if (!lt || !lt.hitMatches) {
    throw new Error(`Launch node target invalid/obscured for pointer drag: ${JSON.stringify(lt)}`);
  }

  // Verify Esc during pointer drag cancels cleanly without detaching
  await cdpMoveDrag(pageSend, lt.x, lt.y, lt.x + lt.stepX, lt.y + lt.stepY, 5);
  await new Promise((r) => setTimeout(r, 120));
  const detachBeforeEsc = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const el = modal?.querySelector("[data-testid='mindmap-inner-node-${lt.id}']");
        const r = el?.getBoundingClientRect();
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const n = mm.nodes.find((it) => it.id === '${lt.id}');
        return {
          hasDetach: Boolean(document.querySelector("[data-testid='mindmap-drag-preview-detach']")),
          hasAttach: Boolean(document.querySelector("[data-testid='mindmap-drag-preview-attach']")),
          hasSwap: Boolean(document.querySelector("[data-testid='mindmap-drag-preview-swap']")),
          domLeft: r?.left,
          domTop: r?.top,
          zoom: mm.viewport?.zoom,
          vp: mm.viewport,
          nodePos: n?.position,
          lt: ${JSON.stringify(lt)},
        };
      })()
    `,
    returnByValue: true,
  });
  if (!detachBeforeEsc.result?.result?.value?.hasDetach) {
    throw new Error(`Expected detach preview BEFORE Esc cancel, got: ${JSON.stringify(detachBeforeEsc.result?.result?.value)}`);
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: lt.x + lt.stepX,
    y: lt.y + lt.stepY,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 80));
  const escCancelCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const n = mm.nodes.find((it) => it.id === '${lt.id}');
        return {
          previewGone: !document.querySelector("[data-testid='mindmap-drag-preview-detach']"),
          stillAttached: !n?.data?.isFloating,
        };
      })()
    `,
    returnByValue: true,
  });
  if (!escCancelCheck.result?.result?.value?.previewGone || !escCancelCheck.result?.result?.value?.stillAttached) {
    throw new Error(`Expected Esc during drag to cancel without detaching: ${JSON.stringify(escCancelCheck.result?.result?.value)}`);
  }

  // Now perform full detach drag & drop
  await cdpMoveDrag(pageSend, lt.x, lt.y, lt.x + lt.stepX, lt.y + lt.stepY, 5);
  await new Promise((r) => setTimeout(r, 120));
  const detachPreviewShown = await pageSend('Runtime.evaluate', {
    expression: `
      (() => ({
        hasDetach: Boolean(document.querySelector("[data-testid='mindmap-drag-preview-detach']")),
        hasAttach: Boolean(document.querySelector("[data-testid='mindmap-drag-preview-attach']")),
        hasSwap: Boolean(document.querySelector("[data-testid='mindmap-drag-preview-swap']")),
      }))()
    `,
    returnByValue: true,
  });
  if (!detachPreviewShown.result?.result?.value?.hasDetach) {
    throw new Error(`Expected live detach preview pill during pointer drag far outside tree: ${JSON.stringify(detachPreviewShown.result?.result?.value)}`);
  }
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: lt.x + lt.stepX,
    y: lt.y + lt.stepY,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 150));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-focus-fit']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));
  const afterDetachState = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const n = mm.nodes.find((it) => it.id === '${lt.id}');
        const el = modal?.querySelector("[data-testid='mindmap-inner-node-" + n.id + "']");
        const dEl = modal?.querySelector("[data-testid='mindmap-inner-node-${lt.designId}']");
        const r = el?.getBoundingClientRect();
        const dr = dEl?.getBoundingClientRect();
        const cx = r ? Math.round(r.left + r.width / 2) : null;
        const cy = r ? Math.round(r.top + r.height / 2) : null;
        const hitEl = cx != null ? document.elementFromPoint(cx, cy) : null;
        return {
          isFloating: Boolean(n?.data?.isFloating),
          isRoot: Boolean(n?.data?.isMindMapRoot),
          cx,
          cy,
          hitMatches: Boolean(hitEl && el?.contains(hitEl)),
          hitTestId: hitEl?.closest?.('[data-testid]')?.getAttribute('data-testid') || hitEl?.tagName,
          designX: dr ? Math.round(dr.left + dr.width / 2) : null,
          designY: dr ? Math.round(dr.top + dr.height / 2) : null,
        };
      })()
    `,
    returnByValue: true,
  });
  const ads = afterDetachState.result?.result?.value;
  if (!ads?.isFloating || !ads?.isRoot || !ads?.cx || !ads?.designX || !ads?.hitMatches) {
    throw new Error(`Releasing detach drag must promote Launch to Floating root (and keep visible): ${JSON.stringify(ads)}`);
  }

  // Drag detached Floating Launch near Design -> live attach preview -> release attaches Launch as child of Design!
  const attachEndX = ads.designX + 18;
  const attachEndY = ads.designY;
  await cdpMoveDrag(pageSend, ads.cx, ads.cy, attachEndX, attachEndY, 5);
  await new Promise((r) => setTimeout(r, 120));
  const attachPreviewShown = await pageSend('Runtime.evaluate', {
    expression: `
      (() => ({
        hasAttach: Boolean(document.querySelector("[data-testid='mindmap-drag-preview-attach']")),
        hasDetach: Boolean(document.querySelector("[data-testid='mindmap-drag-preview-detach']")),
        hasSwap: Boolean(document.querySelector("[data-testid='mindmap-drag-preview-swap']")),
      }))()
    `,
    returnByValue: true,
  });
  if (!attachPreviewShown.result?.result?.value?.hasAttach) {
    throw new Error(
      `Expected live attach preview line during pointer drag near Design: ${JSON.stringify({
        ads,
        attachEndX,
        attachEndY,
        previews: attachPreviewShown.result?.result?.value,
      })}`
    );
  }
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: attachEndX,
    y: attachEndY,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 150));
  const afterAttachState = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const hasBranch = mm.edges.some((e) => (e.data?.edgeKind || 'branch') === 'branch' && e.source === '${lt.designId}' && e.target === '${lt.id}');
        const n = mm.nodes.find((it) => it.id === '${lt.id}');
        return { hasBranch, isFloating: Boolean(n?.data?.isFloating) };
      })()
    `,
    returnByValue: true,
  });
  if (!afterAttachState.result?.result?.value?.hasBranch || afterAttachState.result?.result?.value?.isFloating) {
    throw new Error(`Expected Launch to attach under Design: ${JSON.stringify(afterAttachState.result?.result?.value)}`);
  }

  // 4c.2 Sibling Swap drag preview & reorder in top-to-bottom layout (vertical swap indicator + reordered sibling index)
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const rootEl = modal?.querySelector("[data-testid='mindmap-inner-node-${mmInfo.mainRootId}']");
        if (!rootEl) throw new Error('Main root DOM missing in Focus Mode');
        const r = rootEl.getBoundingClientRect();
        rootEl.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: r.left + r.width / 2,
          clientY: r.top + r.height / 2,
        }));
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 120));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-focus-modal'] [data-testid='mindmap-ctx-layout-top-to-bottom']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-focus-fit']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));

  const tbSwapSetup = (
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
          const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
          const childLabelsBefore = mm.edges
            .filter((e) => (e.data?.edgeKind || 'branch') === 'branch' && e.source === '${mmInfo.mainRootId}')
            .map((e) => mm.nodes.find((n) => n.id === e.target)?.data?.label);
          const researchNode = mm.nodes.find((n) => n.data.label === 'Research');
          const designNode = mm.nodes.find((n) => n.data.label === 'Design');
          const rEl = researchNode && modal?.querySelector("[data-testid='mindmap-inner-node-" + researchNode.id + "']");
          const dEl = designNode && modal?.querySelector("[data-testid='mindmap-inner-node-" + designNode.id + "']");
          const rr = rEl?.getBoundingClientRect();
          const dr = dEl?.getBoundingClientRect();
          if (!rr || !dr) return null;
          // A free-floating topic may legitimately overlap the re-laid-out tree (its resize handles stay
          // hit-testable), so grab Design at a point that real hit-testing confirms belongs to Design,
          // preferring the point nearest its center.
          const dcx = dr.left + dr.width / 2;
          const dcy = dr.top + dr.height / 2;
          let grab = null;
          for (let ring = 0; ring <= 12 && !grab; ring++) {
            for (let a = 0; a < (ring === 0 ? 1 : 16) && !grab; a++) {
              const gx = Math.round(dcx + Math.cos((a / 16) * Math.PI * 2) * ring * (dr.width / 26));
              const gy = Math.round(dcy + Math.sin((a / 16) * Math.PI * 2) * ring * (dr.height / 26));
              const hit = document.elementFromPoint(gx, gy);
              const hitNode = hit?.closest("[data-testid^='mindmap-inner-node-']");
              const inRect = gx > dr.left && gx < dr.right && gy > dr.top && gy < dr.bottom;
              if (inRect && hitNode === dEl && !hit.closest("[data-testid*='-resize-']") && !hit.closest('button')) {
                grab = { x: gx, y: gy };
              }
            }
          }
          if (!grab) return null;
          // Drop so that Design's center lands at Research's left edge + 12px (same offset as a center grab).
          return {
            childLabelsBefore,
            researchId: researchNode.id,
            researchLeftBefore: rr.left,
            dx: grab.x,
            dy: grab.y,
            tx: Math.round(grab.x + (rr.left + 12 - dcx)),
            ty: Math.round(grab.y + (rr.top + rr.height / 2 - dcy)),
          };
        })()
      `,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!tbSwapSetup || tbSwapSetup.childLabelsBefore[0] !== 'Research' || tbSwapSetup.childLabelsBefore[1] !== 'Design') {
    throw new Error(`Expected top-to-bottom initial sibling order [Research, Design], got ${JSON.stringify(tbSwapSetup)}`);
  }

  await cdpMoveDrag(pageSend, tbSwapSetup.dx, tbSwapSetup.dy, tbSwapSetup.tx, tbSwapSetup.ty, 5);
  await new Promise((r) => setTimeout(r, 120));

  const swapIndicatorRes = (
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
          const ind = modal?.querySelector("[data-testid='mindmap-drag-preview-swap']");
          const rEl = modal?.querySelector("[data-testid='mindmap-inner-node-${tbSwapSetup.researchId}']");
          const r = ind?.getBoundingClientRect();
          const rr = rEl?.getBoundingClientRect();
          return ind && r && rr
            ? {
                present: true,
                width: r.width,
                height: r.height,
                researchLeftDuringDrag: rr.left,
              }
            : { present: false };
        })()
      `,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    !swapIndicatorRes?.present ||
    !(swapIndicatorRes.width > 40 && swapIndicatorRes.height > 20) ||
    !(swapIndicatorRes.researchLeftDuringDrag > tbSwapSetup.researchLeftBefore + 20)
  ) {
    throw new Error(`Expected XMind live swap slot & real-time sibling reflow in top-to-bottom layout, got ${JSON.stringify({ swapIndicatorRes, before: tbSwapSetup.researchLeftBefore })}`);
  }

  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: tbSwapSetup.tx,
    y: tbSwapSetup.ty,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 150));

  const tbAfterSwap = (
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
          const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
          const childLabelsAfter = mm.edges
            .filter((e) => (e.data?.edgeKind || 'branch') === 'branch' && e.source === '${mmInfo.mainRootId}')
            .map((e) => mm.nodes.find((n) => n.id === e.target)?.data?.label);
          const researchNode = mm.nodes.find((n) => n.data.label === 'Research');
          const designNode = mm.nodes.find((n) => n.data.label === 'Design');
          const rr = researchNode && modal?.querySelector("[data-testid='mindmap-inner-node-" + researchNode.id + "']")?.getBoundingClientRect();
          const dr = designNode && modal?.querySelector("[data-testid='mindmap-inner-node-" + designNode.id + "']")?.getBoundingClientRect();
          return {
            childLabelsAfter,
            designLeftOfResearch: Boolean(rr && dr && dr.left < rr.left),
          };
        })()
      `,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    tbAfterSwap?.childLabelsAfter?.[0] !== 'Design' ||
    tbAfterSwap?.childLabelsAfter?.[1] !== 'Research' ||
    !tbAfterSwap?.designLeftOfResearch
  ) {
    throw new Error(`Top-to-bottom sibling swap reorder failed: ${JSON.stringify(tbAfterSwap)}`);
  }

  // Exit Focus Modal cleanly before Direct Mode layout/resize checks
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setFocusedMindMapId(null);
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 150));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-fit-${mmInfo.id}']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 120));

  // 4d. Right-click Main Root -> Context Menu -> Layout: Radial + Verify Undo on inner resize
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const rootEl = document.querySelector("[data-testid='mindmap-inner-node-${mmInfo.mainRootId}']");
        if (!rootEl) throw new Error('Main root DOM missing');
        const r = rootEl.getBoundingClientRect();
        rootEl.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: r.left + r.width / 2,
          clientY: r.top + r.height / 2,
        }));
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 120));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-ctx-layout-radial']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));
  const radialCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const mainNode = mm.nodes.find((n) => n.id === '${mmInfo.mainRootId}');
        return { layout: mainNode?.data?.mindMapLayout };
      })()
    `,
    returnByValue: true,
  });
  if (radialCheck.result?.result?.value?.layout !== 'radial') {
    throw new Error(`Right-click Radial layout did not apply: ${JSON.stringify(radialCheck.result?.result?.value)}`);
  }
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-fit-${mmInfo.id}']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));

  // 4e. Inner node resize via handle + Ctrl+Z Undo restores original dimensions!
  const resizeCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setActiveMindMapSelection({
          mindmapPath: ['${mmInfo.id}'],
          nodeIds: ['${dt.id}'],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        });
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const d = mm.nodes.find((it) => it.id === '${dt.id}');
        const nodeEl = document.querySelector("[data-testid='mindmap-inner-node-${dt.id}']");
        const handleEl = nodeEl?.querySelector("[data-testid='mindmap-inner-resize-se']");
        const r = handleEl ? handleEl.getBoundingClientRect() : nodeEl?.getBoundingClientRect();
        return d && r ? { origW: d.width ?? 156, x: r.left + r.width / 2, y: r.top + r.height / 2, hasHandle: Boolean(handleEl) } : null;
      })()
    `,
    returnByValue: true,
  });
  await new Promise((r) => setTimeout(r, 80));
  const rc = resizeCheck.result?.result?.value;
  if (!rc) throw new Error('Inner resize target not found');
  {
    const freshHandle = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const nodeEl = document.querySelector("[data-testid='mindmap-inner-node-${dt.id}']");
          const handleEl = nodeEl?.querySelector("[data-testid='mindmap-inner-resize-se']");
          const r = handleEl?.getBoundingClientRect();
          return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
        })()
      `,
      returnByValue: true,
    });
    const pt = freshHandle.result?.result?.value || { x: rc.x, y: rc.y };
    await cdpMoveDrag(pageSend, pt.x, pt.y, pt.x + 55, pt.y + 15, 3);
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: Math.round(pt.x + 55),
      y: Math.round(pt.y + 15),
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
    await new Promise((r) => setTimeout(r, 120));
    const resizedW = await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap.nodes.find((it) => it.id === '${dt.id}')?.width`,
      returnByValue: true,
    });
    if (!(resizedW.result?.result?.value > rc.origW + 10)) {
      throw new Error(`Expected inner resize to grow width > ${rc.origW}, got ${resizedW.result?.result?.value}`);
    }
    // Undo resize via Ctrl+Z -> must restore exact origW!
    await pageSend('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'z',
      code: 'KeyZ',
      modifiers: 2,
      windowsVirtualKeyCode: 90,
    });
    await pageSend('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'z',
      code: 'KeyZ',
      modifiers: 2,
      windowsVirtualKeyCode: 90,
    });
    await new Promise((r) => setTimeout(r, 150));
    const undoneW = await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap.nodes.find((it) => it.id === '${dt.id}')?.width`,
      returnByValue: true,
    });
    if (undoneW.result?.result?.value !== rc.origW) {
      throw new Error(`Expected Ctrl+Z after inner resize to restore width ${rc.origW}, got ${undoneW.result?.result?.value}`);
    }
  }

  // 4f. .mmd File-Input Upload via Chrome CDP (DOM.setFileInputFiles)
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setFocusedMindMapId('${mmInfo.id}', ['${mmInfo.id}']);
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 180));
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        if (!document.querySelector("[data-testid='mindmap-mermaid-panel']")) {
          document.querySelector("[data-testid='mindmap-focus-mermaid-toggle']")?.click();
        }
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 180));

  const tempMmdPath = path.join(os.tmpdir(), `creative-neuro-e2e-${Date.now()}.mmd`);
  fs.writeFileSync(
    tempMmdPath,
    'mindmap\n  root((File Uploaded Root))\n    Uploaded Alpha\n    Uploaded Beta\n',
    'utf8'
  );
  try {
    const domDoc = await pageSend('DOM.getDocument', { depth: -1 });
    const fileInputQuery = await pageSend('DOM.querySelector', {
      nodeId: domDoc.result.root.nodeId,
      selector: "[data-testid='mindmap-mermaid-file-input']",
    });
    if (!fileInputQuery.result?.nodeId) {
      throw new Error('mindmap-mermaid-file-input DOM node not found for CDP upload');
    }
    await pageSend('DOM.setFileInputFiles', {
      nodeId: fileInputQuery.result.nodeId,
      files: [tempMmdPath],
    });
    await new Promise((r) => setTimeout(r, 250));
  } finally {
    fs.rmSync(tempMmdPath, { force: true });
  }

  const mmdUploadRes = (
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
          return {
            hasRoot: mm.nodes.some((n) => n.data.label === 'File Uploaded Root'),
            hasAlpha: mm.nodes.some((n) => n.data.label === 'Uploaded Alpha'),
            hasBeta: mm.nodes.some((n) => n.data.label === 'Uploaded Beta'),
            hasImg: mm.nodes.some((n) => n.id === '${pop.imgId}'),
            hasNested: mm.nodes.some((n) => n.id === '${pop.nestedId}'),
            rawMode: Boolean(mm.mermaidRawMode),
          };
        })()
      `,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    !mmdUploadRes?.hasRoot ||
    !mmdUploadRes?.hasAlpha ||
    !mmdUploadRes?.hasBeta ||
    !mmdUploadRes?.hasImg ||
    !mmdUploadRes?.hasNested ||
    mmdUploadRes?.rawMode
  ) {
    throw new Error(`.mmd file-input CDP upload check failed: ${JSON.stringify(mmdUploadRes)}`);
  }

  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setFocusedMindMapId(null);`,
  });
  await new Promise((r) => setTimeout(r, 150));

  // 4g. SelectionFilter toggling Diagram / MindMap selectability on the Page canvas
  const diagSetupRes = (
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const s = window.__CREATIVE_NEURO_STORE__.getState();
          const diagId = s.addNode({
            type: 'diagram',
            position: { x: 980, y: 140 },
            width: 240,
            height: 180,
            locked: false,
            data: {
              label: 'Filter Test Diagram',
              title: 'Filter Test Diagram',
              diagramMode: 'embedded',
              diagramOrientation: 'TB',
              mermaidCode: 'flowchart TD\\n  A[One] --> B[Two]',
              locked: false,
            },
          });
          s.setActiveMindMapSelection(null);
          s.setSelectedNodes([]);
          s.setSelectedEdges([]);
          return { diagId };
        })()
      `,
      returnByValue: true,
    })
  ).result?.result?.value;
  const diagId = diagSetupRes?.diagId;
  if (!diagId) throw new Error('Failed to create Diagram node for SelectionFilter test');

  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='canvas-fit-view']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 380));

  // Open SelectionFilter popover & uncheck Diagram
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        if (!document.querySelector("[data-testid='selection-filter-sub-selector']")) {
          document.querySelector("[data-testid='tool-btn-select']")?.click();
        }
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 100));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='selection-filter-checkbox-diagram']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 100));
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        if (document.querySelector("[data-testid='selection-filter-sub-selector']")) {
          document.querySelector("[data-testid='tool-btn-select']")?.click();
        }
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setSelectedNodes([]);
        s.setSelectedEdges([]);
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 120));

  const pageTargets = (
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const diagWrapper = document.querySelector(".react-flow__node[data-id='${diagId}']");
          const mmWrapper = document.querySelector(".react-flow__node[data-id='${mmInfo.id}']");
          const diagRect = diagWrapper?.getBoundingClientRect();
          const mmHdrRect = document.querySelector("[data-testid='mindmap-header-${mmInfo.id}']")?.getBoundingClientRect();
          return {
            filterDiagram: window.__CREATIVE_NEURO_STORE__.getState().selectionFilter.diagram,
            diagSelectableClass: diagWrapper?.classList.contains('selectable'),
            mmSelectableClass: mmWrapper?.classList.contains('selectable'),
            dx: diagRect ? Math.round(diagRect.left + diagRect.width / 2) : null,
            dy: diagRect ? Math.round(diagRect.top + diagRect.height * 0.6) : null,
            mx: mmHdrRect ? Math.round(mmHdrRect.left + 40) : null,
            my: mmHdrRect ? Math.round(mmHdrRect.top + mmHdrRect.height / 2) : null,
          };
        })()
      `,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    pageTargets?.filterDiagram !== false ||
    pageTargets?.diagSelectableClass ||
    pageTargets?.mmSelectableClass ||
    !pageTargets?.dx ||
    !pageTargets?.mx
  ) {
    throw new Error(`SelectionFilter disable check failed: ${JSON.stringify(pageTargets)}`);
  }

  // Click Diagram & MindMap while filtered out -> neither may be selected!
  await cdpClick(pageSend, pageTargets.dx, pageTargets.dy);
  await new Promise((r) => setTimeout(r, 100));
  await cdpClick(pageSend, pageTargets.mx, pageTargets.my);
  await new Promise((r) => setTimeout(r, 100));

  const selectedWhileDisabled = (
    await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().selectedNodeIds`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (selectedWhileDisabled.includes(diagId) || selectedWhileDisabled.includes(mmInfo.id)) {
    throw new Error(`Diagram/MindMap must NOT be selectable when SelectionFilter.diagram is false, got ${JSON.stringify(selectedWhileDisabled)}`);
  }

  // Re-enable SelectionFilter.diagram -> both Diagram & MindMap become selectable again!
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        if (!document.querySelector("[data-testid='selection-filter-sub-selector']")) {
          document.querySelector("[data-testid='tool-btn-select']")?.click();
        }
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 100));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='selection-filter-checkbox-diagram']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 100));
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        if (document.querySelector("[data-testid='selection-filter-sub-selector']")) {
          document.querySelector("[data-testid='tool-btn-select']")?.click();
        }
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 120));

  await cdpClick(pageSend, pageTargets.dx, pageTargets.dy);
  await new Promise((r) => setTimeout(r, 100));
  const selectedDiagAfterEnable = (
    await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().selectedNodeIds`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!selectedDiagAfterEnable.includes(diagId)) {
    throw new Error(`Diagram must be selectable after re-enabling SelectionFilter.diagram, got ${JSON.stringify(selectedDiagAfterEnable)}`);
  }

  await cdpClick(pageSend, pageTargets.mx, pageTargets.my);
  await new Promise((r) => setTimeout(r, 100));
  const selectedMmAfterEnable = (
    await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().selectedNodeIds`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!selectedMmAfterEnable.includes(mmInfo.id)) {
    throw new Error(`MindMap must be selectable after re-enabling SelectionFilter.diagram, got ${JSON.stringify(selectedMmAfterEnable)}`);
  }

  // Real-browser verification: MindMapFocusModal Theme menu Esc dismisses without arming Focus exit
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-focus-${mmInfo.id}']")?.click()`,
  });
  await new Promise((r) => setTimeout(r, 150));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-focus-theme-toggle']")?.click()`,
  });
  await new Promise((r) => setTimeout(r, 120));
  const themeMenuOpen = (
    await pageSend('Runtime.evaluate', {
      expression: `Boolean(document.querySelector("[data-testid='mindmap-theme-popover']"))`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!themeMenuOpen) {
    throw new Error('Focus Mode Theme popover failed to open');
  }
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 120));
  const afterThemeEsc = (
    await pageSend('Runtime.evaluate', {
      expression: `({
        themeOpen: Boolean(document.querySelector("[data-testid='mindmap-theme-popover']")),
        modalOpen: Boolean(document.querySelector("[data-testid='mindmap-focus-modal']")),
        escHint: Boolean(document.querySelector("[data-testid='mindmap-focus-esc-hint']")),
      })`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (afterThemeEsc?.themeOpen || !afterThemeEsc?.modalOpen || afterThemeEsc?.escHint) {
    throw new Error(`Esc on Focus Theme popover failed: ${JSON.stringify(afterThemeEsc)}`);
  }

  // Real-browser verification: Nested MindMap Focus isolates parent selection, handles Tab inside child map, and supports breadcrumb back navigation
  const nestedFocusBefore = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setActiveMindMapSelection({
          mindmapPath: ['${mmInfo.id}'],
          nodeIds: ['${pop.nestedId}'],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        });
        const outerDoc = s.nodes['${mmInfo.id}'].data.mindmap;
        const innerDoc = outerDoc.nodes.find((n) => n.id === '${pop.nestedId}').data.mindmap;
        return { outerCount: outerDoc.nodes.length, innerCount: innerDoc.nodes.length };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 80));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-focus-${pop.nestedId}']")?.click()`,
  });
  await new Promise((r) => setTimeout(r, 180));

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab' });
  await new Promise((r) => setTimeout(r, 150));

  const nestedFocusAfterTab = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const outerDoc = s.nodes['${mmInfo.id}'].data.mindmap;
        const innerDoc = outerDoc.nodes.find((n) => n.id === '${pop.nestedId}').data.mindmap;
        return {
          focusedPath: s.focusedMindMapPath,
          selPath: s.activeMindMapSelection?.mindmapPath,
          focusTitle: document.querySelector("[data-testid='mindmap-focus-title']")?.textContent,
          outerCount: outerDoc.nodes.length,
          innerCount: innerDoc.nodes.length,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    nestedFocusAfterTab?.focusedPath?.join('::') !== `${mmInfo.id}::${pop.nestedId}` ||
    nestedFocusAfterTab?.selPath?.join('::') !== `${mmInfo.id}::${pop.nestedId}` ||
    nestedFocusAfterTab?.outerCount !== nestedFocusBefore?.outerCount ||
    nestedFocusAfterTab?.innerCount !== nestedFocusBefore?.innerCount + 1
  ) {
    throw new Error(`Nested MindMap Focus Tab isolation failed: ${JSON.stringify({ nestedFocusBefore, nestedFocusAfterTab })}`);
  }

  // Click ancestor breadcrumb to navigate back to parent MindMap Focus, then exit Focus Mode
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
      const bc = Array.from(modal?.querySelectorAll('button') || []).find((b) => b.className.includes('text-indigo-400'));
      bc?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 120));
  const breadcrumbPath = (
    await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().focusedMindMapPath`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (breadcrumbPath?.join('::') !== mmInfo.id) {
    throw new Error(`Nested MindMap breadcrumb navigation failed: ${JSON.stringify(breadcrumbPath)}`);
  }
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-focus-exit']")?.click()`,
  });
  await new Promise((r) => setTimeout(r, 150));

  // Real-browser verification: Nested MindMap-mode Diagram opens FocusDiagramModal, supports Tab sub-node creation, and Esc closes cleanly while preserving activeMindMapSelection
  const nestedDiagId = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const nid = s.addMindMapInnerNode(['${mmInfo.id}'], {
          type: 'diagram',
          position: { x: 820, y: 120 },
          width: 220,
          height: 150,
          label: 'Nested SubMap',
          data: {
            diagramKind: 'mindmap',
            mermaidCode: 'mindmap\\n  root((SubRoot))\\n    Alpha',
          },
        });
        s.setActiveMindMapSelection({
          mindmapPath: ['${mmInfo.id}'],
          nodeIds: [nid],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        });
        return nid;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 150));
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      document.querySelector("[data-testid='mindmap-fit-${mmInfo.id}']")?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 120));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-nested-diagram-focus-${nestedDiagId}']")?.click()`,
  });
  await new Promise((r) => setTimeout(r, 250));

  const subNodeCenter = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='focus-diagram-modal']");
        const firstSubNode = modal?.querySelector('.react-flow__node');
        const r = firstSubNode?.getBoundingClientRect();
        return {
          modalOpen: Boolean(modal),
          isMindMapBadge: Boolean(modal?.querySelector("[data-testid='focus-mindmap-badge']")),
          subCountBefore: modal?.querySelectorAll('.react-flow__node').length || 0,
          x: r ? Math.round(r.left + r.width / 2) : null,
          y: r ? Math.round(r.top + r.height / 2) : null,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!subNodeCenter?.modalOpen || !subNodeCenter?.isMindMapBadge || !subNodeCenter?.x) {
    throw new Error(`Nested FocusDiagramModal failed to open in MindMap mode: ${JSON.stringify(subNodeCenter)}`);
  }

  await cdpClick(pageSend, subNodeCenter.x, subNodeCenter.y);
  await new Promise((r) => setTimeout(r, 120));
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab' });
  await new Promise((r) => setTimeout(r, 180));

  const subCountAfterTab = (
    await pageSend('Runtime.evaluate', {
      expression: `document.querySelectorAll("[data-testid='focus-diagram-modal'] .react-flow__node").length`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (subCountAfterTab !== subNodeCenter.subCountBefore + 1) {
    throw new Error(`FocusDiagramModal nested Tab child creation failed: before=${subNodeCenter.subCountBefore}, after=${subCountAfterTab}`);
  }

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 200));
  const afterNestedDiagEsc = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const nestedDiag = s.nodes['${mmInfo.id}'].data.mindmap.nodes.find((n) => n.id === '${nestedDiagId}');
        return {
          modalOpen: Boolean(document.querySelector("[data-testid='focus-diagram-modal']")),
          target: s.focusedNestedDiagramTarget,
          selNodeIds: s.activeMindMapSelection?.nodeIds,
          savedSubCount: nestedDiag?.data?.customData?.subNodes?.length,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    afterNestedDiagEsc?.modalOpen ||
    afterNestedDiagEsc?.target !== null ||
    !afterNestedDiagEsc?.selNodeIds?.includes(nestedDiagId) ||
    afterNestedDiagEsc?.savedSubCount !== subNodeCenter.subCountBefore + 1
  ) {
    throw new Error(`Nested FocusDiagramModal Esc close/save verification failed: ${JSON.stringify(afterNestedDiagEsc)}`);
  }

  // 4k. MindMap Viewport Right-Click Drag Pan (blank & over inner node), Editing Tool Menu, Reading Menu & Header Context Menu
  const rcSetup = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setMindMapMode(['${mmInfo.id}'], 'editing');
        const vpEl = document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const vr = vpEl?.getBoundingClientRect();
        let blankX = null;
        let blankY = null;
        if (vpEl && vr) {
          for (const [ox, oy] of [
            [40, vr.height - 45],
            [vr.width - 45, 40],
            [40, 40],
            [vr.width * 0.25, vr.height * 0.8],
          ]) {
            const cx = Math.round(vr.left + ox);
            const cy = Math.round(vr.top + oy);
            const hit = document.elementFromPoint(cx, cy);
            if (hit === vpEl || hit?.dataset?.mindmapWorld === 'true') {
              blankX = cx;
              blankY = cy;
              break;
            }
          }
        }
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const innerTarget = mm.nodes.find((n) => !n.hidden && n.type === 'shape');
        const innerEl = innerTarget && vpEl?.querySelector("[data-testid='mindmap-inner-node-" + innerTarget.id + "']");
        const ir = innerEl?.getBoundingClientRect();
        const hdrEl = document.querySelector("[data-testid='mindmap-header-${mmInfo.id}']");
        const hr = hdrEl?.getBoundingClientRect();
        const pageTransform = document.querySelector('.react-flow__viewport')?.style.transform || '';
        return {
          blankX,
          blankY,
          innerX: ir ? Math.round(ir.left + ir.width / 2) : null,
          innerY: ir ? Math.round(ir.top + ir.height / 2) : null,
          hdrX: hr ? Math.round(hr.left + 40) : null,
          hdrY: hr ? Math.round(hr.top + hr.height / 2) : null,
          vpBefore: { ...mm.viewport },
          pageTransform,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!rcSetup?.blankX || !rcSetup?.innerX || !rcSetup?.hdrX) {
    throw new Error(`Missing targets for MindMap right-click E2E checks: ${JSON.stringify(rcSetup)}`);
  }

  // Right-drag on blank MindMap viewport (>5px) -> pans MindMap viewport, NOT Page, and opens NO menu
  await cdpRightDrag(pageSend, rcSetup.blankX, rcSetup.blankY, rcSetup.blankX + 60, rcSetup.blankY + 35);
  await new Promise((r) => setTimeout(r, 140));
  const afterBlankRightDrag = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        return {
          vp: mm.viewport,
          pageTransform: document.querySelector('.react-flow__viewport')?.style.transform || '',
          hasVpMenu: Boolean(document.querySelector("[data-testid='mindmap-viewport-context-menu']")),
          hasNodeMenu: Boolean(document.querySelector("[data-testid='mindmap-node-context-menu']")),
          hasPageMenu: Boolean(document.querySelector("[data-testid='context-delete-node']") || document.body.textContent.includes('Canvas Actions')),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    Math.abs(afterBlankRightDrag.vp.x - rcSetup.vpBefore.x) < 15 ||
    afterBlankRightDrag.pageTransform !== rcSetup.pageTransform ||
    afterBlankRightDrag.hasVpMenu ||
    afterBlankRightDrag.hasNodeMenu ||
    afterBlankRightDrag.hasPageMenu
  ) {
    throw new Error(`Blank MindMap right-drag pan check failed: before=${JSON.stringify(rcSetup.vpBefore)}, after=${JSON.stringify(afterBlankRightDrag)}`);
  }

  // Right-drag starting over an inner MindMap node (>5px) -> pans MindMap viewport, NO node context menu
  const freshInnerPt = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const n = mm.nodes.find((it) => !it.hidden && it.type === 'shape');
        const el = n && document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}'] [data-testid='mindmap-inner-node-" + n.id + "']");
        const r = el?.getBoundingClientRect();
        return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), vp: { ...mm.viewport } } : null;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!freshInnerPt) throw new Error('Inner node missing for right-drag check');
  await cdpRightDrag(pageSend, freshInnerPt.x, freshInnerPt.y, freshInnerPt.x - 50, freshInnerPt.y - 25);
  await new Promise((r) => setTimeout(r, 140));
  const afterInnerRightDrag = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        return {
          vp: mm.viewport,
          hasVpMenu: Boolean(document.querySelector("[data-testid='mindmap-viewport-context-menu']")),
          hasNodeMenu: Boolean(document.querySelector("[data-testid='mindmap-node-context-menu']")),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    Math.abs(afterInnerRightDrag.vp.x - freshInnerPt.vp.x) < 15 ||
    afterInnerRightDrag.hasVpMenu ||
    afterInnerRightDrag.hasNodeMenu
  ) {
    throw new Error(`Inner-node start right-drag pan check failed: before=${JSON.stringify(freshInnerPt.vp)}, after=${JSON.stringify(afterInnerRightDrag)}`);
  }

  // Right-click (no drag) on blank MindMap viewport in Editing Mode -> tool quick-switcher menu only (no Fit)
  await cdpRightClick(pageSend, rcSetup.blankX, rcSetup.blankY);
  await new Promise((r) => setTimeout(r, 150));
  const editVpMenuState = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const menu = document.querySelector("[data-testid='mindmap-viewport-context-menu']");
        return {
          open: Boolean(menu),
          hasTextTool: Boolean(menu?.querySelector("[data-testid='mindmap-vp-ctx-tool-text']")),
          hasFit: Boolean(menu?.querySelector("[data-testid='mindmap-vp-ctx-fit']")),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!editVpMenuState?.open || !editVpMenuState?.hasTextTool || editVpMenuState?.hasFit) {
    throw new Error(`Editing MindMap viewport context menu mismatch: ${JSON.stringify(editVpMenuState)}`);
  }
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-vp-ctx-tool-text']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 120));
  const afterPickTextTool = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => ({
        menuClosed: !document.querySelector("[data-testid='mindmap-viewport-context-menu']"),
        activeTool: document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']")?.getAttribute('data-active-tool'),
      }))()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!afterPickTextTool?.menuClosed || afterPickTextTool?.activeTool !== 'text') {
    throw new Error(`Selecting tool from MindMap viewport context menu failed: ${JSON.stringify(afterPickTextTool)}`);
  }
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-tool-select-${mmInfo.id}']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 80));

  // Right-click (no drag) on blank MindMap viewport in Reading Mode -> compact Fit / Back to Main / Editing / Focus menu
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setMindMapMode(['${mmInfo.id}'], 'reading');`,
  });
  await new Promise((r) => setTimeout(r, 120));
  await cdpRightClick(pageSend, rcSetup.blankX, rcSetup.blankY);
  await new Promise((r) => setTimeout(r, 150));
  const readingVpMenuState = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const menu = document.querySelector("[data-testid='mindmap-viewport-context-menu']");
        return {
          open: Boolean(menu),
          hasFit: Boolean(menu?.querySelector("[data-testid='mindmap-vp-ctx-fit']")),
          hasBackToMain: Boolean(menu?.querySelector("[data-testid='mindmap-vp-ctx-back-to-main']")),
          hasSwitchEdit: Boolean(menu?.querySelector("[data-testid='mindmap-vp-ctx-switch-editing']")),
          hasEnterFocus: Boolean(menu?.querySelector("[data-testid='mindmap-vp-ctx-enter-focus']")),
          hasTextTool: Boolean(menu?.querySelector("[data-testid='mindmap-vp-ctx-tool-text']")),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    !readingVpMenuState?.open ||
    !readingVpMenuState?.hasFit ||
    !readingVpMenuState?.hasBackToMain ||
    !readingVpMenuState?.hasSwitchEdit ||
    !readingVpMenuState?.hasEnterFocus ||
    readingVpMenuState?.hasTextTool
  ) {
    throw new Error(`Reading MindMap viewport context menu mismatch: ${JSON.stringify(readingVpMenuState)}`);
  }
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-vp-ctx-switch-editing']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 120));
  const switchedToEdit = (
    await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap.mode`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (switchedToEdit !== 'editing') {
    throw new Error(`Reading menu switch-editing did not restore editing mode: ${switchedToEdit}`);
  }

  // Right-click MindMap header on Page -> opens Page ContextMenu for the MindMap object
  await cdpRightClick(pageSend, rcSetup.hdrX, rcSetup.hdrY);
  await new Promise((r) => setTimeout(r, 150));
  const hdrPageMenu = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => ({
        hasPageDelete: Boolean(document.querySelector("[data-testid='context-delete-node']")),
        hasVpMenu: Boolean(document.querySelector("[data-testid='mindmap-viewport-context-menu']")),
      }))()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!hdrPageMenu?.hasPageDelete || hdrPageMenu?.hasVpMenu) {
    throw new Error(`Header right-click must open Page ContextMenu only: ${JSON.stringify(hdrPageMenu)}`);
  }
  await cdpClick(pageSend, 40, 200);
  await new Promise((r) => setTimeout(r, 100));

  // 4l. Editing Mode Left-Drag Marquee Selection (Partial Intersection) vs Reading Mode Left-Drag Pan
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const s = window.__CREATIVE_NEURO_STORE__.getState();
      s.setMindMapMode(['${mmInfo.id}'], 'editing');
      s.setActiveMindMapSelection(null);
      document.querySelector("[data-testid='mindmap-fit-${mmInfo.id}']")?.click();
      document.querySelector("[data-testid='mindmap-tool-select-${mmInfo.id}']")?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 160));

  const marqueeSetup = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const vpEl = document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const vr = vpEl?.getBoundingClientRect();
        const visibleShapes = mm.nodes.filter((n) => !n.hidden && n.type === 'shape' && !n.data.isMindMapRoot);
        const n1 = visibleShapes[0];
        const n2 = visibleShapes[1];
        const r1 = n1 && vpEl?.querySelector("[data-testid='mindmap-inner-node-" + n1.id + "']")?.getBoundingClientRect();
        const r2 = n2 && vpEl?.querySelector("[data-testid='mindmap-inner-node-" + n2.id + "']")?.getBoundingClientRect();
        if (!vr || !r1 || !r2) return null;
        // Start slightly above n1 and end partially overlapping n2 (partial intersection, not full enclosure)
        const startX = Math.round(Math.min(r1.left, r2.left) + Math.min(r1.width, r2.width) * 0.55);
        const startY = Math.round(Math.max(vr.top + 8, Math.min(r1.top, r2.top) - 14));
        const endX = Math.round(Math.max(r1.left, r2.left) + Math.min(r1.width, r2.width) * 0.75);
        const endY = Math.round(Math.max(r1.top, r2.top) + Math.min(r1.height, r2.height) * 0.5);
        return {
          n1Id: n1.id,
          n2Id: n2.id,
          startX,
          startY,
          endX,
          endY,
          vpBefore: { ...mm.viewport },
          blankX: Math.round(vr.left + 32),
          blankY: Math.round(vr.bottom - 36),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!marqueeSetup) {
    throw new Error('Failed to resolve targets for MindMap left-drag marquee E2E check');
  }

  await cdpMoveDrag(pageSend, marqueeSetup.startX, marqueeSetup.startY, marqueeSetup.endX, marqueeSetup.endY, 6);
  await new Promise((r) => setTimeout(r, 80));
  const duringMarquee = (
    await pageSend('Runtime.evaluate', {
      expression: `Boolean(document.querySelector("[data-testid='mindmap-marquee-box']"))`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!duringMarquee) {
    throw new Error('Expected mindmap-marquee-box to render during Editing left-drag');
  }
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: marqueeSetup.endX,
    y: marqueeSetup.endY,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 120));

  const afterMarquee = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const sel = s.activeMindMapSelection;
        return {
          boxGone: !document.querySelector("[data-testid='mindmap-marquee-box']"),
          vp: mm.viewport,
          nodeIds: sel?.nodeIds || [],
          boundaryIds: sel?.boundaryIds || [],
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    !afterMarquee?.boxGone ||
    Math.abs(afterMarquee.vp.x - marqueeSetup.vpBefore.x) > 0.5 ||
    Math.abs(afterMarquee.vp.y - marqueeSetup.vpBefore.y) > 0.5 ||
    !afterMarquee.nodeIds.includes(marqueeSetup.n1Id) ||
    !afterMarquee.nodeIds.includes(marqueeSetup.n2Id) ||
    afterMarquee.boundaryIds.length !== 0
  ) {
    throw new Error(`Editing MindMap left-drag marquee selection failed: before=${JSON.stringify(marqueeSetup.vpBefore)}, after=${JSON.stringify(afterMarquee)}`);
  }

  // Reading Mode left-drag pan still moves viewport without showing marquee box
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setMindMapMode(['${mmInfo.id}'], 'reading');`,
  });
  await new Promise((r) => setTimeout(r, 100));
  await cdpMoveDrag(pageSend, marqueeSetup.blankX, marqueeSetup.blankY, marqueeSetup.blankX + 55, marqueeSetup.blankY - 30, 5);
  await new Promise((r) => setTimeout(r, 80));
  const readingDuringDragBox = (
    await pageSend('Runtime.evaluate', {
      expression: `Boolean(document.querySelector("[data-testid='mindmap-marquee-box']"))`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: marqueeSetup.blankX + 55,
    y: marqueeSetup.blankY - 30,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 100));
  const afterReadingLeftDrag = (
    await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap.viewport`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    readingDuringDragBox ||
    Math.abs(afterReadingLeftDrag.x - marqueeSetup.vpBefore.x) < 15
  ) {
    throw new Error(`Reading Mode left-drag pan failed: box=${readingDuringDragBox}, after=${JSON.stringify(afterReadingLeftDrag)}`);
  }
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setMindMapMode(['${mmInfo.id}'], 'editing');`,
  });
  await new Promise((r) => setTimeout(r, 80));

  // 4m. PR #69 Feedback E2E: outer deselection on inner node click + Arrow spatial nav,
  // auto-child Image tool with Upload/URL placeholder, 3-type Connector live preview, & Cmd free drag
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const s = window.__CREATIVE_NEURO_STORE__.getState();
      s.setSelectedNodes(['${mmInfo.id}']);
      document.querySelector("[data-testid='mindmap-fit-${mmInfo.id}']")?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 150));

  const pr69Setup = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mmNode = s.nodes['${mmInfo.id}'];
        const mm = mmNode.data.mindmap;
        const mainId = mm.mainRootId;
        const vpEl = document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const mainEl = vpEl?.querySelector("[data-testid='mindmap-inner-node-" + mainId + "']");
        const mr = mainEl?.getBoundingClientRect();
        const child = mm.nodes.find((n) => !n.hidden && n.id !== mainId && n.type === 'shape');
        const childEl = child && vpEl?.querySelector("[data-testid='mindmap-inner-node-" + child.id + "']");
        const cr = childEl?.getBoundingClientRect();
        const vr = vpEl?.getBoundingClientRect();
        if (!mr || !cr || !vr) return null;
        return {
          mainId,
          childId: child.id,
          outerPosBefore: { ...mmNode.position },
          mainCx: Math.round(mr.left + mr.width / 2),
          mainCy: Math.round(mr.top + mr.height / 2),
          childCx: Math.round(cr.left + cr.width / 2),
          childCy: Math.round(cr.top + cr.height / 2),
          blankRightX: Math.round(mr.right + 40),
          blankRightY: Math.round(mr.top + mr.height / 2),
          vrBottom: Math.round(vr.bottom),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!pr69Setup) {
    throw new Error('Failed to locate inner targets for PR #69 MindMap E2E check');
  }

  // Click inner Main node -> outer MindMapNode must be deselected & ArrowRight navigates without moving outer MindMap
  await cdpClick(pageSend, pr69Setup.mainCx, pr69Setup.mainCy);
  await new Promise((r) => setTimeout(r, 120));
  const afterInnerClick = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        return {
          selectedPageIds: s.selectedNodeIds,
          innerSelIds: s.activeMindMapSelection?.nodeIds || [],
          hasToolbar: Boolean(document.querySelector("[data-testid='mindmap-inner-toolbar-${mmInfo.id}']")),
          hasUnifiedImageTool: Boolean(document.querySelector("[data-testid='mindmap-tool-image-${mmInfo.id}']")),
          hasLegacyUrlTool: Boolean(document.querySelector("[data-testid='mindmap-tool-image-url-${mmInfo.id}']")),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    afterInnerClick.selectedPageIds.length !== 0 ||
    !afterInnerClick.innerSelIds.includes(pr69Setup.mainId) ||
    !afterInnerClick.hasToolbar ||
    !afterInnerClick.hasUnifiedImageTool ||
    afterInnerClick.hasLegacyUrlTool
  ) {
    throw new Error(`PR #69 inner selection/toolbar check failed: ${JSON.stringify(afterInnerClick)}`);
  }

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' });
  await new Promise((r) => setTimeout(r, 120));
  const afterArrowNav = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        return {
          outerPosAfter: { ...s.nodes['${mmInfo.id}'].position },
          selectedPageIds: s.selectedNodeIds,
          innerSelIds: s.activeMindMapSelection?.nodeIds || [],
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    afterArrowNav.outerPosAfter.x !== pr69Setup.outerPosBefore.x ||
    afterArrowNav.outerPosAfter.y !== pr69Setup.outerPosBefore.y ||
    afterArrowNav.selectedPageIds.length !== 0 ||
    afterArrowNav.innerSelIds[0] === pr69Setup.mainId
  ) {
    throw new Error(`PR #69 Arrow nav moved outer MindMap or failed spatial jump: before=${JSON.stringify(pr69Setup.outerPosBefore)}, after=${JSON.stringify(afterArrowNav)}`);
  }

  // Click single unified Image tool while inner node is selected -> immediately adds empty Image child with Upload & URL buttons
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-tool-image-${mmInfo.id}']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 150));
  const afterAutoChildImage = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const imgId = s.activeMindMapSelection?.nodeIds?.[0];
        const imgNode = mm.nodes.find((n) => n.id === imgId);
        const vpEl = document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        return {
          imgId,
          type: imgNode?.type,
          hasBranch: mm.edges.some((e) => e.target === imgId && e.data?.edgeKind === 'branch'),
          hasUploadBtn: Boolean(vpEl?.querySelector("[data-testid='mindmap-image-upload-" + imgId + "']")),
          hasUrlBtn: Boolean(vpEl?.querySelector("[data-testid='mindmap-image-url-btn-" + imgId + "']")),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    afterAutoChildImage?.type !== 'image' ||
    !afterAutoChildImage?.hasBranch ||
    !afterAutoChildImage?.hasUploadBtn ||
    !afterAutoChildImage?.hasUrlBtn
  ) {
    throw new Error(`PR #69 auto-child empty Image node failed: ${JSON.stringify(afterAutoChildImage)}`);
  }

  // Shared 3-type Connector selector + live SVG preview + 4-side connect
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-tool-connect-${mmInfo.id}']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 100));
  const connMenuCheck = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const menu = document.querySelector("[data-testid='mindmap-connector-sub-selector-${mmInfo.id}']");
        return {
          hasMenu: Boolean(menu),
          hasStep: Boolean(menu?.querySelector("[data-testid='mindmap-connector-option-smoothstep']")),
          hasCurve: Boolean(menu?.querySelector("[data-testid='mindmap-connector-option-bezier']")),
          hasLine: Boolean(menu?.querySelector("[data-testid='mindmap-connector-option-straight']")),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!connMenuCheck?.hasMenu || !connMenuCheck?.hasStep || !connMenuCheck?.hasCurve || !connMenuCheck?.hasLine) {
    throw new Error(`PR #69 MindMap 3-type Connector selector missing options: ${JSON.stringify(connMenuCheck)}`);
  }
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-connector-option-straight']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 100));
  const connHandlesCheck = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const vpEl = document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const sides = ['top', 'right', 'bottom', 'left'];
        const hasAll4 = sides.every((s) =>
          Boolean(vpEl?.querySelector("[data-testid='mindmap-conn-handle-${pr69Setup.mainId}-" + s + "']"))
        );
        const collapseHidden = !vpEl?.querySelector("[data-testid='mindmap-collapse-toggle-${pr69Setup.mainId}']");
        const topHandle = vpEl?.querySelector("[data-testid='mindmap-conn-handle-${pr69Setup.mainId}-top']")?.getBoundingClientRect();
        const botTarget = vpEl?.querySelector("[data-testid='mindmap-conn-handle-${pr69Setup.childId}-bottom']")?.getBoundingClientRect();
        return {
          hasAll4,
          collapseHidden,
          topPt: topHandle ? { x: Math.round(topHandle.left + topHandle.width / 2), y: Math.round(topHandle.top + topHandle.height / 2) } : null,
          botPt: botTarget ? { x: Math.round(botTarget.left + botTarget.width / 2), y: Math.round(botTarget.top + botTarget.height / 2) } : null,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!connHandlesCheck?.hasAll4 || !connHandlesCheck?.collapseHidden || !connHandlesCheck?.topPt || !connHandlesCheck?.botPt) {
    throw new Error(`PR #69 MindMap 4-way Connector handles check failed: ${JSON.stringify(connHandlesCheck)}`);
  }
  await cdpMoveDrag(pageSend, connHandlesCheck.topPt.x, connHandlesCheck.topPt.y, connHandlesCheck.botPt.x, connHandlesCheck.botPt.y, 4);
  await new Promise((r) => setTimeout(r, 80));
  const liveConnPreview = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const p = document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}'] [data-testid='mindmap-connector-live-preview']");
        return { exists: Boolean(p), routing: p?.getAttribute('data-routing-type') };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!liveConnPreview?.exists || liveConnPreview?.routing !== 'straight') {
    throw new Error(`PR #69 MindMap Connector live preview missing or wrong routing: ${JSON.stringify(liveConnPreview)}`);
  }
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: connHandlesCheck.botPt.x,
    y: connHandlesCheck.botPt.y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 120));
  const createdStraightEdge = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        return mm.edges.some(
          (e) =>
            e.data?.edgeKind === 'connector' &&
            e.data?.routingType === 'straight' &&
            e.sourceHandle === 'top' &&
            e.targetHandle === 'bottom'
        );
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!createdStraightEdge) {
    throw new Error('PR #69 MindMap drag-to-connect straight Connector edge (top->bottom) was not created');
  }

  // Cmd (modifiers: 4) + Drag suppresses auto-attach so node can be placed freely near another node
  const cmdFloatId = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const floatId = s.addMindMapInnerNode(['${mmInfo.id}'], {
          type: 'shape',
          position: { x: 40, y: 260 },
          label: 'CmdFree',
          isFloating: true,
          isMindMapRoot: true,
        });
        return floatId;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 80));
  await pageSend('Runtime.evaluate', {
    expression: `document.querySelector("[data-testid='mindmap-fit-${mmInfo.id}']")?.click();`,
  });
  await new Promise((r) => setTimeout(r, 120));
  const cmdDragSetup = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const vpEl = document.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const flEl = vpEl?.querySelector("[data-testid='mindmap-inner-node-${cmdFloatId}']");
        const mainEl = vpEl?.querySelector("[data-testid='mindmap-inner-node-${pr69Setup.mainId}']");
        const fr = flEl?.getBoundingClientRect();
        const mr = mainEl?.getBoundingClientRect();
        return fr && mr
          ? {
              floatId: '${cmdFloatId}',
              sx: Math.round(fr.left + fr.width / 2),
              sy: Math.round(fr.top + fr.height / 2),
              tx: Math.round(mr.right + 48),
              ty: Math.round(mr.top + mr.height / 2),
            }
          : null;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!cmdDragSetup) throw new Error('Failed Cmd-drag setup');
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: cmdDragSetup.sx,
    y: cmdDragSetup.sy,
    button: 'left',
    buttons: 1,
    modifiers: 4,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 30));
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: cmdDragSetup.tx,
    y: cmdDragSetup.ty,
    button: 'left',
    buttons: 1,
    modifiers: 4,
  });
  await new Promise((r) => setTimeout(r, 80));
  const hasAttachDuringCmd = (
    await pageSend('Runtime.evaluate', {
      expression: `Boolean(document.querySelector("[data-testid='mindmap-drag-preview-attach']"))`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: cmdDragSetup.tx,
    y: cmdDragSetup.ty,
    button: 'left',
    buttons: 0,
    modifiers: 4,
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 120));
  const afterCmdDrop = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const n = mm.nodes.find((it) => it.id === '${cmdDragSetup.floatId}');
        return {
          hasAttachDuringCmd: ${Boolean(hasAttachDuringCmd)},
          isFloating: Boolean(n?.data?.isFloating),
          hasBranch: mm.edges.some((e) => e.target === '${cmdDragSetup.floatId}' && e.data?.edgeKind === 'branch'),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (afterCmdDrop?.hasAttachDuringCmd || !afterCmdDrop?.isFloating || afterCmdDrop?.hasBranch) {
    throw new Error(`PR #69 Cmd+Drag must suppress auto-attach and keep node floating: ${JSON.stringify(afterCmdDrop)}`);
  }

  // 4n. Focus Mode Direct Type-to-Edit ('abc' + Enter confirms without creating sibling; 2nd Enter creates sibling) & Space append (' d')
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const s = window.__CREATIVE_NEURO_STORE__.getState();
      s.setFocusedMindMapId('${mmInfo.id}', ['${mmInfo.id}']);
      s.setActiveMindMapSelection({
        mindmapPath: ['${mmInfo.id}'],
        nodeIds: ['${pr69Setup.childId}'],
        edgeIds: [],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
      });
    })()`,
  });
  await new Promise((r) => setTimeout(r, 150));

  const focusTypeNodeCountBefore = (
    await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap.nodes.length`,
      returnByValue: true,
    })
  ).result?.result?.value;

  for (const ch of ['a', 'b', 'c']) {
    await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch });
    await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
    await new Promise((r) => setTimeout(r, 40));
  }
  const focusInlineInputState = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const inp = modal?.querySelector("[data-testid='mindmap-inner-edit-input-${pr69Setup.childId}']");
        return {
          exists: Boolean(inp),
          focused: document.activeElement === inp,
          value: inp?.value,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!focusInlineInputState?.exists || !focusInlineInputState?.focused || focusInlineInputState?.value !== 'abc') {
    throw new Error(`Focus Mode Direct Type-to-Edit failed (expected 'abc' focused), got: ${JSON.stringify(focusInlineInputState)}`);
  }

  // First Enter confirms 'abc' and exits inline edit WITHOUT adding a sibling
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
  await new Promise((r) => setTimeout(r, 100));
  const afterFocusFirstEnter = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const n = mm.nodes.find((it) => it.id === '${pr69Setup.childId}');
        return {
          label: n?.data?.label,
          nodeCount: mm.nodes.length,
          editingItemId: s.activeMindMapSelection?.editingItemId,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    afterFocusFirstEnter?.label !== 'abc' ||
    afterFocusFirstEnter?.nodeCount !== focusTypeNodeCountBefore ||
    afterFocusFirstEnter?.editingItemId !== null
  ) {
    throw new Error(`Focus Mode 1st Enter must confirm 'abc' without adding sibling: ${JSON.stringify(afterFocusFirstEnter)}`);
  }

  // Space opens append-edit at end of 'abc', typing 'd' produces 'abc d', Enter saves 'abc d'
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', text: ' ' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space' });
  await new Promise((r) => setTimeout(r, 80));
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', text: 'd' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd' });
  await new Promise((r) => setTimeout(r, 40));
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
  await new Promise((r) => setTimeout(r, 100));

  // Second Enter (not editing) creates a sibling!
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
  await new Promise((r) => setTimeout(r, 100));

  const afterSpaceAndSecondEnter = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const n = mm.nodes.find((it) => it.id === '${pr69Setup.childId}');
        return {
          label: n?.data?.label,
          nodeCount: mm.nodes.length,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    afterSpaceAndSecondEnter?.label !== 'abc d' ||
    afterSpaceAndSecondEnter?.nodeCount !== focusTypeNodeCountBefore + 1
  ) {
    throw new Error(`Focus Mode Space append or 2nd Enter sibling failed: ${JSON.stringify(afterSpaceAndSecondEnter)}`);
  }
  // 4o. MindMap Auto Layout ON: resizing a node automatically re-layouts neighboring child & sibling nodes
  const resizeSetup = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setMindMapAutoLayout(['${mmInfo.id}'], true);
        const resizeChildId = s.addMindMapChild(['${mmInfo.id}'], '${pr69Setup.childId}', 'Resize Child');
        s.setActiveMindMapSelection({
          mindmapPath: ['${mmInfo.id}'],
          nodeIds: ['${pr69Setup.childId}'],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        });
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const c = mm.nodes.find((n) => n.id === '${pr69Setup.childId}');
        const rc = mm.nodes.find((n) => n.id === resizeChildId);
        const sibEdge = mm.edges.find(
          (e) => e.source === '${pr69Setup.rootId}' && e.target !== '${pr69Setup.childId}' && (!e.data?.mindmapEdgeKind || e.data.mindmapEdgeKind === 'branch')
        );
        const sib = sibEdge ? mm.nodes.find((n) => n.id === sibEdge.target) : null;
        return {
          resizeChildId,
          siblingId: sib?.id || null,
          rcBeforeX: rc?.position?.x,
          sibBeforeY: sib?.position?.y ?? null,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 120));

  const seHandleRect = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const nodeEl = modal?.querySelector("[data-testid='mindmap-inner-node-${pr69Setup.childId}']");
        const se = nodeEl?.querySelector("[data-testid='mindmap-inner-resize-se']");
        if (!se) return null;
        const r = se.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!seHandleRect) {
    throw new Error('Could not find mindmap-inner-resize-se handle in Focus Modal');
  }

  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: seHandleRect.x,
    y: seHandleRect.y,
    button: 'left',
    clickCount: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: seHandleRect.x + 120,
    y: seHandleRect.y + 80,
    button: 'left',
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: seHandleRect.x + 120,
    y: seHandleRect.y + 80,
    button: 'left',
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 120));

  const resizeAfter = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const c = mm.nodes.find((n) => n.id === '${pr69Setup.childId}');
        const rc = mm.nodes.find((n) => n.id === '${resizeSetup.resizeChildId}');
        const sib = '${resizeSetup.siblingId}' ? mm.nodes.find((n) => n.id === '${resizeSetup.siblingId}') : null;
        return {
          cWidth: c?.width,
          cHeight: c?.height,
          cX: c?.position?.x,
          cY: c?.position?.y,
          rcX: rc?.position?.x,
          sibY: sib?.position?.y ?? null,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    !(resizeAfter?.rcX > resizeSetup.rcBeforeX) ||
    !(resizeAfter?.rcX >= resizeAfter.cX + resizeAfter.cWidth) ||
    (resizeSetup.sibBeforeY !== null && !(resizeAfter.sibY > resizeSetup.sibBeforeY))
  ) {
    throw new Error(
      `MindMap resize with Auto Layout ON did not re-layout neighbors: before=${JSON.stringify(resizeSetup)} after=${JSON.stringify(resizeAfter)}`
    );
  }

  // 4p. MindMap single-selected node keeps IME proxy <input> focused so Chinese Pinyin never loses first char
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const s = window.__CREATIVE_NEURO_STORE__.getState();
      s.setActiveMindMapSelection({
        mindmapPath: ['${mmInfo.id}'],
        nodeIds: ['${pr69Setup.childId}'],
        edgeIds: [],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
      });
    })()`,
  });
  await new Promise((r) => setTimeout(r, 120));

  const imeProxyState = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const inp = modal?.querySelector("[data-testid='mindmap-inner-edit-input-${pr69Setup.childId}']");
        return {
          exists: Boolean(inp),
          focused: document.activeElement === inp,
          isProxy: inp?.getAttribute('data-mindmap-ime-proxy'),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!imeProxyState?.exists || !imeProxyState?.focused || imeProxyState?.isProxy !== 'true') {
    throw new Error(`MindMap single-selected IME proxy input not focused: ${JSON.stringify(imeProxyState)}`);
  }

  // Simulate OS Pinyin IME composition starting with 'n' -> 'ni' -> '你好'
  await pageSend('Input.imeSetComposition', { text: 'n', selectionStart: 1, selectionEnd: 1 });
  await new Promise((r) => setTimeout(r, 40));
  await pageSend('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
  await new Promise((r) => setTimeout(r, 40));
  await pageSend('Input.insertText', { text: '你好' });
  await new Promise((r) => setTimeout(r, 60));
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
  await new Promise((r) => setTimeout(r, 100));

  const afterImeCommit = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const mm = s.nodes['${mmInfo.id}'].data.mindmap;
        const n = mm.nodes.find((it) => it.id === '${pr69Setup.childId}');
        return {
          label: n?.data?.label,
          editingItemId: s.activeMindMapSelection?.editingItemId,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (afterImeCommit?.label !== '你好' || afterImeCommit?.editingItemId !== null) {
    throw new Error(`MindMap IME Pinyin composition failed (expected '你好'): ${JSON.stringify(afterImeCommit)}`);
  }

  // 4q. MindMap Floating Action Bar sits right above topmost selected node & Aligns Floating nodes
  const alignSetup = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const f1 = s.addMindMapInnerNode(['${mmInfo.id}'], { position: { x: 500, y: 260 }, label: 'Align F1' });
        const f2 = s.addMindMapInnerNode(['${mmInfo.id}'], { position: { x: 750, y: 380 }, label: 'Align F2' });
        s.setActiveMindMapSelection({
          mindmapPath: ['${mmInfo.id}'],
          nodeIds: [f1, f2],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        });
        return { f1, f2 };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 120));

  const actionBarGeom = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const bar = modal?.querySelector("[data-testid='mindmap-inner-actionbar-${mmInfo.id}']");
        const f1El = modal?.querySelector("[data-testid='mindmap-inner-node-${alignSetup.f1}']");
        if (!bar || !f1El) return null;
        const br = bar.getBoundingClientRect();
        const nr = f1El.getBoundingClientRect();
        return { barBottom: br.bottom, barLeft: br.left, nodeTop: nr.top, nodeLeft: nr.left };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!actionBarGeom || actionBarGeom.barBottom > actionBarGeom.nodeTop + 12) {
    throw new Error(`MindMap Action Bar must sit above topmost selected node: ${JSON.stringify(actionBarGeom)}`);
  }

  // Click Align trigger -> Align Left
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
      modal?.querySelector("[data-testid='mindmap-inner-align-trigger']")?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 60));
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
      modal?.querySelector("[data-testid='mindmap-align-left']")?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 100));

  const afterAlign = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const n1 = mm.nodes.find((n) => n.id === '${alignSetup.f1}');
        const n2 = mm.nodes.find((n) => n.id === '${alignSetup.f2}');
        return { f1X: n1?.position?.x, f2X: n2?.position?.x, autoLayout: mm.autoLayout };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (afterAlign?.f1X !== 500 || afterAlign?.f2X !== 500 || !afterAlign?.autoLayout) {
    throw new Error(`MindMap Floating Align Left failed: ${JSON.stringify(afterAlign)}`);
  }

  // 4r. Single-node Summary creation & dragging Summary bottom handle expands siblingIds
  const sumSetup = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setActiveMindMapSelection({
          mindmapPath: ['${mmInfo.id}'],
          nodeIds: ['${pr69Setup.childId}'],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        });
        return true;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 100));

  const singleSumBtnExists = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        return Boolean(modal?.querySelector("[data-testid='mindmap-action-add-summary']")) &&
          Boolean(modal?.querySelector("[data-testid='mindmap-action-add-boundary']"));
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!singleSumBtnExists || !sumSetup) {
    throw new Error('Single-selected MindMap node should expose + Summary and + Boundary actions');
  }

  const createdSumId = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        modal?.querySelector("[data-testid='mindmap-action-add-summary']")?.click();
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        return s.activeMindMapSelection?.summaryIds?.[0] || null;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 120));

  const sumBottomHandle = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const spanBox = modal?.querySelector("[data-testid='mindmap-summary-span-box-${createdSumId}']");
        const h = spanBox?.querySelector("[data-testid='mindmap-summary-handle-bottom']");
        if (!h) return null;
        const r = h.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!sumBottomHandle) {
    throw new Error('Selected Summary must render span box with bottom handle');
  }

  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: sumBottomHandle.x,
    y: sumBottomHandle.y,
    button: 'left',
    clickCount: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: sumBottomHandle.x,
    y: sumBottomHandle.y + 180,
    button: 'left',
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: sumBottomHandle.x,
    y: sumBottomHandle.y + 180,
    button: 'left',
    clickCount: 1,
  });
  await new Promise((r) => setTimeout(r, 120));

  const sumAfterDrag = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap;
        const sum = mm.summaries.find((s) => s.id === '${createdSumId}');
        return sum ? sum.siblingIds.length : 0;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!(sumAfterDrag >= 2)) {
    throw new Error(`Dragging Summary bottom handle should expand siblingIds (>=2), got ${sumAfterDrag}`);
  }

  // 4s. Boundary title input has translucent/readable styling and sits above the outer border
  const createdBndId = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        return s.addMindMapBoundary(['${mmInfo.id}'], ['${pr69Setup.childId}']);
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 100));

  const bndEdgePt = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const el = modal?.querySelector("[data-testid='mindmap-boundary-${createdBndId}']");
        if (!el) return null;
        const r = el.getBoundingClientRect();
        // Selected-node action bars may float over part of the boundary border, so pick a point on its
        // top edge that real hit-testing confirms lands on the boundary itself.
        for (let f = 0.04; f < 0.97; f += 0.03) {
          const x = r.left + r.width * f;
          const y = r.top + 6;
          if (document.elementFromPoint(x, y)?.closest("[data-testid='mindmap-boundary-${createdBndId}']")) {
            return { x, y, top: r.top, height: r.height };
          }
        }
        return null;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!bndEdgePt) {
    throw new Error('Could not find created Boundary element in Focus Modal');
  }

  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: bndEdgePt.x,
    y: bndEdgePt.y,
    button: 'left',
    clickCount: 2,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: bndEdgePt.x,
    y: bndEdgePt.y,
    button: 'left',
    clickCount: 2,
  });
  await new Promise((r) => setTimeout(r, 100));

  const bndInputState = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const inp = modal?.querySelector("[data-testid='mindmap-boundary-title-input-${createdBndId}']");
        const bndEl = modal?.querySelector("[data-testid='mindmap-boundary-${createdBndId}']");
        if (!inp || !bndEl) return null;
        const ir = inp.getBoundingClientRect();
        const br = bndEl.getBoundingClientRect();
        const cs = getComputedStyle(inp);
        const pcs = getComputedStyle(inp.parentElement);
        return {
          inputBottom: ir.bottom,
          bndTop: br.top,
          bg: cs.backgroundColor,
          color: cs.color,
          zIndex: Number(pcs.zIndex || 0),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    !bndInputState ||
    bndInputState.inputBottom > bndInputState.bndTop + 2 ||
    bndInputState.zIndex < 25
  ) {
    throw new Error(`Boundary title input must sit above outer border with high zIndex: ${JSON.stringify(bndInputState)}`);
  }

  // Type 'Scope A' + Enter -> height unchanged, Action Bar sits above title
  await pageSend('Input.insertText', { text: 'Scope A' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
  await new Promise((r) => setTimeout(r, 100));

  const bndTitleAfterCommit = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setActiveMindMapSelection({
          mindmapPath: ['${mmInfo.id}'],
          nodeIds: [],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: ['${createdBndId}'],
          editingItemId: null,
        });
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const bndEl = modal?.querySelector("[data-testid='mindmap-boundary-${createdBndId}']");
        const titleEl = modal?.querySelector("[data-testid='mindmap-boundary-title-${createdBndId}']");
        const barEl = modal?.querySelector("[data-testid='mindmap-inner-actionbar-${mmInfo.id}']");
        return {
          bndHeight: bndEl?.getBoundingClientRect().height,
          titleBottom: titleEl?.getBoundingClientRect().bottom,
          titleTop: titleEl?.getBoundingClientRect().top,
          barBottom: barEl?.getBoundingClientRect().bottom,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 80));
  const barAboveTitle = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const titleEl = modal?.querySelector("[data-testid='mindmap-boundary-title-${createdBndId}']");
        const barEl = modal?.querySelector("[data-testid='mindmap-inner-actionbar-${mmInfo.id}']");
        return {
          titleTop: titleEl?.getBoundingClientRect().top,
          barBottom: barEl?.getBoundingClientRect().bottom,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    Math.abs((bndTitleAfterCommit?.bndHeight ?? 0) - bndEdgePt.height) > 2 ||
    !(barAboveTitle?.barBottom <= barAboveTitle?.titleTop + 4)
  ) {
    throw new Error(
      `Boundary title height or Action Bar offset check failed: before=${JSON.stringify(bndEdgePt)} after=${JSON.stringify(bndTitleAfterCommit)} bar=${JSON.stringify(barAboveTitle)}`
    );
  }

  // Test Boundary Title Style (Background & Text Color) in Floating Action Bar
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
      modal?.querySelector("[data-testid='mindmap-boundary-title-style-trigger']")?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 60));
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
      modal?.querySelector("[data-testid='mindmap-boundary-title-bg-Indigo']")?.click();
      modal?.querySelector("[data-testid='text-color-light']")?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 80));
  const styledTitleCheck = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const bnd = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap.boundaries.find((b) => b.id === '${createdBndId}');
        return bnd?.titleStyle || null;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (styledTitleCheck?.backgroundColor !== '#6366f1' || styledTitleCheck?.color !== '#f8fafc') {
    throw new Error(`Boundary Title Style update failed: ${JSON.stringify(styledTitleCheck)}`);
  }

  // Clearing title via empty string works
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().updateMindMapBoundary(['${mmInfo.id}'], '${createdBndId}', { title: '' });`,
  });
  await new Promise((r) => setTimeout(r, 60));
  const bndClearedTitle = (
    await pageSend('Runtime.evaluate', {
      expression: `window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap.boundaries.find((b) => b.id === '${createdBndId}')?.title ?? null`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (bndClearedTitle !== null) {
    throw new Error(`Expected cleared Boundary title to be null/undefined, got: ${bndClearedTitle}`);
  }

  // 4t. MindMap Connector arrow modes (single + flip, both, none) & line styles (dashed, thick, cyan)
  const testConnId = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const eid = s.addMindMapConnector(['${mmInfo.id}'], {
          source: '${pr69Setup.mainId}',
          target: '${pr69Setup.childId}',
          sourceHandle: 'bottom',
          targetHandle: 'left',
        });
        s.setActiveMindMapSelection({
          mindmapPath: ['${mmInfo.id}'],
          nodeIds: [],
          edgeIds: [eid],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        });
        return eid;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  await new Promise((r) => setTimeout(r, 100));

  // Click single arrow while already forward -> reverses to arrowStart=true, arrowEnd=false
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
      modal?.querySelector("[data-testid='mindmap-edge-arrow-single']")?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 60));
  const reversedEdge = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const g = modal?.querySelector("[data-testid='mindmap-edge-${testConnId}']");
        const paths = g?.querySelectorAll('path');
        const visPath = paths?.[1];
        const edgeObj = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}'].data.mindmap.edges.find((e) => e.id === '${testConnId}');
        return {
          testConnId: '${testConnId}',
          gExists: Boolean(g),
          pathCount: paths?.length ?? 0,
          edgeData: edgeObj?.data || null,
          markerStart: visPath?.getAttribute('marker-start') || null,
          markerEnd: visPath?.getAttribute('marker-end') || null,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!reversedEdge?.markerStart || reversedEdge?.markerEnd) {
    throw new Error(`Expected reversed single arrow markerStart only: ${JSON.stringify(reversedEdge)}`);
  }

  // Bidirectional + Dashed + Thick + Cyan
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
      modal?.querySelector("[data-testid='mindmap-edge-arrow-both']")?.click();
      modal?.querySelector("[data-testid='mindmap-edge-style-dashed']")?.click();
      modal?.querySelector("[data-testid='mindmap-edge-width-thick']")?.click();
      modal?.querySelector("[data-testid='mindmap-edge-color-cyan']")?.click();
    })()`,
  });
  await new Promise((r) => setTimeout(r, 80));
  const styledEdge = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const g = modal?.querySelector("[data-testid='mindmap-edge-${testConnId}']");
        const visPath = g?.querySelectorAll('path')?.[1];
        return {
          markerStart: visPath?.getAttribute('marker-start') || null,
          markerEnd: visPath?.getAttribute('marker-end') || null,
          dash: visPath?.getAttribute('stroke-dasharray') || null,
          width: visPath?.getAttribute('stroke-width') || null,
          stroke: visPath?.getAttribute('stroke') || null,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    !styledEdge?.markerStart ||
    !styledEdge?.markerEnd ||
    styledEdge?.dash !== '6 4' ||
    styledEdge?.width !== '4' ||
    styledEdge?.stroke !== '#06b6d4'
  ) {
    throw new Error(`MindMap Connector style update failed: ${JSON.stringify(styledEdge)}`);
  }

  // 4u. C shortcut switches MindMap to Connector tool when no inner node is selected; handles are hover-only '+' icons
  await pageSend('Runtime.evaluate', {
    expression: `(() => {
      const s = window.__CREATIVE_NEURO_STORE__.getState();
      s.setActiveMindMapSelection({
        mindmapPath: ['${mmInfo.id}'],
        nodeIds: [],
        edgeIds: [],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
      });
    })()`,
  });
  await new Promise((r) => setTimeout(r, 80));
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'c', code: 'KeyC' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'c', code: 'KeyC' });
  await new Promise((r) => setTimeout(r, 80));

  const cShortcutState = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const vp = modal?.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const handle = modal?.querySelector("[data-testid='mindmap-conn-handle-${pr69Setup.mainId}-right']");
        return {
          activeTool: vp?.getAttribute('data-active-tool') || null,
          handleOpacity: handle ? getComputedStyle(handle).opacity : null,
          hasPlusSvg: Boolean(handle?.querySelector('svg')),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (
    cShortcutState?.activeTool !== 'connect' ||
    cShortcutState?.handleOpacity !== '0' ||
    !cShortcutState?.hasPlusSvg
  ) {
    throw new Error(`MindMap C shortcut / hover + handle check failed: ${JSON.stringify(cShortcutState)}`);
  }

  // 4v. Live connector preview snaps to hovered target handle & uses valid arrow marker before mouseup
  const previewCoords = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const src = modal?.querySelector("[data-testid='mindmap-conn-handle-${pr69Setup.mainId}-right']")?.getBoundingClientRect();
        const tgt = modal?.querySelector("[data-testid='mindmap-conn-handle-${pr69Setup.childId}-bottom']")?.getBoundingClientRect();
        if (!src || !tgt) return null;
        return {
          sx: src.left + src.width / 2,
          sy: src.top + src.height / 2,
          tx: tgt.left + tgt.width / 2,
          ty: tgt.top + tgt.height / 2,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!previewCoords) {
    throw new Error('Could not locate connector handles for live preview test in Focus Mode');
  }
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: previewCoords.sx,
    y: previewCoords.sy,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: previewCoords.sx,
    y: previewCoords.sy,
    button: 'left',
    clickCount: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: previewCoords.tx,
    y: previewCoords.ty,
    buttons: 1,
  });
  await new Promise((r) => setTimeout(r, 80));
  const livePreviewState = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const p = modal?.querySelector("[data-testid='mindmap-connector-live-preview']");
        return p
          ? {
              markerEnd: p.getAttribute('marker-end'),
              targetId: p.getAttribute('data-target-id'),
              targetHandle: p.getAttribute('data-target-handle'),
              d: p.getAttribute('d'),
            }
          : null;
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  // Cancel drag cleanly on empty area before asserting
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: 20,
    y: 20,
    buttons: 1,
  });
  await pageSend('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: 20,
    y: 20,
    button: 'left',
    clickCount: 1,
  });
  if (
    !livePreviewState ||
    livePreviewState.markerEnd !== 'url(#mm-arrow-06b6d4)' ||
    livePreviewState.targetId !== pr69Setup.childId ||
    livePreviewState.targetHandle !== 'bottom' ||
    !livePreviewState.d
  ) {
    throw new Error(`MindMap connector live preview failed: ${JSON.stringify(livePreviewState)}`);
  }

  // 4w. ESC cancels armed source while staying in Connector tool; self-loop & continuous connect stay in 'connect'
  const selfCoords = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const r = modal?.querySelector("[data-testid='mindmap-conn-handle-${pr69Setup.mainId}-right']")?.getBoundingClientRect();
        const t = modal?.querySelector("[data-testid='mindmap-conn-handle-${pr69Setup.mainId}-top']")?.getBoundingClientRect();
        if (!r || !t) return null;
        return {
          rx: r.left + r.width / 2,
          ry: r.top + r.height / 2,
          tx: t.left + t.width / 2,
          ty: t.top + t.height / 2,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!selfCoords) {
    throw new Error('Could not locate self-loop connector handles in Focus Mode');
  }
  await cdpClick(pageSend, selfCoords.rx, selfCoords.ry);
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: selfCoords.tx, y: selfCoords.ty });
  await new Promise((r) => setTimeout(r, 60));
  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await new Promise((r) => setTimeout(r, 80));

  const afterEscArm = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const vp = modal?.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        return {
          modalOpen: Boolean(modal),
          activeTool: vp?.getAttribute('data-active-tool') || null,
          hasPreview: Boolean(modal?.querySelector("[data-testid='mindmap-connector-live-preview']")),
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (!afterEscArm?.modalOpen || afterEscArm.activeTool !== 'connect' || afterEscArm.hasPreview) {
    throw new Error(`ESC cancel armed connector failed: ${JSON.stringify(afterEscArm)}`);
  }

  // Now create a self-loop from right handle to top handle and verify tool stays 'connect'
  await cdpClick(pageSend, selfCoords.rx, selfCoords.ry);
  await new Promise((r) => setTimeout(r, 60));
  await cdpClick(pageSend, selfCoords.tx, selfCoords.ty);
  await new Promise((r) => setTimeout(r, 100));

  const afterSelfLoop = (
    await pageSend('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
        const vp = modal?.querySelector("[data-testid='mindmap-viewport-${mmInfo.id}']");
        const mm = window.__CREATIVE_NEURO_STORE__.getState().nodes['${mmInfo.id}']?.data?.mindmap;
        const selfEdges = (mm?.edges || []).filter((e) => e.source === '${pr69Setup.mainId}' && e.target === '${pr69Setup.mainId}');
        return {
          activeTool: vp?.getAttribute('data-active-tool') || null,
          selfEdgeCount: selfEdges.length,
        };
      })()`,
      returnByValue: true,
    })
  ).result?.result?.value;
  if (afterSelfLoop?.activeTool !== 'connect' || (afterSelfLoop?.selfEdgeCount ?? 0) < 1) {
    throw new Error(`Self-loop / continuous connect failed: ${JSON.stringify(afterSelfLoop)}`);
  }

  await pageSend('Input.dispatchKeyEvent', { type: 'keyDown', key: 'v', code: 'KeyV' });
  await pageSend('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV' });
  await new Promise((r) => setTimeout(r, 60));

  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setFocusedMindMapId(null);`,
  });
  await new Promise((r) => setTimeout(r, 80));

  console.log('  ✓ Spec #61 (#62-#67) Real-Browser Chrome CDP E2E Suite PASSED');
}
