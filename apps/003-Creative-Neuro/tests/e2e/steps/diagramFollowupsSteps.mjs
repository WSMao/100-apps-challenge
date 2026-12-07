/**
 * Real-Chrome CDP E2E for the #94 Diagram follow-ups (real CDP mouse / keyboard input, rules.md 9.1):
 *  a. Dragging a Diagram-inner Connector's Curve control handle is ONE Undo step (Cmd+Z restores it).
 *  g. Mermaid Open (picker) -> Save writes back to the opened file instead of downloading a copy.
 *     The native OS file picker cannot be driven by CDP, so `showOpenFilePicker` is replaced by an in-page
 *     fake handle (the external boundary); everything else is the real UI and real clicks.
 */
import { sleep, evalExpr, clickAt, dragMouse, pressModKey } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

function assert(cond, message, detail) {
  if (!cond) throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
}

const rectOf = (pageSend, selector) =>
  evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
        x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );

export async function runStep42DiagramFollowups(pageSend) {
  console.log('\n[E2E Step 42] Verifying #94 follow-ups: Connector geometry drag = one Undo, Mermaid Save writes back to the opened file...');

  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed();
      s.setThemeMode('light');
      const pid = s.addPage('Diagram Followups E2E');
      s.setActivePage(pid);
      await sleep(150);
      const m = /translate\\(([-\\d.]+)px,\\s*([-\\d.]+)px\\)\\s*scale\\(([-\\d.]+)\\)/.exec(document.querySelector('.react-flow__viewport')?.style.transform || '');
      const vtx = m ? parseFloat(m[1]) : 0, vty = m ? parseFloat(m[2]) : 0, vsc = m ? parseFloat(m[3]) : 1;
      const d = ${STORE}.getState().addNode({
        type: 'diagram',
        position: { x: Math.round((190 - vtx) / vsc), y: Math.round((90 - vty) / vsc) },
        width: 860, height: 600, locked: false,
        data: { label: 'Followups', title: 'Followups', locked: false },
      });
      const add = (input) => ${STORE}.getState().addDiagramInnerNode(d, input);
      const a = add({ type: 'shape', position: { x: 60, y: 120 }, width: 140, height: 56, data: { label: 'A', shapeType: 'rounded' } });
      const b = add({ type: 'shape', position: { x: 460, y: 320 }, width: 140, height: 56, data: { label: 'B', shapeType: 'rounded' } });
      const e = ${STORE}.getState().addDiagramInnerEdge(d, { source: a, target: b, type: 'bezier', data: { routingType: 'bezier' } });
      ${STORE}.getState().setDiagramViewport(d, { x: 0, y: 0, zoom: 1 });
      ${STORE}.getState().setDiagramMode(d, 'editing');
      ${STORE}.getState().setToolMode('select');
      ${STORE}.getState().setSelectedNodes([]);
      ${STORE}.getState().setActiveDiagramSelection({ diagramPath: [d], nodeIds: [], edgeIds: [e], editingItemId: null, editingInitialValue: null });
      await sleep(350);
      return { d, a, b, e };
    })()`
  );
  const { d, e } = ids;
  const cp1 = async () =>
    evalExpr(
      pageSend,
      `(() => { const doc = ${STORE}.getState().nodes[${JSON.stringify(d)}].data.diagram;
        const ed = doc.edges.find((x) => x.id === ${JSON.stringify(e)}); return ed.data?.geometry?.controlPoint1 ?? null; })()`
    );

  // a. one Undo step for a whole real drag
  const handle = await rectOf(pageSend, `[data-testid='mindmap-edge-bezier-c1-${e}']`);
  assert(handle, 'The selected Diagram Connector must show its Curve control handle');
  await evalExpr(pageSend, `${STORE}.temporal.getState().clear()`);
  const before = await cp1();
  await dragMouse(pageSend, {
    startX: handle.x,
    startY: handle.y,
    endX: handle.x + 90,
    endY: handle.y + 70,
    steps: 12,
  });
  await sleep(250);
  const moved = await cp1();
  assert(moved && JSON.stringify(moved) !== JSON.stringify(before), 'The real drag must move the control point', { before, moved });
  const past = await evalExpr(pageSend, `${STORE}.temporal.getState().pastStates.length`);
  assert(past === 1, 'A whole Connector geometry drag must be exactly one Undo entry', past);
  await pressModKey(pageSend, 'z', 90);
  await sleep(250);
  const undone = await cp1();
  assert(JSON.stringify(undone) === JSON.stringify(before), 'One Cmd+Z must restore the pre-drag control point', { before, undone });
  console.log('  ✓ Diagram Connector geometry drag merged into a single Undo entry (real drag + Cmd+Z)');

  // g. Mermaid Save writes back to the opened file
  await evalExpr(
    pageSend,
    `(() => {
      window.__e2eMmd = { content: 'flowchart TB\\n  X[Alpha] --> Y[Beta]\\n', writes: 0, downloads: 0, name: 'opened.mmd' };
      const fake = {
        kind: 'file', name: 'opened.mmd',
        getFile: async () => ({ name: 'opened.mmd', text: async () => window.__e2eMmd.content }),
        queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        createWritable: async () => { let buf = ''; return { write: async (t) => { buf += t; }, close: async () => { window.__e2eMmd.content = buf; window.__e2eMmd.writes++; } }; },
      };
      window.showOpenFilePicker = async () => [fake];
      window.showSaveFilePicker = async () => fake;
      const orig = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (b) => { window.__e2eMmd.downloads++; return orig(b); };
      ${STORE}.getState().setActiveDiagramSelection(null);
      ${STORE}.getState().setDiagramMermaidPanelOpen(${JSON.stringify(d)}, true);
    })()`
  );
  await sleep(350);
  const openBtn = await rectOf(pageSend, `[data-testid='diagram-mermaid-open']`);
  assert(openBtn, 'Mermaid panel Open button must be visible');
  await clickAt(pageSend, openBtn.x, openBtn.y);
  await sleep(400);
  const opened = await evalExpr(pageSend, `${STORE}.getState().nodes[${JSON.stringify(d)}].data.diagram`);
  assert(opened.mermaidFileName === 'opened.mmd', 'Open via the picker records the file name', opened.mermaidFileName);
  assert(opened.nodes.some((n) => n.data?.label === 'Alpha'), 'Open via the picker syncs the file content to the canvas', opened.nodes.map((n) => n.data?.label));

  // change the canvas, regenerate Mermaid from it (<- button), then Save
  await evalExpr(
    pageSend,
    `(() => { const doc = ${STORE}.getState().nodes[${JSON.stringify(d)}].data.diagram;
      const n = doc.nodes.find((x) => x.data?.label === 'Alpha');
      ${STORE}.getState().updateDiagramInnerNode(${JSON.stringify(d)}, n.id, { data: { label: 'Renamed' } }); })()`
  );
  await sleep(200);
  const toMermaid = await rectOf(pageSend, `[data-testid='diagram-canvas-to-mermaid']`);
  assert(toMermaid, 'Canvas -> Mermaid button must be visible');
  await clickAt(pageSend, toMermaid.x, toMermaid.y);
  await sleep(250);
  const saveBtn = await rectOf(pageSend, `[data-testid='diagram-mermaid-save']`);
  await clickAt(pageSend, saveBtn.x, saveBtn.y);
  await sleep(400);
  const res = await evalExpr(pageSend, `window.__e2eMmd`);
  assert(res.writes === 1, 'Save must write exactly once to the opened file', res);
  assert(res.content.includes('Renamed'), 'The opened file now holds the updated Mermaid', res.content);
  assert(res.downloads === 0, 'Save must not download a copy when the file is linked', res);
  console.log('  ✓ Mermaid Open (picker) -> edit -> Save wrote back to the same file with no download');

  await evalExpr(pageSend, `(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; })()`);
  await evalExpr(pageSend, `${STORE}.getState().setDiagramMermaidPanelOpen(${JSON.stringify(d)}, false)`);
}
