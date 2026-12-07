/**
 * Creative-Neuro Real-Browser Chrome CDP E2E: Page vs Diagram interaction parity (#89, Spec #81)
 *
 * Covers, in real Headless Chrome with real mouse / keyboard events:
 *  - Editing: 8 Resize handles + 4 `+` ConnectorHandles, drag-to-resize, Line endpoint drag,
 *    Floating Action Bar above the selected inner object, keyboard (Tab / Enter / type / Space /
 *    Delete) acting only inside the Diagram, marquee selection, double-click Connector label,
 *    Connector adjustment, objects created by tool shortcuts (Shape/Text/Image/Line/Frame/
 *    Diagram/MindMap) with Page defaults
 *  - Page: Enter x2 on a selected Diagram enters Focus; Focus: Esc x2 leaves (MindMap rule)
 *  - Focus: FAB visible, left-drag marquee, tool shortcuts, Connector adjustment
 * Console errors are asserted globally by the suite runner (zero tolerated).
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep, evalExpr, clickAt, dblClickAt, dragMouse, dispatchKey } from './cdpHelpers.mjs';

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

const KEYS = {
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
};

async function press(pageSend, name, extra = {}) {
  await dispatchKey(pageSend, { ...KEYS[name], ...extra });
  await sleep(140);
}

async function typeChar(pageSend, ch) {
  await dispatchKey(pageSend, {
    key: ch,
    code: `Key${ch.toUpperCase()}`,
    keyCode: ch.toUpperCase().charCodeAt(0),
    text: ch,
  });
  await sleep(140);
}

async function rectOf(pageSend, selector) {
  return evalExpr(
    pageSend,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
               x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`
  );
}

async function readDoc(pageSend, diagId) {
  return evalExpr(
    pageSend,
    `(() => {
      const s = ${STORE}.getState();
      const d = s.nodes[${JSON.stringify(diagId)}]?.data?.diagram;
      return {
        pageNodeCount: Object.keys(s.nodes).length,
        pageEdgeCount: Object.keys(s.edges).length,
        nodes: d.nodes.map((n) => ({ id: n.id, type: n.type, x: n.position.x, y: n.position.y, w: n.width, h: n.height, label: n.data?.label, data: n.data && { shapeType: n.data.shapeType, backgroundColor: n.data.backgroundColor, color: n.data.color, borderWidth: n.data.borderWidth, rotation: n.data.rotation }, hasDiagram: Boolean(n.data?.diagram), hasMindmap: Boolean(n.data?.mindmap) })),
        edges: d.edges.map((e) => ({ id: e.id, label: e.label, geometry: e.data?.geometry ?? null, routing: e.data?.routingType })),
        selection: s.activeDiagramSelection && { nodeIds: s.activeDiagramSelection.nodeIds, edgeIds: s.activeDiagramSelection.edgeIds, editingItemId: s.activeDiagramSelection.editingItemId, editingEdgeId: s.activeDiagramSelection.editingEdgeId },
        pageSelected: s.selectedNodeIds,
        focusedDiagramId: s.focusedDiagramId,
        toolMode: s.toolMode,
      };
    })()`
  );
}

const byId = (doc, id) => doc.nodes.find((n) => n.id === id);

/** First point of the Diagram viewport (inside the window) that is empty canvas, scanning the grid. */
async function findEmptySpot(pageSend, viewportSelector) {
  const spot = await evalExpr(
    pageSend,
    `(() => {
      const vp = document.querySelector(${JSON.stringify(viewportSelector)});
      if (!vp) return null;
      const r = vp.getBoundingClientRect();
      const minX = Math.max(r.left + 24, 90);
      const maxX = Math.min(r.right - 24, window.innerWidth - 40);
      const minY = Math.max(r.top + 40, 70);
      const maxY = Math.min(r.bottom - 24, window.innerHeight - 140);
      for (let y = minY; y < maxY; y += 24) {
        for (let x = minX; x < maxX; x += 24) {
          const hit = document.elementFromPoint(x, y);
          if (hit === vp || (hit && hit.getAttribute && hit.getAttribute('data-diagram-world') === 'true' && vp.contains(hit))) {
            return { x: Math.round(x), y: Math.round(y) };
          }
        }
      }
      return null;
    })()`
  );
  assert(spot, `No empty canvas spot found in ${viewportSelector}`);
  return spot;
}

export async function runStep33DiagramInteractionParity(pageSend, screenshotsDir, appRoot) {
  console.log('\n[E2E Step 33] Testing Page vs Diagram (Editing + Focus) interaction parity (#89)...');

  // ---------------------------------------------------------------------------
  // Setup: one Diagram with 2 Shapes (+Connector), a Text and a Line
  // ---------------------------------------------------------------------------
  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed();
      s.setThemeMode('light');
      const pid = s.addPage('Diagram Interaction Parity E2E');
      s.setActivePage(pid);
      await sleep(150);
      const st = ${STORE}.getState();
      const diagId = st.addNode({
        type: 'diagram',
        position: { x: 140, y: 90 },
        width: 820,
        height: 560,
        locked: false,
        data: { label: 'Parity E2E', title: 'Parity E2E', locked: false },
      });
      const a = st.addDiagramInnerNode(diagId, { type: 'shape', position: { x: 70, y: 70 }, data: { label: 'Alpha', shapeType: 'rounded' } });
      const b = st.addDiagramInnerNode(diagId, { type: 'shape', position: { x: 70, y: 280 }, data: { label: 'Beta', shapeType: 'rounded' } });
      const t = st.addDiagramInnerNode(diagId, { type: 'text', position: { x: 420, y: 70 }, data: { label: 'Note' } });
      const l = st.addDiagramInnerNode(diagId, { type: 'line', position: { x: 420, y: 300 }, data: { label: '' } });
      const e = st.addDiagramInnerEdge(diagId, { source: a, target: b, sourceHandle: 'bottom', targetHandle: 'top' });
      st.setDiagramViewport(diagId, { x: 0, y: 0, zoom: 1 });
      st.setActiveDiagramSelection(null);
      st.setSelectedNodes([]);
      await sleep(250);
      return { diagId, a, b, t, l, e };
    })()`
  );
  assert(ids?.diagId && ids.a && ids.b && ids.t && ids.l && ids.e, 'Failed to seed Diagram parity fixtures', ids);
  const { diagId, a, b, t, l, e: edgeId } = ids;
  const inner = (id) => `[data-testid='diagram-inner-node-${id}']`;
  const pageDiagViewport = `[data-testid='diagram-node-${diagId}'] [data-diagram-viewport='true']`;

  // ---------------------------------------------------------------------------
  // 1. Editing: click selects; 4 corner + 4 edge Resize handles, 4 `+` handles, FAB above
  // ---------------------------------------------------------------------------
  const aRect = await rectOf(pageSend, inner(a));
  assert(aRect, 'Inner shape A not rendered');
  await clickAt(pageSend, aRect.x, aRect.y);
  let doc = await readDoc(pageSend, diagId);
  assert(doc.selection?.nodeIds?.[0] === a, 'Clicking an inner object must select it', doc.selection);

  const handleInfo = await evalExpr(
    pageSend,
    `(() => {
      const node = document.querySelector(${JSON.stringify(inner(a))});
      const resize = node.querySelectorAll("[data-testid^='diagram-inner-resize-']");
      const plus = node.querySelectorAll("[data-testid^='diagram-inner-plus-${a}-']");
      const bar = node.querySelector("[data-testid='node-floating-action-bar']");
      const nr = node.getBoundingClientRect();
      const br = bar?.getBoundingClientRect();
      return { resize: resize.length, plus: plus.length, hasBar: Boolean(bar), barBottom: br?.bottom, nodeTop: nr.top, barTop: br?.top };
    })()`
  );
  assert(handleInfo.resize === 8, 'Inner object must show 4 corner + 4 edge Resize handles', handleInfo);
  assert(handleInfo.plus === 4, 'Inner object must show the 4-edge `+` ConnectorHandles', handleInfo);
  assert(handleInfo.hasBar, 'Floating Action Bar must be visible for the selected inner object', handleInfo);
  assert(handleInfo.barBottom <= handleInfo.nodeTop + 2, 'Floating Action Bar must sit above the selected inner object', handleInfo);
  console.log('  ✓ Editing: 8 Resize handles + 4 `+` handles + Floating Action Bar above the selected object', JSON.stringify(handleInfo));
  await screenshot(pageSend, screenshotsDir, appRoot, '14_diagram_parity_editing_handles_and_fab.png');

  // ---------------------------------------------------------------------------
  // 2. Resize by dragging the SE corner; Line endpoint drag
  // ---------------------------------------------------------------------------
  const wBefore = byId(doc, a).w;
  const hBefore = byId(doc, a).h;
  const se = await rectOf(pageSend, `${inner(a)} [data-testid='diagram-inner-resize-se']`);
  await dragMouse(pageSend, { startX: se.x, startY: se.y, endX: se.x + 60, endY: se.y + 36, steps: 8 });
  await sleep(200);
  doc = await readDoc(pageSend, diagId);
  assert(byId(doc, a).w > wBefore + 20 && byId(doc, a).h > hBefore + 10, 'Dragging the SE handle must enlarge the inner object', {
    before: { w: wBefore, h: hBefore }, after: { w: byId(doc, a).w, h: byId(doc, a).h },
  });

  const lRect = await rectOf(pageSend, inner(l));
  await clickAt(pageSend, lRect.x, lRect.y);
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection?.nodeIds?.[0] === l, 'Clicking the Line must select it', doc.selection);
  const lineWBefore = byId(doc, l).w;
  const endHandle = await rectOf(pageSend, `${inner(l)} [data-testid='diagram-line-handle-end']`);
  assert(endHandle, 'Selected Line must show its endpoint handles');
  await dragMouse(pageSend, { startX: endHandle.x, startY: endHandle.y, endX: endHandle.x + 70, endY: endHandle.y, steps: 8 });
  await sleep(200);
  doc = await readDoc(pageSend, diagId);
  assert(byId(doc, l).w > lineWBefore + 30, 'Dragging a Line endpoint must change its size', { before: lineWBefore, after: byId(doc, l).w });
  console.log('  ✓ Editing: drag-resize (SE) and Line endpoint drag change object size');

  // ---------------------------------------------------------------------------
  // 3. Keyboard acts inside the Diagram and never creates Page objects
  // ---------------------------------------------------------------------------
  const aNow = await rectOf(pageSend, inner(a));
  await clickAt(pageSend, aNow.x, aNow.y);
  doc = await readDoc(pageSend, diagId);
  const pageCountBefore = doc.pageNodeCount;
  const innerCountBefore = doc.nodes.length;

  await press(pageSend, 'Tab');
  doc = await readDoc(pageSend, diagId);
  assert(doc.nodes.length === innerCountBefore + 1 && doc.pageNodeCount === pageCountBefore, 'Tab must add a child inside the Diagram only', {
    inner: doc.nodes.length, page: doc.pageNodeCount,
  });
  const tabChildId = doc.selection.nodeIds[0];
  assert(tabChildId && tabChildId !== a, 'Tab child must be selected', doc.selection);

  await press(pageSend, 'Enter');
  doc = await readDoc(pageSend, diagId);
  assert(doc.nodes.length === innerCountBefore + 2 && doc.pageNodeCount === pageCountBefore, 'Enter on an inner object must add a sibling inside the Diagram, never on the Page', {
    inner: doc.nodes.length, page: doc.pageNodeCount,
  });
  const siblingId = doc.selection.nodeIds[0];

  await typeChar(pageSend, 'x');
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection?.editingItemId === siblingId, 'Typing on a selected inner Shape must start inline editing', doc.selection);
  const editInputOk = await evalExpr(
    pageSend,
    `(() => { const i = document.querySelector("${inner(siblingId)} [data-testid='diagram-inner-label-input']"); return i ? i.value : null; })()`
  );
  assert(editInputOk === 'x', 'Direct type-to-edit must replace the content with the typed character', editInputOk);
  await press(pageSend, 'Escape');
  doc = await readDoc(pageSend, diagId);
  assert(!doc.selection?.editingItemId, 'Escape cancels the inline edit', doc.selection);

  await press(pageSend, 'Space');
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection?.editingItemId === siblingId, 'Space on a selected inner Shape must start inline editing (append)', doc.selection);
  await press(pageSend, 'Escape');

  // Text: Enter edits, insertText + Enter commits
  const tRect = await rectOf(pageSend, inner(t));
  await clickAt(pageSend, tRect.x, tRect.y);
  await press(pageSend, 'Enter');
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection?.editingItemId === t, 'Enter on an inner Text must edit it', doc.selection);
  await pageSend('Input.insertText', { text: 'Hello' });
  await sleep(100);
  await press(pageSend, 'Enter');
  doc = await readDoc(pageSend, diagId);
  assert(byId(doc, t).label.includes('Hello'), 'Edited Text label must be committed', byId(doc, t));
  assert(doc.pageNodeCount === pageCountBefore, 'Inline editing must not create Page objects', doc.pageNodeCount);

  // Delete removes the selected inner object
  const delTarget = (await readDoc(pageSend, diagId)).nodes.find((n) => n.id === tabChildId);
  const delRect = await rectOf(pageSend, inner(tabChildId));
  assert(delTarget && delRect, 'Tab child must be rendered');
  await clickAt(pageSend, delRect.x, delRect.y);
  const countBeforeDelete = (await readDoc(pageSend, diagId)).nodes.length;
  await press(pageSend, 'Delete');
  doc = await readDoc(pageSend, diagId);
  assert(doc.nodes.length === countBeforeDelete - 1 && doc.pageNodeCount === pageCountBefore, 'Delete must remove the inner object only', {
    inner: doc.nodes.length, page: doc.pageNodeCount,
  });
  console.log('  ✓ Editing keyboard: Tab / Enter / type / Space / Delete act inside the Diagram, Page object count unchanged');

  // ---------------------------------------------------------------------------
  // 4. Marquee (left-drag on empty canvas selects fully enclosed objects)
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(diagId)}], nodeIds: [], edgeIds: [], editingItemId: null })`);
  await sleep(100);
  const vpRect = await rectOf(pageSend, pageDiagViewport);
  const aBox = await rectOf(pageSend, inner(a));
  const bBox = await rectOf(pageSend, inner(b));
  const marqueeStart = { x: Math.min(aBox.left, bBox.left) - 22, y: Math.min(aBox.top, bBox.top) - 22 };
  const marqueeEnd = { x: Math.max(aBox.right, bBox.right) + 22, y: Math.max(aBox.bottom, bBox.bottom) + 22 };
  const startHit = await evalExpr(
    pageSend,
    `(() => { const h = document.elementFromPoint(${marqueeStart.x}, ${marqueeStart.y}); return h ? { inner: Boolean(h.closest('[data-diagram-inner-id]')), viewport: Boolean(h.closest("[data-diagram-viewport='true']")) } : null; })()`
  );
  assert(startHit?.viewport && !startHit.inner && marqueeStart.x > vpRect.left && marqueeStart.y > vpRect.top, 'Marquee start must be on empty Diagram canvas', { startHit, marqueeStart, vpRect });
  await dragMouse(pageSend, { startX: marqueeStart.x, startY: marqueeStart.y, endX: marqueeEnd.x, endY: marqueeEnd.y, steps: 10 });
  await sleep(150);
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection.nodeIds.includes(a) && doc.selection.nodeIds.includes(b), 'Left-drag marquee must select the enclosed objects', doc.selection);
  assert(doc.selection.edgeIds.includes(edgeId), 'Marquee selects a Connector when both endpoints are enclosed', doc.selection);
  console.log('  ✓ Editing: left-drag marquee selects enclosed objects and their Connector');

  // ---------------------------------------------------------------------------
  // 5. Double-click a Connector adds an attached text label (as on Page)
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(diagId)}], nodeIds: [], edgeIds: [], editingItemId: null })`);
  await sleep(120);
  const edgePoint = await evalExpr(
    pageSend,
    `(() => {
      const g = document.querySelector("${pageDiagViewport} [data-testid='mindmap-edge-${edgeId}']");
      const p = g && g.querySelector('path');
      if (!p) return null;
      const len = p.getTotalLength();
      const m = p.getScreenCTM();
      for (const f of [0.8, 0.85, 0.7, 0.9]) {
        const pt = p.getPointAtLength(len * f);
        const x = Math.round(pt.x * m.a + pt.y * m.c + m.e);
        const y = Math.round(pt.x * m.b + pt.y * m.d + m.f);
        const hit = document.elementFromPoint(x, y);
        if (hit && hit.closest("[data-testid='mindmap-edge-${edgeId}']")) return { x, y };
      }
      return null;
    })()`
  );
  assert(edgePoint, 'Connector path not rendered inside the Diagram');
  await dblClickAt(pageSend, edgePoint.x, edgePoint.y);
  const labelInput = await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='diagram-edge-label-input']"))`);
  assert(labelInput, 'Double-clicking a Connector must open the attached label editor');
  await pageSend('Input.insertText', { text: 'yes' });
  await sleep(100);
  await press(pageSend, 'Enter');
  doc = await readDoc(pageSend, diagId);
  assert(doc.edges.find((x) => x.id === edgeId)?.label === 'yes', 'Connector label must be committed', doc.edges);
  console.log('  ✓ Editing: double-click Connector adds an attached text label');

  // ---------------------------------------------------------------------------
  // 6. Tool shortcuts create objects identical to Page defaults (incl. Diagram / MindMap / Image)
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `${STORE}.getState().setDiagramViewport(${JSON.stringify(diagId)}, { x: 10, y: 10, zoom: 0.5 })`);
  await sleep(200);
  const created = {};
  const freeSpots = [
    { key: 'r', type: 'shape', dx: 0.62, dy: 0.12 },
    { key: 't', type: 'text', dx: 0.78, dy: 0.12 },
    { key: 'i', type: 'image', dx: 0.62, dy: 0.5 },
    { key: 'l', type: 'line', dx: 0.78, dy: 0.5 },
    { key: 'f', type: 'frame', dx: 0.62, dy: 0.78 },
  ];
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(diagId)}], nodeIds: [${JSON.stringify(a)}], edgeIds: [], editingItemId: null })`);
  for (const spot of freeSpots) {
    await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(diagId)}], nodeIds: [], edgeIds: [], editingItemId: null })`);
    await typeChar(pageSend, spot.key);
    doc = await readDoc(pageSend, diagId);
    assert(doc.toolMode === { r: 'shape', t: 'text', i: 'image', l: 'line', f: 'frame' }[spot.key], `Tool shortcut ${spot.key} must select its tool`, doc.toolMode);
    const before = new Set(doc.nodes.map((n) => n.id));
    const at = await findEmptySpot(pageSend, pageDiagViewport);
    await clickAt(pageSend, at.x, at.y);
    doc = await readDoc(pageSend, diagId);
    const made = doc.nodes.filter((n) => !before.has(n.id));
    assert(made.length === 1 && made[0].type === spot.type, `Tool ${spot.key} click must create exactly one ${spot.type}`, made);
    created[spot.type] = made[0];
  }
  assert(created.shape.w === 160 && created.shape.h === 60 && created.shape.label === 'New Node' && created.shape.data.backgroundColor === '#ffffff' && created.shape.data.shapeType === 'rounded', 'Inner Shape must equal the Page Shape defaults', created.shape);
  assert(created.text.w === 160 && created.text.h === 40 && created.text.label === 'Text Note', 'Inner Text must equal the Page Text defaults', created.text);
  assert(created.image.w === 240 && created.image.h === 180, 'Inner Image must equal the Page Image defaults', created.image);
  assert(created.line.w === 160 && created.line.h === 32, 'Inner Line must equal the Page Line defaults', created.line);
  assert(created.frame.w === 400 && created.frame.h === 300 && created.frame.label === 'New Frame', 'Inner Frame must equal the Page Frame defaults', created.frame);

  // Nested Diagram + MindMap (own interaction layer) rendered as the real containers
  for (const spot of [
    { key: 'd', type: 'diagram', dx: 0.45, dy: 0.62 },
    { key: 'm', type: 'mindmap', dx: 0.22, dy: 0.62 },
  ]) {
    await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(diagId)}], nodeIds: [], edgeIds: [], editingItemId: null })`);
    await typeChar(pageSend, spot.key);
    const before = new Set((await readDoc(pageSend, diagId)).nodes.map((n) => n.id));
    const at = await findEmptySpot(pageSend, pageDiagViewport);
    await clickAt(pageSend, at.x, at.y);
    doc = await readDoc(pageSend, diagId);
    const made = doc.nodes.filter((n) => !before.has(n.id));
    assert(made.length === 1 && made[0].type === spot.type, `Tool ${spot.key} must create a nested ${spot.type}`, made);
    created[spot.type] = made[0];
  }
  assert(created.diagram.hasDiagram && created.diagram.w === 520 && created.diagram.h === 340, 'Nested Diagram must equal the Page Diagram defaults', created.diagram);
  assert(created.mindmap.hasMindmap && created.mindmap.w === 520 && created.mindmap.h === 340, 'Nested MindMap must equal the Page MindMap defaults', created.mindmap);
  const nestedDom = await evalExpr(
    pageSend,
    `(() => ({
      diagramContainer: Boolean(document.querySelector("${inner(created.diagram.id)} [data-diagram-container='true']")),
      diagramHeader: Boolean(document.querySelector("${inner(created.diagram.id)} .diagram-drag-handle")),
      mindmapWorld: Boolean(document.querySelector("${inner(created.mindmap.id)} [data-mindmap-world='true']")),
    }))()`
  );
  assert(nestedDom.diagramContainer && nestedDom.diagramHeader && nestedDom.mindmapWorld, 'Nested Diagram / MindMap must render as the real containers', nestedDom);
  assert((await readDoc(pageSend, diagId)).pageNodeCount === pageCountBefore, 'Creating inner objects must not create Page objects');
  console.log('  ✓ Editing: tool shortcuts create Shape/Text/Image/Line/Frame/Diagram/MindMap with Page defaults; nested containers render for real');
  await screenshot(pageSend, screenshotsDir, appRoot, '15_diagram_parity_created_objects.png');

  // MindMap hosted in the Diagram keeps its own layer: Tab on its root adds a MindMap node
  const mmTab = await evalExpr(
    pageSend,
    `(async () => {
      const s = ${STORE}.getState();
      const mm = s.nodes[${JSON.stringify(diagId)}].data.diagram.nodes.find((n) => n.id === ${JSON.stringify(created.mindmap.id)});
      const root = mm.data.mindmap.mainRootId;
      const before = mm.data.mindmap.nodes.length;
      s.setActiveMindMapSelection({ mindmapPath: [${JSON.stringify(diagId)}, mm.id], nodeIds: [root], edgeIds: [], summaryIds: [], boundaryIds: [], editingItemId: null, editingInitialValue: null });
      return { before, pageCount: Object.keys(${STORE}.getState().nodes).length };
    })()`
  );
  await press(pageSend, 'Tab');
  const mmAfter = await evalExpr(
    pageSend,
    `(() => {
      const s = ${STORE}.getState();
      const mm = s.nodes[${JSON.stringify(diagId)}].data.diagram.nodes.find((n) => n.id === ${JSON.stringify(created.mindmap.id)});
      return { count: mm.data.mindmap.nodes.length, pageCount: Object.keys(s.nodes).length };
    })()`
  );
  assert(mmAfter.count === mmTab.before + 1 && mmAfter.pageCount === mmTab.pageCount, 'Tab inside a Diagram-hosted MindMap uses the MindMap layer', { mmTab, mmAfter });
  await evalExpr(pageSend, `${STORE}.getState().setActiveMindMapSelection(null)`);

  // Reset the scene to the original objects so the Focus checks have clear canvas
  await evalExpr(
    pageSend,
    `(() => {
      const s = ${STORE}.getState();
      const keep = new Set(${JSON.stringify([a, b, t, l])});
      const extra = s.nodes[${JSON.stringify(diagId)}].data.diagram.nodes.filter((n) => !keep.has(n.id)).map((n) => n.id);
      s.deleteDiagramSelection(${JSON.stringify(diagId)}, { nodeIds: extra });
      s.setDiagramViewport(${JSON.stringify(diagId)}, { x: 0, y: 0, zoom: 1 });
      s.setActiveDiagramSelection(null);
    })()`
  );
  await sleep(250);

  // ---------------------------------------------------------------------------
  // 7. Page: Enter on a selected Diagram enters Focus (no Page object created)
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.setActiveDiagramSelection(null); s.setSelectedNodes([${JSON.stringify(diagId)}]); s.setToolMode('select'); })()`);
  await sleep(150);
  const pageCountPreEnter = (await readDoc(pageSend, diagId)).pageNodeCount;
  await press(pageSend, 'Enter');
  doc = await readDoc(pageSend, diagId);
  assert(doc.focusedDiagramId === null, 'A single Enter on a Page-selected Diagram must not enter Focus (Enter x2, like MindMap)', doc.focusedDiagramId);
  await press(pageSend, 'Enter');
  await sleep(250);
  doc = await readDoc(pageSend, diagId);
  assert(doc.focusedDiagramId === diagId, 'Enter x2 on a Page-selected Diagram must enter Focus', doc.focusedDiagramId);
  assert(doc.pageNodeCount === pageCountPreEnter, 'Enter on a Page-selected Diagram must not create a Page object', doc.pageNodeCount);
  console.log('  ✓ Page: Enter x2 on a selected Diagram enters Focus (no Page object created)');

  // ---------------------------------------------------------------------------
  // 8. Focus: FAB, marquee, tool shortcuts, Connector adjustment
  // ---------------------------------------------------------------------------
  const focusVp = `[data-testid='focus-diagram-modal'] [data-diagram-viewport='true']`;
  const focusInner = (id) => `[data-testid='focus-diagram-modal'] ${inner(id)}`;
  await sleep(300);
  const fvp = await rectOf(pageSend, focusVp);
  assert(fvp, 'Focus viewport not rendered');
  // Fit so everything is visible
  await evalExpr(pageSend, `document.querySelector("[data-testid='focus-diagram-fit']")?.click()`);
  await sleep(300);

  const fa = await rectOf(pageSend, focusInner(a));
  assert(fa, 'Inner object A must render in Focus');
  await clickAt(pageSend, fa.x, fa.y);
  const focusFab = await evalExpr(
    pageSend,
    `(() => {
      const node = document.querySelector(${JSON.stringify(focusInner(a))});
      const bar = node?.querySelector("[data-testid='node-floating-action-bar']");
      const nr = node?.getBoundingClientRect(); const br = bar?.getBoundingClientRect();
      return { hasBar: Boolean(bar), above: br ? br.bottom <= nr.top + 2 || br.top >= nr.bottom - 2 : false, handles: node?.querySelectorAll("[data-testid^='diagram-inner-resize-']").length };
    })()`
  );
  assert(focusFab.hasBar && focusFab.above && focusFab.handles === 8, 'Focus must show the Floating Action Bar and handles for the selected inner object', { focusFab, bars: await evalExpr(pageSend, `Array.from(document.querySelectorAll("[data-testid='node-floating-action-bar'],[data-testid^='diagram-inner-floating-bar']")).map((b) => (b.closest('[data-testid=\"focus-diagram-modal\"]') ? 'focus' : 'page') + ':' + b.getAttribute('data-testid') + ':' + (b.closest('[data-diagram-inner-id]')?.getAttribute('data-diagram-inner-id')))`), a, sel: (await readDoc(pageSend, diagId)).selection, fa, hit: await evalExpr(pageSend, `(() => { const h = document.elementFromPoint(${fa.x}, ${fa.y}); return h ? h.tagName + ':' + (h.getAttribute('data-testid') || h.className) : null; })()`) });
  await screenshot(pageSend, screenshotsDir, appRoot, '16_diagram_parity_focus_fab.png');

  // Focus marquee
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(diagId)}], nodeIds: [], edgeIds: [], editingItemId: null })`);
  await sleep(100);
  const fvp2 = await rectOf(pageSend, focusVp);
  const fAll = await evalExpr(
    pageSend,
    `(() => {
      const ids = ${JSON.stringify([a, b])};
      const rs = ids.map((id) => document.querySelector(${JSON.stringify(`[data-testid='focus-diagram-modal'] `)} + "[data-testid='diagram-inner-node-" + id + "']").getBoundingClientRect());
      return { left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), right: Math.max(...rs.map((r) => r.right)), bottom: Math.max(...rs.map((r) => r.bottom)) };
    })()`
  );
  const fStart = { x: Math.max(fvp2.left + 4, fAll.left - 20), y: Math.max(fvp2.top + 4, fAll.top - 20) };
  await dragMouse(pageSend, { startX: fStart.x, startY: fStart.y, endX: fAll.right + 20, endY: fAll.bottom + 20, steps: 10 });
  await sleep(150);
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection.nodeIds.includes(a) && doc.selection.nodeIds.includes(b), 'Focus: left-drag marquee must select enclosed objects', { sel: doc.selection, fStart, fAll });
  console.log('  ✓ Focus: Floating Action Bar visible, handles present, left-drag marquee selects');

  // Focus tool shortcuts
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(diagId)}], nodeIds: [], edgeIds: [], editingItemId: null })`);
  await typeChar(pageSend, 'r');
  doc = await readDoc(pageSend, diagId);
  assert(doc.toolMode === 'shape', 'Focus: R must select the Shape tool', doc.toolMode);
  const beforeFocusCreate = new Set(doc.nodes.map((n) => n.id));
  const focusAt = await findEmptySpot(pageSend, focusVp);
  await clickAt(pageSend, focusAt.x, focusAt.y);
  doc = await readDoc(pageSend, diagId);
  const focusMade = doc.nodes.filter((n) => !beforeFocusCreate.has(n.id));
  assert(focusMade.length === 1 && focusMade[0].type === 'shape' && focusMade[0].w === 160 && focusMade[0].h === 60, 'Focus: tool click must create a Page-default Shape', focusMade);
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(diagId)}], nodeIds: [], edgeIds: [], editingItemId: null })`);
  await typeChar(pageSend, 'c');
  doc = await readDoc(pageSend, diagId);
  assert(doc.toolMode === 'connect', 'Focus: C must select the Connector tool', doc.toolMode);
  await typeChar(pageSend, 'v');
  doc = await readDoc(pageSend, diagId);
  assert(doc.toolMode === 'select', 'Focus: V must return to the Select tool', doc.toolMode);
  console.log('  ✓ Focus: tool shortcuts select tools and create Page-default objects');

  // Focus Connector adjustment (drag a control handle of the selected Connector)
  const eg = await evalExpr(
    pageSend,
    `(() => {
      const g = document.querySelector("[data-testid='focus-diagram-modal'] [data-testid='mindmap-edge-${edgeId}']");
      const p = g && g.querySelector('path');
      if (!p) return null;
      const len = p.getTotalLength();
      const m = p.getScreenCTM();
      for (const f of [0.15, 0.2, 0.8, 0.85, 0.25, 0.75]) {
        const pt = p.getPointAtLength(len * f);
        const x = Math.round(pt.x * m.a + pt.y * m.c + m.e);
        const y = Math.round(pt.x * m.b + pt.y * m.d + m.f);
        const hit = document.elementFromPoint(x, y);
        if (hit && hit.tagName === 'path' && hit.closest("[data-testid='mindmap-edge-${edgeId}']")) return { x, y };
      }
      return null;
    })()`
  );
  assert(eg, 'Connector not rendered in Focus');
  await evalExpr(pageSend, `(() => { window.__dbg = []; for (const t of ['mousedown','click']) document.addEventListener(t, (ev) => window.__dbg.push(t + ':' + (ev.target?.tagName || '') + ':' + (ev.target?.getAttribute?.('data-testid') || '') + ':' + (ev.target?.closest?.("[data-testid='focus-diagram-modal']") ? 'focus' : 'page')), true); })()`);
  await clickAt(pageSend, eg.x, eg.y);
  doc = await readDoc(pageSend, diagId);
  assert(doc.selection.edgeIds.includes(edgeId), 'Focus: clicking a Connector must select it', { sel: doc.selection, eg, dbg: await evalExpr(pageSend, 'window.__dbg') });
  const handle = await evalExpr(
    pageSend,
    `(() => {
      const root = document.querySelector("[data-testid='focus-diagram-modal']");
      const h = root.querySelector("[data-testid^='mindmap-edge-step-handle-${edgeId}'], [data-testid^='mindmap-edge-bezier-c1-${edgeId}'], [data-testid^='mindmap-edge-waypoint-add-${edgeId}']");
      if (!h) return null;
      const r = h.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), id: h.getAttribute('data-testid') };
    })()`
  );
  assert(handle, 'Focus: a selected Connector must show its adjustment handles');
  await dragMouse(pageSend, { startX: handle.x, startY: handle.y, endX: handle.x + 40, endY: handle.y + 24, steps: 8 });
  await sleep(200);
  doc = await readDoc(pageSend, diagId);
  assert(doc.edges.find((x) => x.id === edgeId)?.geometry, 'Focus: dragging a Connector handle must persist adjusted geometry', doc.edges);
  const focusEdgeBar = await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='focus-diagram-modal'] [data-testid='edge-floating-action-bar']"))`);
  assert(focusEdgeBar, 'Focus: a selected Connector must show the Connector Floating Action Bar');
  console.log('  ✓ Focus: Connector adjustment handles + Connector action bar work', JSON.stringify(handle));

  await press(pageSend, 'Escape');
  doc = await readDoc(pageSend, diagId);
  assert(doc.focusedDiagramId === diagId, 'A single Escape must not leave Focus (Esc x2, like MindMap)', doc.focusedDiagramId);
  await press(pageSend, 'Escape');
  await sleep(250);
  doc = await readDoc(pageSend, diagId);
  assert(doc.focusedDiagramId === null, 'Escape x2 leaves Focus', doc.focusedDiagramId);

  // ---------------------------------------------------------------------------
  // 9. #89 follow-ups in the real browser: MindMap hosted in a Diagram (rename + Focus) and
  //    dragging objects into a Frame inside a Diagram
  // ---------------------------------------------------------------------------
  const ids2 = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.setActiveDiagramSelection(null);
      s.setSelectedNodes([]);
      s.setToolMode('select');
      s.deleteDiagramSelection(${JSON.stringify(diagId)}, { nodeIds: ${JSON.stringify([a, b, t, l])} });
      const st = ${STORE}.getState();
      const mm = st.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'mindmap', position: { x: 30, y: 20 }, width: 360, height: 240, data: { title: 'Hosted Map', label: 'Hosted Map' } });
      const fr = st.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'frame', position: { x: 400, y: 260 }, width: 340, height: 220, data: { label: 'Zone', title: 'Zone' } });
      const sh = st.addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'shape', position: { x: 470, y: 40 }, data: { label: 'Mover', shapeType: 'rounded' } });
      st.setDiagramViewport(${JSON.stringify(diagId)}, { x: 0, y: 0, zoom: 1 });
      await sleep(300);
      return { mm, fr, sh };
    })()`
  );
  assert(ids2?.mm && ids2.fr && ids2.sh, 'Failed to seed #89 follow-up fixtures', ids2);
  const { mm: mmId, fr: frameId, sh: moverId } = ids2;
  const mmTitleOf = () =>
    evalExpr(
      pageSend,
      `(() => { const n = ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.nodes.find((x) => x.id === ${JSON.stringify(mmId)}); return { title: n.data.title, label: n.data.label }; })()`
    );

  // 9a. Rename a MindMap hosted in a Diagram: double-click its title, type, Enter
  const titleRect = await rectOf(pageSend, `[data-testid='mindmap-title-${mmId}']`);
  assert(titleRect, 'Hosted MindMap title must render');
  await dblClickAt(pageSend, titleRect.x, titleRect.y);
  await sleep(150);
  const titleInput = await evalExpr(pageSend, `Boolean(document.querySelector("[data-testid='mindmap-title-input-${mmId}']"))`);
  assert(titleInput, 'Double-clicking the hosted MindMap title must open the title editor');
  await pageSend('Input.insertText', { text: 'Renamed In Diagram' });
  await press(pageSend, 'Enter');
  await sleep(200);
  const renamed = await mmTitleOf();
  assert(renamed.title === 'Renamed In Diagram' && renamed.label === 'Renamed In Diagram', 'Hosted MindMap rename must be saved in the Diagram document', renamed);
  const renamedDom = await evalExpr(pageSend, `document.querySelector("[data-testid='mindmap-title-${mmId}']")?.textContent`);
  assert(renamedDom === 'Renamed In Diagram', 'Hosted MindMap title must show the new name', renamedDom);
  console.log('  ✓ Diagram-hosted MindMap: double-click title renames it');

  // 9b. Enter Focus on a MindMap hosted in a Diagram (Editing): select the MindMap, Enter twice
  const mmHeader = await rectOf(pageSend, `[data-testid='mindmap-header-${mmId}']`);
  await clickAt(pageSend, mmHeader.left + 120, mmHeader.y);
  await sleep(120);
  await press(pageSend, 'Enter');
  await press(pageSend, 'Enter');
  await sleep(300);
  const focusState = await evalExpr(
    pageSend,
    `(() => {
      const s = ${STORE}.getState();
      const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
      const r = modal?.getBoundingClientRect();
      const hit = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      return { id: s.focusedMindMapId, path: s.focusedMindMapPath, modal: Boolean(modal), topmost: Boolean(modal && hit && modal.contains(hit)) };
    })()`
  );
  assert(focusState.id === mmId && focusState.path.join('::') === `${diagId}::${mmId}` && focusState.modal && focusState.topmost, 'Double Enter on a Diagram-hosted MindMap must open its Focus on top', focusState);
  await evalExpr(pageSend, `document.querySelector("[data-testid='mindmap-focus-exit']")?.click()`);
  await sleep(250);
  assert((await evalExpr(pageSend, `${STORE}.getState().focusedMindMapId`)) === null, 'Exiting MindMap Focus must clear it');
  console.log('  ✓ Diagram-hosted MindMap: Enter x2 opens MindMap Focus on top (Editing)');

  // 9c. Drag a Shape into the Frame, then back out (real mouse)
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection(null)`);
  await sleep(100);
  const moverRect = await rectOf(pageSend, inner(moverId));
  const frameRect = await rectOf(pageSend, inner(frameId));
  assert(moverRect && frameRect, 'Mover Shape and Frame must render');
  const intoFrame = { x: frameRect.left + 170, y: frameRect.top + 130 };
  await dragMouse(pageSend, { startX: moverRect.x, startY: moverRect.y, endX: intoFrame.x, endY: intoFrame.y, steps: 12 });
  await sleep(250);
  const captured = await evalExpr(
    pageSend,
    `(() => {
      const d = ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram;
      const sh = d.nodes.find((n) => n.id === ${JSON.stringify(moverId)});
      const fr = d.nodes.find((n) => n.id === ${JSON.stringify(frameId)});
      const shEl = document.querySelector("[data-testid='diagram-inner-node-${moverId}']").getBoundingClientRect();
      const frEl = document.querySelector("[data-testid='diagram-inner-node-${frameId}']").getBoundingClientRect();
      return { parentId: sh.parentId, relX: sh.position.x, relY: sh.position.y, z: sh.zIndex, frameZ: fr.zIndex ?? 0,
               inside: shEl.left >= frEl.left - 1 && shEl.right <= frEl.right + 1 && shEl.top >= frEl.top - 1 && shEl.bottom <= frEl.bottom + 1 };
    })()`
  );
  assert(captured.parentId === frameId && captured.inside && captured.z > captured.frameZ, 'Dragging a Shape into a Diagram Frame must capture it (parentId, rendered inside, above the Frame)', captured);
  assert(captured.relX < 340 && captured.relY < 220, 'Captured Shape stores a Frame-relative position', captured);

  // The Frame carries its captured object
  const shBefore = await rectOf(pageSend, inner(moverId));
  const frNow = await rectOf(pageSend, inner(frameId));
  // Like the Page Frame, only the title bar moves it (the body is click-through, #97)
  await dragMouse(pageSend, { startX: frNow.left + 60, startY: frNow.top + 28, endX: frNow.left + 60 - 60, endY: frNow.top + 28, steps: 8 });
  await sleep(250);
  const shAfter = await rectOf(pageSend, inner(moverId));
  assert(Math.abs(shAfter.left - (shBefore.left - 60)) <= 6, 'Moving the Frame must carry its captured Shape', { shBefore, shAfter });

  // Drag it back out onto the empty canvas releases it
  const shNow = await rectOf(pageSend, inner(moverId));
  await dragMouse(pageSend, { startX: shNow.x, startY: shNow.y, endX: shNow.x - 90, endY: shNow.y - 240, steps: 12 });
  await sleep(250);
  const released = await evalExpr(
    pageSend,
    `(() => { const sh = ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram.nodes.find((n) => n.id === ${JSON.stringify(moverId)}); return { parentId: sh.parentId ?? null }; })()`
  );
  assert(released.parentId === null, 'Dragging a captured Shape out of the Frame must release it', released);
  console.log('  ✓ Diagram Frame: drag-in captures, Frame carries content, drag-out releases');
  await screenshot(pageSend, screenshotsDir, appRoot, '17_diagram_followup_frame_and_hosted_mindmap.png');

  // 9d. Enter Focus on a MindMap hosted in a Diagram while the Diagram is in Focus
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.setActiveDiagramSelection(null); s.setSelectedNodes([${JSON.stringify(diagId)}]); })()`);
  await sleep(120);
  await press(pageSend, 'Enter');
  await press(pageSend, 'Enter');
  await sleep(350);
  assert((await evalExpr(pageSend, `${STORE}.getState().focusedDiagramId`)) === diagId, 'Enter x2 on the Diagram must open its Focus');
  await evalExpr(pageSend, `document.querySelector("[data-testid='focus-diagram-fit']")?.click()`);
  await sleep(300);
  const fmmHeader = await rectOf(pageSend, `[data-testid='focus-diagram-modal'] [data-testid='mindmap-header-${mmId}']`);
  assert(fmmHeader, 'Hosted MindMap must render in the Diagram Focus');
  await clickAt(pageSend, fmmHeader.left + 120, fmmHeader.y);
  await sleep(120);
  await press(pageSend, 'Enter');
  await press(pageSend, 'Enter');
  await sleep(300);
  const focusInFocus = await evalExpr(
    pageSend,
    `(() => {
      const s = ${STORE}.getState();
      const modal = document.querySelector("[data-testid='mindmap-focus-modal']");
      const r = modal?.getBoundingClientRect();
      const hit = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      return { id: s.focusedMindMapId, diagramFocus: s.focusedDiagramId, modal: Boolean(modal), topmost: Boolean(modal && hit && modal.contains(hit)) };
    })()`
  );
  assert(focusInFocus.id === mmId && focusInFocus.diagramFocus === diagId && focusInFocus.modal && focusInFocus.topmost, 'Inside a Focused Diagram, Enter x2 on a hosted MindMap must open its Focus above the Diagram Focus', focusInFocus);
  await screenshot(pageSend, screenshotsDir, appRoot, '18_diagram_focus_hosted_mindmap_focus.png');
  await evalExpr(pageSend, `document.querySelector("[data-testid='mindmap-focus-exit']")?.click()`);
  await sleep(250);
  assert((await evalExpr(pageSend, `${STORE}.getState().focusedDiagramId`)) === diagId, 'Leaving MindMap Focus returns to the Diagram Focus');
  await press(pageSend, 'Escape');
  await press(pageSend, 'Escape');
  await sleep(250);
  assert((await evalExpr(pageSend, `${STORE}.getState().focusedDiagramId`)) === null, 'Escape x2 leaves the Diagram Focus');
  console.log('  ✓ Diagram-hosted MindMap: Focus opens above the Diagram Focus too');

  console.log('  ✓ Diagram interaction parity (Editing + Focus vs Page) verified in real browser');
}
