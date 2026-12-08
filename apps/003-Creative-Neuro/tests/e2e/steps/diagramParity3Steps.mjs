/**
 * Creative-Neuro Real-Browser Chrome CDP E2E: Diagram parity round 3 (#89, Spec #81, PR #88)
 *
 * Real mouse / keyboard events in headless Chrome for:
 *  1. Image Caption inside a Diagram (inline edit, style controls, SVG export through the real Export modal)
 *  2. Frame outline resize captures / releases objects inside a Diagram
 *  3. Connector connect-time live preview (follows the Connector type, snaps to the target)
 *  4. Multi-select bounding outline + Logical Group (Cmd+G, hover preview, click selects the group,
 *     dblclick in-group editing + Esc, group style in the Floating Action Bar)
 *  5. Frame Fold (recursive hide, inner Frame fold state preserved)
 *  6. Nested Diagram Focus (Enter x2 on a Diagram inside a Diagram, breadcrumb, nested Esc x2)
 *  7. One global last-used tool shared by Page and Diagram (double-click spawn)
 *  8. Page: Enter x2 enters Focus, Focus: Esc x2 exits (an Esc that cancels connect mode does not count)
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
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
};

async function press(pageSend, name, extra = {}) {
  await dispatchKey(pageSend, { ...KEYS[name], ...extra });
  await sleep(140);
}

/** A tool shortcut / letter key (text triggers the keypress path like a real keyboard). */
async function typeKey(pageSend, ch, modifiers = 0) {
  await dispatchKey(pageSend, {
    key: ch,
    code: `Key${ch.toUpperCase()}`,
    keyCode: ch.toUpperCase().charCodeAt(0),
    modifiers,
    ...(modifiers ? {} : { text: ch }),
  });
  await sleep(160);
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

const state = (pageSend, expr) => evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); return ${expr}; })()`);

async function mouse(pageSend, type, x, y, extra = {}) {
  await pageSend('Input.dispatchMouseEvent', {
    type,
    x: Math.round(x),
    y: Math.round(y),
    button: type === 'mouseMoved' && !extra.buttons ? 'none' : 'left',
    buttons: 0,
    ...extra,
  });
}

export async function runStep35DiagramParityRound3(pageSend, screenshotsDir, appRoot, downloadDir) {
  console.log('\n[E2E Step 35] Testing Diagram parity round 3 (#89): Caption, Frame resize/fold, connect preview, groups, nested Focus, Enter/Esc x2, last-used tool...');

  // ---------------------------------------------------------------------------
  // Setup
  // ---------------------------------------------------------------------------
  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed();
      s.setThemeMode('light');
      const pid = s.addPage('Diagram Parity Round 3 E2E');
      s.setActivePage(pid);
      await sleep(150);
      const st = ${STORE}.getState();
      // Place the Diagram so it is fully on screen at the CURRENT canvas viewport (not changing it)
      const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\)\\s*scale\\(([-\\d.]+)\\)/.exec(document.querySelector('.react-flow__viewport')?.style.transform || '');
      const vtx = m ? parseFloat(m[1]) : 0;
      const vty = m ? parseFloat(m[2]) : 0;
      const vsc = m ? parseFloat(m[3]) : 1;
      const d = st.addNode({
        type: 'diagram',
        position: { x: Math.round((190 - vtx) / vsc), y: Math.round((90 - vty) / vsc) },
        width: 860,
        height: 600,
        locked: false,
        data: { label: 'Round3', title: 'Round3', locked: false },
      });
      const add = (input) => ${STORE}.getState().addDiagramInnerNode(d, input);
      const frame = add({ type: 'frame', position: { x: 30, y: 30 }, width: 280, height: 200, data: { label: 'Frame F', title: 'Frame F' } });
      const shapeS = add({ type: 'shape', position: { x: 400, y: 70 }, width: 140, height: 56, data: { label: 'S', shapeType: 'rounded' } });
      const a = add({ type: 'shape', position: { x: 60, y: 330 }, width: 140, height: 56, data: { label: 'A', shapeType: 'rounded' } });
      const b = add({ type: 'shape', position: { x: 330, y: 330 }, width: 140, height: 56, data: { label: 'B', shapeType: 'rounded' } });
      const img = add({
        type: 'image',
        position: { x: 700, y: 110 },
        width: 150,
        height: 100,
        data: { label: 'Pic', src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' },
      });
      const outer = add({ type: 'frame', position: { x: 560, y: 260 }, width: 300, height: 260, data: { label: 'Outer', title: 'Outer' } });
      const innerFrame = add({ type: 'frame', parentId: outer, position: { x: 20, y: 60 }, width: 180, height: 140, data: { label: 'Inner', title: 'Inner' } });
      const leaf = add({ type: 'shape', parentId: innerFrame, position: { x: 20, y: 60 }, width: 100, height: 40, data: { label: 'Leaf', shapeType: 'rounded' } });
      const nested = add({ type: 'diagram', position: { x: 60, y: 440 }, width: 360, height: 150, data: { label: 'Nested N', title: 'Nested N' } });
      ${STORE}.getState().setDiagramViewport(d, { x: 0, y: 0, zoom: 1 });
      ${STORE}.getState().setActiveDiagramSelection(null);
      ${STORE}.getState().setSelectedNodes([]);
      ${STORE}.getState().setToolMode('select');
      await sleep(300);
      return { d, frame, shapeS, a, b, img, outer, innerFrame, leaf, nested };
    })()`
  );
  assert(ids?.d && ids.frame && ids.shapeS && ids.a && ids.b && ids.img && ids.outer && ids.innerFrame && ids.leaf && ids.nested, 'Failed to seed round-3 fixtures', ids);
  const { d, frame, shapeS, a, b, img, outer, innerFrame, leaf, nested } = ids;
  const inner = (id) => `[data-testid='diagram-inner-node-${id}']`;
  const doc = () =>
    evalExpr(
      pageSend,
      `(() => {
        const s = ${STORE}.getState();
        const dd = s.nodes[${JSON.stringify(d)}].data.diagram;
        return { nodes: dd.nodes.map((n) => ({ id: n.id, type: n.type, x: n.position.x, y: n.position.y, w: n.width, h: n.height, parentId: n.parentId, hidden: Boolean(n.hidden), collapsed: Boolean(n.data?.collapsed), groupId: n.groupId, caption: n.data?.caption, captionPosition: n.data?.captionPosition })),
                 edges: dd.edges.map((e) => ({ id: e.id, source: e.source, target: e.target })), groupStyles: dd.groupStyles || {},
                 selection: s.activeDiagramSelection && { nodeIds: s.activeDiagramSelection.nodeIds, editingGroupId: s.activeDiagramSelection.editingGroupId || null },
                 pageNodeCount: Object.keys(s.nodes).length };
      })()`
    );
  const nodeOf = (dc, id) => dc.nodes.find((n) => n.id === id);

  // ---------------------------------------------------------------------------
  // 2. Frame outline resize captures / releases objects (real mouse drag on the SE handle)
  // ---------------------------------------------------------------------------
  const frameTitle = await rectOf(pageSend, `${inner(frame)} [data-testid='diagram-inner-frame-${frame}'] span`);
  assert(frameTitle, 'Frame header not rendered');
  await clickAt(pageSend, frameTitle.x, frameTitle.y);
  let dc = await doc();
  assert(dc.selection?.nodeIds?.[0] === frame, 'Clicking the Frame header must select the Frame', dc.selection);
  assert(!nodeOf(dc, shapeS).parentId, 'Shape S starts outside the Frame');
  const se = await rectOf(pageSend, `${inner(frame)} [data-testid='diagram-inner-resize-se']`);
  await dragMouse(pageSend, { startX: se.x, startY: se.y, endX: se.x + 200, endY: se.y, steps: 10 });
  await sleep(250);
  dc = await doc();
  assert(nodeOf(dc, frame).w >= 480, 'Dragging the Frame SE handle must enlarge the Frame', nodeOf(dc, frame));
  assert(nodeOf(dc, shapeS).parentId === frame, 'Enlarging the Frame outline over Shape S must capture it', nodeOf(dc, shapeS));
  const se2 = await rectOf(pageSend, `${inner(frame)} [data-testid='diagram-inner-resize-se']`);
  await dragMouse(pageSend, { startX: se2.x, startY: se2.y, endX: se2.x - 200, endY: se2.y, steps: 10 });
  await sleep(250);
  dc = await doc();
  assert(!nodeOf(dc, shapeS).parentId, 'Shrinking the Frame outline must release Shape S', { s: nodeOf(dc, shapeS), f: nodeOf(dc, frame), se2 });
  console.log('  ✓ Diagram Frame: enlarging the outline captures, shrinking releases (real mouse drag)');

  // ---------------------------------------------------------------------------
  // 5. Frame Fold: recursive hide, inner Frame fold state preserved
  // ---------------------------------------------------------------------------
  const innerToggle = await rectOf(pageSend, `[data-testid='diagram-frame-fold-${innerFrame}']`);
  assert(innerToggle, 'Inner Frame must show its Fold toggle');
  await clickAt(pageSend, innerToggle.x, innerToggle.y);
  await sleep(200);
  dc = await doc();
  assert(nodeOf(dc, innerFrame).collapsed && nodeOf(dc, leaf).hidden, 'Folding the inner Frame hides its content', { f: nodeOf(dc, innerFrame), l: nodeOf(dc, leaf) });
  assert(!(await rectOf(pageSend, inner(leaf))), 'A hidden object must not be rendered');
  const outerToggle = await rectOf(pageSend, `[data-testid='diagram-frame-fold-${outer}']`);
  const outerHit = await evalExpr(pageSend, `(() => { const e = document.elementFromPoint(${outerToggle.x}, ${outerToggle.y}); return e && (e.getAttribute('data-testid') || e.tagName + '.' + e.className); })()`);
  await clickAt(pageSend, outerToggle.x, outerToggle.y);
  await sleep(200);
  dc = await doc();
  assert(nodeOf(dc, outer).collapsed && nodeOf(dc, outer).w === 180 && nodeOf(dc, innerFrame).hidden, 'Folding the outer Frame collapses it and hides the inner Frame', { outer: nodeOf(dc, outer), outerToggle, outerHit });
  await screenshot(pageSend, screenshotsDir, appRoot, '19_diagram_parity3_frame_fold.png');
  const outerToggle2 = await rectOf(pageSend, `[data-testid='diagram-frame-fold-${outer}']`);
  await clickAt(pageSend, outerToggle2.x, outerToggle2.y);
  await sleep(200);
  dc = await doc();
  assert(!nodeOf(dc, outer).collapsed && nodeOf(dc, outer).w === 300, 'Unfolding restores the outer Frame', nodeOf(dc, outer));
  assert(!nodeOf(dc, innerFrame).hidden && nodeOf(dc, innerFrame).collapsed && nodeOf(dc, leaf).hidden, 'Unfolding the outer Frame keeps the inner Frame folded (its fold state is preserved)', { f: nodeOf(dc, innerFrame), l: nodeOf(dc, leaf) });
  const innerToggle2 = await rectOf(pageSend, `[data-testid='diagram-frame-fold-${innerFrame}']`);
  await clickAt(pageSend, innerToggle2.x, innerToggle2.y);
  await sleep(200);
  dc = await doc();
  assert(!nodeOf(dc, leaf).hidden, 'Unfolding the inner Frame shows its content again');
  console.log('  ✓ Diagram Frame Fold: recursive hide, inner fold state preserved on outer unfold');

  // ---------------------------------------------------------------------------
  // 3. Connector connect-time live preview (real mouse press / move, observed mid-drag)
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `${STORE}.getState().setDefaultEdgeRoutingType('bezier')`);
  const aRect = await rectOf(pageSend, inner(a));
  await clickAt(pageSend, aRect.x, aRect.y);
  await sleep(150);
  const plusRight = await rectOf(pageSend, `[data-testid='diagram-inner-plus-${a}-right']`);
  assert(plusRight, 'Inner object must show its right `+` handle');
  const bRect = await rectOf(pageSend, inner(b));
  await mouse(pageSend, 'mouseMoved', plusRight.x, plusRight.y);
  await mouse(pageSend, 'mousePressed', plusRight.x, plusRight.y, { buttons: 1, clickCount: 1 });
  await sleep(40);
  const freeX = plusRight.x + 70;
  const freeY = plusRight.y - 70;
  for (let i = 1; i <= 6; i++) {
    await mouse(pageSend, 'mouseMoved', plusRight.x + ((freeX - plusRight.x) * i) / 6, plusRight.y + ((freeY - plusRight.y) * i) / 6, { buttons: 1 });
    await sleep(25);
  }
  await sleep(120);
  let preview = await evalExpr(
    pageSend,
    `(() => { const p = document.querySelector("[data-testid='diagram-connect-preview']"); return p && { d: p.getAttribute('d'), routing: p.getAttribute('data-routing'), target: p.getAttribute('data-target-id'), dash: p.getAttribute('stroke-dasharray') }; })()`
  );
  assert(preview && preview.d && preview.routing === 'bezier' && preview.d.includes('C') && !preview.target, 'While dragging a `+` handle a live Curve preview path must be shown', preview);
  await screenshot(pageSend, screenshotsDir, appRoot, '20_diagram_parity3_connect_preview.png');
  // hover the target object: the preview snaps to it
  for (let i = 1; i <= 6; i++) {
    await mouse(pageSend, 'mouseMoved', freeX + ((bRect.left + 6 - freeX) * i) / 6, freeY + ((bRect.y - freeY) * i) / 6, { buttons: 1 });
    await sleep(25);
  }
  await sleep(120);
  preview = await evalExpr(
    pageSend,
    `(() => { const p = document.querySelector("[data-testid='diagram-connect-preview']"); return p && { routing: p.getAttribute('data-routing'), target: p.getAttribute('data-target-id') }; })()`
  );
  assert(preview?.target === b, 'Over another object the preview must snap to it', preview);
  await evalExpr(pageSend, `${STORE}.getState().setDefaultEdgeRoutingType('straight')`);
  await sleep(150);
  const straightPreview = await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-connect-preview']")?.getAttribute('data-routing')`);
  assert(straightPreview === 'straight', 'Preview must follow the Connector type (Line)', straightPreview);
  await mouse(pageSend, 'mouseReleased', bRect.left + 6, bRect.y, { buttons: 0, clickCount: 1 });
  await sleep(250);
  dc = await doc();
  assert(dc.edges.some((e) => e.source === a && e.target === b), 'Releasing on the target creates the Connector', dc.edges);
  assert(!(await rectOf(pageSend, "[data-testid='diagram-connect-preview']")), 'The preview disappears on release');
  await evalExpr(pageSend, `${STORE}.getState().setDefaultEdgeRoutingType('smoothstep')`);
  console.log('  ✓ Diagram Connector connect-time live preview follows the Connector type and snaps to the target');

  // ---------------------------------------------------------------------------
  // 4. Multi-select outline + Logical Group
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection(null)`);
  const aR = await rectOf(pageSend, inner(a));
  await clickAt(pageSend, aR.x, aR.y);
  await sleep(100);
  // shift-click B (real modifier)
  const bR = await rectOf(pageSend, inner(b));
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(bR.x), y: Math.round(bR.y), button: 'none', buttons: 0 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(bR.x), y: Math.round(bR.y), button: 'left', buttons: 1, clickCount: 1, modifiers: 8 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(bR.x), y: Math.round(bR.y), button: 'left', buttons: 0, clickCount: 1, modifiers: 8 });
  await sleep(200);
  const box = await evalExpr(
    pageSend,
    `(() => { const el = document.querySelector("[data-testid='diagram-selection-bounding-box']"); if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, isGroup: el.getAttribute('data-is-group') }; })()`
  );
  assert(box && box.isGroup === 'false', 'Multi-select must show one bounding outline', box);
  const aR2 = await rectOf(pageSend, inner(a));
  const bR2 = await rectOf(pageSend, inner(b));
  assert(box.l <= aR2.left && box.r >= bR2.right && box.t <= Math.min(aR2.top, bR2.top) && box.b >= Math.max(aR2.bottom, bR2.bottom), 'The outline must enclose both selected objects', { box, aR2, bR2 });
  await screenshot(pageSend, screenshotsDir, appRoot, '21_diagram_parity3_multiselect_outline.png');

  // Cmd+G groups, outline turns into the group outline
  await typeKey(pageSend, 'g', 4);
  dc = await doc();
  const gid = nodeOf(dc, a).groupId;
  assert(gid && nodeOf(dc, b).groupId === gid, 'Cmd+G must group the selected objects', { a: nodeOf(dc, a), b: nodeOf(dc, b) });
  const grpFlag = await evalExpr(pageSend, `document.querySelector("[data-testid='diagram-selection-bounding-box']")?.getAttribute('data-is-group')`);
  assert(grpFlag === 'true', 'A grouped selection shows the group outline', grpFlag);

  // Deselect, hover a member -> group hover preview; leave -> gone
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection(null)`);
  await sleep(150);
  const aR3 = await rectOf(pageSend, inner(a));
  await mouse(pageSend, 'mouseMoved', aR3.x, aR3.y);
  await sleep(200);
  assert(await rectOf(pageSend, "[data-testid='diagram-group-hover-preview']"), 'Hovering a group member previews the group outline');
  await mouse(pageSend, 'mouseMoved', aR3.x + 400, aR3.y + 140);
  await sleep(200);
  assert(!(await rectOf(pageSend, "[data-testid='diagram-group-hover-preview']")), 'Leaving the member removes the group hover preview');

  // Single click selects the whole group
  await clickAt(pageSend, aR3.x, aR3.y);
  await sleep(150);
  dc = await doc();
  assert(dc.selection && dc.selection.nodeIds.length === 2 && dc.selection.nodeIds.includes(a) && dc.selection.nodeIds.includes(b), 'Clicking a group member selects the whole group', dc.selection);

  // Group style from the Floating Action Bar
  const styleBtn = await rectOf(pageSend, "[data-testid='action-group-style']");
  assert(styleBtn, 'The Floating Action Bar of a selected group offers the group style control');
  await clickAt(pageSend, styleBtn.x, styleBtn.y);
  await sleep(200);
  const swatch = await evalExpr(
    pageSend,
    `(() => { const all = Array.from(document.querySelectorAll("[data-testid^='group-border-']")); const el = all[all.length - 1]; if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );
  assert(swatch, 'Group style menu must list border swatches');
  await clickAt(pageSend, swatch.x, swatch.y);
  await sleep(250);
  dc = await doc();
  assert(dc.groupStyles[gid]?.borderColor, 'Group style is stored in the Diagram document', dc.groupStyles);
  assert(await rectOf(pageSend, `[data-testid='diagram-logical-group-box-${gid}']`), 'A styled group draws its box');
  await screenshot(pageSend, screenshotsDir, appRoot, '22_diagram_parity3_group_style.png');

  // Double-click a member -> in-group editing (outline stays), click selects one member, Esc leaves
  const aR4 = await rectOf(pageSend, inner(a));
  await dblClickAt(pageSend, aR4.x, aR4.y);
  await sleep(250);
  dc = await doc();
  assert(dc.selection?.editingGroupId === gid && dc.selection.nodeIds.length === 1, 'Double-click enters in-group editing', dc.selection);
  assert(await rectOf(pageSend, "[data-testid='diagram-editing-group-bounding-box']"), 'In-group editing keeps the group outline');
  const bR4 = await rectOf(pageSend, inner(b));
  await clickAt(pageSend, bR4.x, bR4.y);
  await sleep(150);
  dc = await doc();
  assert(dc.selection?.nodeIds?.length === 1 && dc.selection.nodeIds[0] === b && dc.selection.editingGroupId === gid, 'In-group editing selects a single member', dc.selection);
  await press(pageSend, 'Escape');
  dc = await doc();
  assert(!dc.selection?.editingGroupId && dc.selection?.nodeIds?.[0] === b, 'Esc leaves in-group editing and keeps the selection', dc.selection);
  // Cmd+G on the full group toggles it off again
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection({ diagramPath: [${JSON.stringify(d)}], nodeIds: [${JSON.stringify(a)}, ${JSON.stringify(b)}], edgeIds: [], editingItemId: null, editingInitialValue: null })`);
  await sleep(120);
  await typeKey(pageSend, 'g', 4);
  dc = await doc();
  assert(!nodeOf(dc, a).groupId && !nodeOf(dc, b).groupId, 'Cmd+G on a group ungroups it', { a: nodeOf(dc, a) });
  console.log('  ✓ Diagram multi-select outline, Logical Group hover / click / dblclick / Esc / Cmd+G / style verified');

  // ---------------------------------------------------------------------------
  // 1. Image Caption inside a Diagram: inline edit, style control, SVG export
  // ---------------------------------------------------------------------------
  const imgRect = await rectOf(pageSend, inner(img));
  assert(imgRect, 'Inner image not rendered');
  await clickAt(pageSend, imgRect.x, imgRect.y);
  await sleep(150);
  const capEl = await rectOf(pageSend, `[data-testid='image-caption-${img}']`);
  assert(capEl, 'A Diagram Image must render the Caption area');
  await dblClickAt(pageSend, capEl.x, capEl.y);
  await sleep(200);
  const inputRect = await rectOf(pageSend, `[data-testid='image-caption-input-${img}']`);
  const capProbe = await evalExpr(pageSend, `(() => { const e = document.elementFromPoint(${capEl.x}, ${capEl.y}); return { hit: e && (e.getAttribute('data-testid') || e.tagName + ':' + e.className), active: document.activeElement && document.activeElement.tagName }; })()`);
  assert(inputRect, 'Double-clicking the caption opens the inline caption editor', { capEl, capProbe });
  await pageSend('Input.insertText', { text: 'Figure R3: Round three' });
  await sleep(100);
  await press(pageSend, 'Enter');
  await sleep(250);
  dc = await doc();
  assert(nodeOf(dc, img).caption === 'Figure R3: Round three', 'Committing the inline editor stores the caption on the Diagram image', nodeOf(dc, img));
  const capShown = await evalExpr(pageSend, `document.querySelector("[data-testid='image-caption-${img}']")?.textContent`);
  assert(capShown === 'Figure R3: Round three', 'The caption text renders under the image', capShown);

  // Export modal helpers (real CDP clicks only)
  const openExportModal = async () => {
    const r = await evalExpr(pageSend, `(() => { const b = document.querySelector("[data-testid='open-export-modal-btn']") || Array.from(document.querySelectorAll('button')).find((x) => x.textContent?.includes('Export')); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    assert(r, 'Export button missing');
    await clickAt(pageSend, r.x, r.y);
    await sleep(300);
  };
  const clickTestId = async (testId, what) => {
    const r = await rectOf(pageSend, `[data-testid='${testId}']`);
    assert(r, `${what} (${testId}) must be rendered`);
    await clickAt(pageSend, r.x, r.y);
  };

  // PNG export (real CDP clicks on the modal), returns the newly downloaded file path
  let exportSeq = 0;
  const exportPng = async () => {
    const before = new Set(fs.readdirSync(downloadDir));
    await clickTestId('export-tab-png', 'PNG tab');
    await sleep(200);
    await clickTestId('download-png-btn', 'Download PNG button');
    let fresh = null;
    for (let i = 0; i < 50 && !fresh; i++) {
      await sleep(200);
      fresh = fs.readdirSync(downloadDir).find((f) => !before.has(f) && f.endsWith('.png') && fs.statSync(path.join(downloadDir, f)).size > 0);
    }
    assert(fresh, 'PNG export must land in the temp download dir', { files: fs.readdirSync(downloadDir), dbg: await evalExpr(pageSend, `(() => { const b = document.querySelector("[data-testid='download-png-btn']"); if (!b) return null; const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { disabled: b.disabled, text: b.textContent, hit: e && (e.getAttribute('data-testid') || e.tagName) }; })()`) });
    await sleep(200);
    // Move it aside so the next export (same file name) cannot be mistaken for / overwrite this one
    const kept = path.join(downloadDir, `step35-export-${exportSeq++}.png`);
    fs.renameSync(path.join(downloadDir, fresh), kept);
    return kept;
  };

  // Clear the caption through the real inline editor, then export the same Diagram again.
  // (Done with the Caption below the image: with it on top the selected image's Floating Action Bar
  // overlaps the caption, so the first click of a double-click lands on the FAB and the editor never opens.)
  const reselect = async () => {
    const r = await rectOf(pageSend, inner(img));
    assert(r, 'Inner image must be rendered');
    await clickAt(pageSend, r.x, r.y);
    await sleep(150);
  };
  const editCaption = async (finish) => {
    await reselect();
    const c = await rectOf(pageSend, `[data-testid='image-caption-${img}']`);
    assert(c, 'Caption area must be rendered');
    await dblClickAt(pageSend, c.x, c.y);
    await sleep(200);
    assert(await rectOf(pageSend, `[data-testid='image-caption-input-${img}']`), 'Caption editor must open', { c });
    await finish();
    await press(pageSend, 'Enter');
    await sleep(250);
  };
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection(null)`);
  await sleep(200);
  await openExportModal();
  const pngWith = await exportPng();
  await clickTestId('close-export-modal', 'Close export modal');
  await sleep(250);
  await editCaption(async () => {
    await typeKey(pageSend, 'a', 4);
    await press(pageSend, 'Backspace');
  });
  dc = await doc();
  assert(!nodeOf(dc, img).caption, 'Clearing the inline editor removes the caption', nodeOf(dc, img));
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection(null)`);
  await sleep(200);
  await openExportModal();
  const pngWithout = await exportPng();
  await clickTestId('close-export-modal', 'Close export modal');
  await sleep(250);
  // Put the caption back for the style / SVG assertions below
  await editCaption(async () => {
    await pageSend('Input.insertText', { text: 'Figure R3: Round three' });
    await sleep(100);
  });
  dc = await doc();
  assert(nodeOf(dc, img).caption === 'Figure R3: Round three', 'Caption restored through the inline editor', nodeOf(dc, img));


  // style control from the Floating Action Bar: position top
  const capBtn = await rectOf(pageSend, "[data-testid='action-image-caption']");
  assert(capBtn, 'Selected Diagram Image offers the Caption style control in the Floating Action Bar');
  await clickAt(pageSend, capBtn.x, capBtn.y);
  await sleep(200);
  const topBtn = await rectOf(pageSend, "[data-testid='caption-position-top']");
  assert(topBtn, 'Caption palette must be open');
  await clickAt(pageSend, topBtn.x, topBtn.y);
  await sleep(250);
  dc = await doc();
  assert(nodeOf(dc, img).captionPosition === 'top', 'Caption position style is applied to the Diagram image', nodeOf(dc, img));
  assert((await evalExpr(pageSend, `document.querySelector("[data-testid='image-caption-${img}']")?.getAttribute('data-caption-position')`)) === 'top', 'Caption moves above the image');
  await screenshot(pageSend, screenshotsDir, appRoot, '23_diagram_parity3_image_caption.png');

  // SVG export through the real Export modal contains the caption
  await evalExpr(pageSend, `${STORE}.getState().setActiveDiagramSelection(null)`);
  await openExportModal();
  await clickTestId('export-tab-svg', 'SVG tab');
  await sleep(300);
  const svgText = await evalExpr(pageSend, `document.querySelector("[data-testid='svg-export-preview']")?.textContent || ''`);
  const svgPlain = svgText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert(svgPlain.includes('Figure R3: Round three') && svgText.includes('data-diagram-export="true"'), 'SVG export must include the Diagram Image caption', { len: svgText.length, cap: svgText.includes('Figure R3'), dg: svgText.includes('data-diagram-export'), nodesIdx: svgText.indexOf('id="nodes"'), tail: svgText.slice(svgText.indexOf('id="nodes"'), svgText.indexOf('id="nodes"') + 300) });
  await clickTestId('close-export-modal', 'Close export modal');
  await sleep(250);

  // Keep both PNGs for eyeballing
  fs.copyFileSync(pngWith, path.join(screenshotsDir, 'e2e-step35-export-with-caption.png'));
  fs.copyFileSync(pngWithout, path.join(screenshotsDir, 'e2e-step35-export-without-caption.png'));

  // Pixel proof: decode both PNGs in the page and compare RGBA.
  // Threshold: the caption text "Figure R3: Round three" (~22 glyphs) at the exported font size paints
  // several hundred anti-aliased pixels, so require >= 150 changed pixels (a blank/identical export gives 0).
  // Sanity: both exports are the same size (the caption must not resize the canvas), and the changed
  // pixels must be localised: they fit in a bounding box covering < 10% of the image area.
  const urlOf = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
  const diff = await evalExpr(pageSend, `(async () => {
    const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('png decode failed')); i.src = src; });
    const px = (img) => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, c.width, c.height); };
    const a = await load(${JSON.stringify(urlOf(pngWith))});
    const b = await load(${JSON.stringify(urlOf(pngWithout))});
    const A = px(a), B = px(b);
    if (A.width !== B.width || A.height !== B.height) return { sameSize: false, aw: A.width, ah: A.height, bw: B.width, bh: B.height };
    let changed = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, opaqueA = 0;
    for (let y = 0; y < A.height; y++) for (let x = 0; x < A.width; x++) {
      const i = (y * A.width + x) * 4;
      if (A.data[i + 3] > 0) opaqueA++;
      const d = Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) + Math.abs(A.data[i + 3] - B.data[i + 3]);
      if (d > 40) { changed++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    }
    const total = A.width * A.height;
    const bboxArea = changed ? (x1 - x0 + 1) * (y1 - y0 + 1) : 0;
    return { sameSize: true, w: A.width, h: A.height, total, opaqueA, changed, bbox: [x0, y0, x1, y1], bboxRatio: bboxArea / total };
  })()`);
  console.log('  PNG pixel diff:', JSON.stringify(diff));
  assert(diff.sameSize, 'PNG exports with / without Caption must have the same dimensions', diff);
  assert(diff.opaqueA > 0, 'Exported PNG must not be blank', diff);
  assert(diff.changed >= 150, 'Caption text must paint pixels in the exported PNG (changed pixel count below threshold)', diff);
  assert(diff.bboxRatio < 0.1, 'Caption pixels must be localised, the rest of the exported PNG must be unchanged', diff);
  console.log('  ✓ Diagram Image Caption: inline edit, FAB style, SVG export (PNG rasterizes the same SVG) verified');

  // ---------------------------------------------------------------------------
  // 7. One global last-used tool: Page-created object is what a Diagram double-click spawns, and back
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.setActiveDiagramSelection(null); s.setSelectedNodes([${JSON.stringify(d)}]); s.addNode({ type: 'text', position: { x: 1100, y: 600 } }); s.setSelectedNodes([${JSON.stringify(d)}]); })()`);
  await sleep(200);
  const spot = await evalExpr(
    pageSend,
    `(() => {
      const vp = document.querySelector("[data-testid='diagram-node-${d}'] [data-diagram-viewport='true']");
      const r = vp.getBoundingClientRect();
      for (let y = r.top + 250; y < r.bottom - 20; y += 20) {
        for (let x = r.left + 480; x < r.right - 20; x += 20) {
          const hit = document.elementFromPoint(x, y);
          if (hit === vp || (hit && hit.getAttribute && hit.getAttribute('data-diagram-world') === 'true')) return { x: Math.round(x), y: Math.round(y) };
        }
      }
      return null;
    })()`
  );
  assert(spot, 'No empty Diagram canvas spot for the double-click spawn');
  const innerBefore = (await doc()).nodes.length;
  await dblClickAt(pageSend, spot.x, spot.y);
  await sleep(300);
  dc = await doc();
  const spawned = dc.nodes[dc.nodes.length - 1];
  assert(dc.nodes.length === innerBefore + 1 && spawned.type === 'text', 'Double-click inside the Diagram spawns the Page last-used tool (Text)', spawned);
  const pageSpawnCount = dc.pageNodeCount;
  // a Diagram-created Frame becomes the tool the Page double-click spawns
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.addDiagramInnerNode(${JSON.stringify(d)}, { type: 'frame', position: { x: 600, y: 540 }, width: 120, height: 60, data: { title: 'LastUsed' } }); s.setActiveDiagramSelection(null); s.setSelectedNodes([]); })()`);
  await sleep(200);
  const lastType = await state(pageSend, 's.lastCreatedNodeType');
  assert(lastType === 'frame', 'A Diagram-created Frame becomes the global last-used tool', lastType);
  const emptyPage = await evalExpr(
    pageSend,
    `(() => {
      const el = document.querySelector('.react-flow__pane');
      for (let y = 740; y > 400; y -= 20) {
        for (let x = 1150; x < 1260; x += 20) {
          const hit = document.elementFromPoint(x, y);
          if (hit && hit.closest && hit.closest('.react-flow__pane') && !hit.closest('.react-flow__node') && !hit.closest('button')) return { x, y };
        }
      }
      return null;
    })()`
  );
  assert(emptyPage, 'No empty Page canvas spot');
  await dblClickAt(pageSend, emptyPage.x, emptyPage.y);
  await sleep(300);
  const pageSpawn = await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); const ids = s.pages[s.activePageId].nodeIds; const n = s.nodes[ids[ids.length - 1]]; return { count: ids.length, type: n.type }; })()`);
  assert(pageSpawn.type === 'frame' && pageSpawn.count > 0, 'Page double-click spawns the Diagram-created last-used tool (Frame)', pageSpawn);
  void pageSpawnCount;
  const persisted = await evalExpr(pageSend, `JSON.stringify(${STORE}.getState().project || {}).includes('lastCreated')`);
  assert(persisted === false, 'The last-used tool is session only and never part of the project data');
  console.log('  ✓ One global last-used tool is shared by Page and Diagram double-click spawn');

  // ---------------------------------------------------------------------------
  // 8 + 6. Enter x2 / Esc x2 and nested Diagram Focus (real keyboard)
  // ---------------------------------------------------------------------------
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.setActiveDiagramSelection(null); s.setToolMode('select'); s.setSelectedNodes([${JSON.stringify(d)}]); })()`);
  await sleep(300);
  await press(pageSend, 'Enter');
  assert((await state(pageSend, 's.focusedDiagramId')) === null, 'A single Enter must not enter Focus');
  await sleep(800); // outside the double-press window: a stale first Enter must not pair up
  await press(pageSend, 'Enter');
  assert((await state(pageSend, 's.focusedDiagramId')) === null, 'Two Enter presses outside the window must not enter Focus');
  await press(pageSend, 'Enter');
  assert((await state(pageSend, 's.focusedDiagramId')) === d, 'Enter x2 enters Focus');
  await sleep(400);

  // Esc that cancels connect mode does not count
  await typeKey(pageSend, 'c');
  assert((await state(pageSend, 's.toolMode')) === 'connect', 'C selects the Connector tool in Focus');
  await press(pageSend, 'Escape');
  assert((await state(pageSend, 's.toolMode')) === 'select' && (await state(pageSend, 's.focusedDiagramId')) === d, 'Esc cancels connect mode and does not leave Focus');
  await press(pageSend, 'Escape');
  assert((await state(pageSend, 's.focusedDiagramId')) === d, 'The Esc that cancelled connect mode did not count: one more Esc is still only the first press');
  await sleep(800);

  // Enter into the nested Diagram: click its header in Focus, Enter x2
  const nestedHeader = await rectOf(pageSend, `[data-testid='focus-diagram-modal'] [data-testid='diagram-header-${nested}']`);
  assert(nestedHeader, 'Nested Diagram must render in the parent Focus');
  await clickAt(pageSend, nestedHeader.left + 60, nestedHeader.y);
  await sleep(200);
  await press(pageSend, 'Enter');
  await press(pageSend, 'Enter');
  await sleep(350);
  let focusPath = await state(pageSend, 's.focusedDiagramPath');
  assert(focusPath.length === 2 && focusPath[0] === d && focusPath[1] === nested, 'Enter x2 on a Diagram inside a Diagram enters Focus on the nested path', focusPath);
  const crumbs = await evalExpr(pageSend, `Array.from(document.querySelectorAll("[data-testid^='focus-diagram-breadcrumb-']")).map((e) => e.textContent)`);
  assert(crumbs.length === 1 && crumbs[0] === 'Round3', 'The breadcrumb shows the ancestor Diagram', crumbs);
  const title = await evalExpr(pageSend, `document.querySelector("[data-testid='focus-diagram-title-input']")?.value`);
  assert(title === 'Nested N', 'The Focus header shows the nested Diagram', title);
  await screenshot(pageSend, screenshotsDir, appRoot, '24_diagram_parity3_nested_focus.png');

  // Esc x2 exits exactly one level
  await press(pageSend, 'Escape');
  assert((await state(pageSend, 's.focusedDiagramPath')).length === 2, 'A single Esc keeps the nested Focus');
  await press(pageSend, 'Escape');
  focusPath = await state(pageSend, 's.focusedDiagramPath');
  assert(focusPath.length === 1 && focusPath[0] === d && (await state(pageSend, 's.focusedDiagramId')) === d, 'Esc x2 exits exactly one level', focusPath);

  // Re-enter the nested level, then use the breadcrumb to climb
  await sleep(800);
  await evalExpr(pageSend, `${STORE}.getState().setFocusedDiagramPath([${JSON.stringify(d)}, ${JSON.stringify(nested)}])`);
  await sleep(350);
  const crumbRect = await rectOf(pageSend, `[data-testid='focus-diagram-breadcrumb-${d}']`);
  assert(crumbRect, 'Breadcrumb must be clickable');
  await clickAt(pageSend, crumbRect.x, crumbRect.y);
  await sleep(300);
  assert((await state(pageSend, 's.focusedDiagramPath')).length === 1, 'Clicking the breadcrumb returns to the ancestor level');

  // Esc x2 leaves Focus entirely
  await sleep(800);
  await press(pageSend, 'Escape');
  assert((await state(pageSend, 's.focusedDiagramId')) === d, 'A single Esc keeps Focus');
  await press(pageSend, 'Escape');
  assert((await state(pageSend, 's.focusedDiagramId')) === null, 'Esc x2 leaves Focus');
  assert((await state(pageSend, 's.focusedDiagramPath')).length === 0, 'Focus path is cleared');
  console.log('  ✓ Enter x2 / Esc x2 (cancelling Esc does not count) and nested Diagram Focus with breadcrumb verified');

  console.log('  ✓ Diagram parity round 3 (#89) verified in real browser');
}
