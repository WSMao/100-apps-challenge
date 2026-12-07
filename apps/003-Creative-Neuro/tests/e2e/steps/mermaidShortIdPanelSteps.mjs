/**
 * Creative-Neuro Real-Browser Chrome CDP E2E Verification Suite for PR #88 review round 3 (Issue #85 to-do)
 *
 *  - Short Mermaid IDs (type abbreviation + running number) appear in the Mermaid text / editor,
 *    never reused after deletion, and survive an edit -> reconcile round-trip (position / style / Lock kept)
 *  - The Mermaid panel is widened by dragging its left edge (min/max clamp)
 *  - A horizontal (side) wheel over the Mermaid editor scrolls the editor, and is not stolen by the Page canvas (ADR-0005)
 *
 * Zero browser console errors is enforced by the runner at the end of the whole run.
 */
import { sleep, evalExpr, dragMouse } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

function assert(cond, message, detail) {
  if (!cond) {
    throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
  }
}

const readDoc = (pageSend, diagId) =>
  evalExpr(
    pageSend,
    `(() => {
      const d = ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram;
      return { code: d.mermaidCode, width: d.mermaidPanelWidth ?? null, nodes: d.nodes.map((n) => ({ id: n.id, mid: n.data.mermaidId ?? null, x: n.position.x, y: n.position.y, locked: Boolean(n.locked), bg: n.data.backgroundColor ?? null, label: n.data.label })) };
    })()`
  );

const panelWidth = (pageSend, diagId) =>
  evalExpr(
    pageSend,
    `document.querySelector("[data-testid='diagram-mermaid-panel-${diagId}']")?.offsetWidth ?? null`
  );

export async function runStep34MermaidShortIdsAndPanel(pageSend) {
  console.log('\n[E2E Step 34] Verifying short Mermaid IDs, resizable Mermaid panel and horizontal wheel in the editor...');

  const setup = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const st = ${STORE}.getState();
      const pageId = st.addPage('Mermaid short ids E2E');
      st.setActivePage(pageId);
      st.setViewport({ x: 0, y: 0, zoom: 1 });
      const diagId = ${STORE}.getState().addNode({
        type: 'diagram', position: { x: 120, y: 80 }, width: 760, height: 460, locked: false,
        data: { label: 'Short IDs', title: 'Short IDs', locked: false },
      });
      const s = () => ${STORE}.getState();
      const a = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 40, y: 40 }, locked: true, data: { label: 'Alpha', shapeType: 'rectangle', locked: true, backgroundColor: '#fde68a' } });
      const b = s().addDiagramInnerNode(diagId, { type: 'shape', position: { x: 300, y: 40 }, data: { label: 'Beta', shapeType: 'diamond' } });
      const t = s().addDiagramInnerNode(diagId, { type: 'text', position: { x: 40, y: 200 }, data: { label: 'Note' } });
      s().addDiagramInnerEdge(diagId, { source: a, target: b });
      s().setDiagramMermaidPanelOpen(diagId, true);
      await sleep(600);
      return { diagId, a, b, t };
    })()`
  );
  const { diagId, a, b, t } = setup || {};
  assert(diagId && a && b && t, 'Step 34 setup failed', setup);

  // --- Short ids in the Mermaid text (canvas -> mermaid) and in the visible editor ---
  await evalExpr(pageSend, `${STORE}.getState().syncDiagramCanvasToMermaid(${JSON.stringify(diagId)})`);
  await sleep(500);
  let doc = await readDoc(pageSend, diagId);
  assert(/rec_1\["Alpha"\]/.test(doc.code), 'Mermaid text must use short id rec_1', doc.code);
  assert(/dia_1\{"Beta"\}/.test(doc.code), 'Mermaid text must use short id dia_1', doc.code);
  assert(/txt_1\["Note"\]/.test(doc.code), 'Mermaid text must use short id txt_1', doc.code);
  assert(/rec_1 --> dia_1/.test(doc.code), 'Edge must reference short ids', doc.code);
  assert(!doc.code.includes(a), 'Canvas object id must not leak into Mermaid text', doc.code);
  const editorText = await evalExpr(
    pageSend,
    `document.querySelector("[data-testid='diagram-mermaid-panel-${diagId}'] .cm-content")?.innerText ?? ''`
  );
  assert(editorText.includes('rec_1') && editorText.includes('dia_1'), 'Editor must show short ids', editorText);

  // --- Delete + create again: number is never reused ---
  const afterDelete = await evalExpr(
    pageSend,
    `(async () => {
      const s = () => ${STORE}.getState();
      s().deleteDiagramSelection(${JSON.stringify(diagId)}, { nodeIds: [${JSON.stringify(b)}], edgeIds: [] });
      const c = s().addDiagramInnerNode(${JSON.stringify(diagId)}, { type: 'shape', position: { x: 300, y: 300 }, data: { label: 'Gamma', shapeType: 'diamond' } });
      return s().nodes[${JSON.stringify(diagId)}].data.diagram.nodes.find((n) => n.id === c).data.mermaidId;
    })()`
  );
  assert(afterDelete === 'dia_2', 'Deleted number must not be reused', afterDelete);

  // --- Edit text -> reconcile keeps position / style / Lock ---
  const edited = await evalExpr(
    pageSend,
    `(async () => {
      const s = () => ${STORE}.getState();
      const code = s().syncDiagramCanvasToMermaid(${JSON.stringify(diagId)}).replace('rec_1["Alpha"]', 'rec_1["Alpha v2"]');
      const res = s().syncDiagramMermaidToCanvas(${JSON.stringify(diagId)}, code);
      return res;
    })()`
  );
  assert(edited?.ok, 'Mermaid -> Canvas must succeed', edited);
  doc = await readDoc(pageSend, diagId);
  const alpha = doc.nodes.find((n) => n.id === a);
  assert(
    alpha && alpha.label === 'Alpha v2' && alpha.x === 40 && alpha.y === 40 && alpha.locked && alpha.bg === '#fde68a',
    'Reconcile must keep position / style / Lock of an edited object',
    alpha
  );
  assert(alpha.mid === 'rec_1', 'Short id is stable after edit', alpha);

  // --- Drag the panel's left edge to widen it ---
  const before = await panelWidth(pageSend, diagId);
  const handle = await evalExpr(
    pageSend,
    `(() => { const r = document.querySelector("[data-testid='diagram-mermaid-resize-handle']")?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`
  );
  assert(before && handle, 'Panel and resize handle must exist', { before, handle });
  // The Page canvas may be zoomed: a screen-space drag of 120px equals 120 / scale CSS px.
  const scale = await evalExpr(
    pageSend,
    `(() => { const el = document.querySelector("[data-testid='diagram-mermaid-panel-${diagId}']"); return el.getBoundingClientRect().width / el.offsetWidth; })()`
  );
  await dragMouse(pageSend, { startX: handle.x, startY: handle.y, endX: handle.x - 120, endY: handle.y, steps: 8 });
  await sleep(200);
  const widened = await panelWidth(pageSend, diagId);
  assert(Math.abs(widened - (before + 120 / scale)) <= 3, 'Dragging the left edge left must widen the panel by the drag distance', { before, widened });
  doc = await readDoc(pageSend, diagId);
  assert(doc.width === widened, 'Width is stored on the Diagram', { stored: doc.width, widened });

  // Clamp: far left -> max 720, far right -> min 240.
  // A screen-space drag cannot go past the window's left edge, so zoom the Page out (real store viewport,
  // restored right after): the same screen drag then covers far more CSS px and no longer depends on the
  // handle being >= 900px from the left.
  const savedPageVp = await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); return s.pages[s.activePageId].viewport; })()`);
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.setViewport(s.activePageId, { ...s.pages[s.activePageId].viewport, zoom: 0.4 }); })()`);
  await sleep(400);
  let h2 = await evalExpr(
    pageSend,
    `(() => { const r = document.querySelector("[data-testid='diagram-mermaid-resize-handle']").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`
  );
  await dragMouse(pageSend, { startX: h2.x, startY: h2.y, endX: Math.max(2, h2.x - 900), endY: h2.y, steps: 8 });
  await sleep(200);
  const maxed = await panelWidth(pageSend, diagId);
  assert(Math.round(maxed) === 720, 'Panel width must clamp to max 720', maxed);
  await evalExpr(pageSend, `(() => { const s = ${STORE}.getState(); s.setViewport(s.activePageId, ${JSON.stringify(savedPageVp)}); })()`);
  await sleep(400);
  h2 = await evalExpr(
    pageSend,
    `(() => { const r = document.querySelector("[data-testid='diagram-mermaid-resize-handle']").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`
  );
  await dragMouse(pageSend, { startX: h2.x, startY: h2.y, endX: h2.x + 900, endY: h2.y, steps: 8 });
  await sleep(200);
  const mined = await panelWidth(pageSend, diagId);
  assert(Math.round(mined) === 240, 'Panel width must clamp to min 240', mined);
  console.log('  ✓ Panel resize verified:', JSON.stringify({ before, widened, maxed, mined }));

  // --- Horizontal wheel scrolls the editor, not the Page canvas ---
  await evalExpr(
    pageSend,
    `(() => { ${STORE}.getState().setDiagramMermaidCode(${JSON.stringify(diagId)}, 'flowchart TB\\n  rec_9["' + 'long-'.repeat(120) + '"]'); })()`
  );
  await sleep(500);
  const wheelTarget = await evalExpr(
    pageSend,
    `(() => {
      const sc = document.querySelector("[data-testid='diagram-mermaid-panel-${diagId}'] .cm-scroller");
      const r = sc.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, scrollWidth: sc.scrollWidth, clientWidth: sc.clientWidth, scrollLeft: sc.scrollLeft, vp: document.querySelector('.react-flow__viewport')?.style.transform || '' };
    })()`
  );
  assert(wheelTarget.scrollWidth > wheelTarget.clientWidth, 'Long lines must not wrap (editor must overflow horizontally)', wheelTarget);
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(wheelTarget.x), y: Math.round(wheelTarget.y), button: 'none', buttons: 0 });
  await pageSend('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(wheelTarget.x), y: Math.round(wheelTarget.y), deltaX: 240, deltaY: 0, modifiers: 0 });
  await sleep(300);
  const afterWheel = await evalExpr(
    pageSend,
    `(() => ({ scrollLeft: document.querySelector("[data-testid='diagram-mermaid-panel-${diagId}'] .cm-scroller").scrollLeft, vp: document.querySelector('.react-flow__viewport')?.style.transform || '' }))()`
  );
  assert(afterWheel.scrollLeft > 0, 'Horizontal wheel must scroll the Mermaid editor horizontally', afterWheel);
  assert(afterWheel.vp === wheelTarget.vp, 'Page canvas must not pan/zoom from a wheel over the Mermaid editor', { before: wheelTarget.vp, after: afterWheel.vp });
  console.log('  ✓ Horizontal wheel in editor verified:', JSON.stringify(afterWheel));
  console.log('  ✓ Step 34 short Mermaid IDs, panel resize and editor horizontal wheel passed');
}
