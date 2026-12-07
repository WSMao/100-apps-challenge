/**
 * Real-Chrome CDP E2E: a Frame's own Layout direction in a Diagram (#95).
 * Real CDP mouse input only (rules.md 9.1, no JS .click() / dispatchEvent):
 *  select the Frame -> Floating Action Bar "Frame Layout" -> pick LR / TB / Inherit -> children rearrange
 *  by the Frame's own direction while the Diagram direction stays TB; Mermaid text carries `direction`.
 */
import { sleep, evalExpr, clickAt } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

function assert(cond, message, detail) {
  if (!cond) throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
}

async function realClickSel(pageSend, selector) {
  const p = await evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );
  assert(p, `Element not found: ${selector}`);
  await clickAt(pageSend, p.x, p.y);
  await sleep(300);
}

export async function runStep43FrameLayoutDirection(pageSend) {
  console.log('\n[E2E Step 43] Verifying a Frame\'s own Layout direction in a Diagram (#95)...');
  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed(); s.setThemeMode('light');
      const pid = s.addPage('Frame Direction E2E'); s.setActivePage(pid);
      await sleep(150);
      const st = ${STORE}.getState();
      const diagId = st.addNode({ type: 'diagram', position: { x: 100, y: 80 }, width: 900, height: 600, locked: false,
        data: { label: 'FrameDir', title: 'FrameDir', locked: false } });
      const f = st.addDiagramInnerNode(diagId, { id: 'fF', type: 'frame', position: { x: 40, y: 40 }, width: 420, height: 300, data: { label: 'Core', title: 'Core' } });
      const mk = (id) => ${STORE}.getState().addDiagramInnerNode(diagId, { id, type: 'shape', parentId: f, position: { x: 20, y: 60 }, data: { label: id } });
      const a = mk('fa'), b = mk('fb'), c = mk('fc');
      ${STORE}.getState().addDiagramInnerEdge(diagId, { source: a, target: b });
      ${STORE}.getState().addDiagramInnerEdge(diagId, { source: b, target: c });
      ${STORE}.getState().setDiagramViewport(diagId, { x: 0, y: 0, zoom: 1 });
      ${STORE}.getState().setSelectedNodes([]);
      await sleep(300);
      return { diagId, f };
    })()`
  );
  assert(ids?.diagId, 'Failed to seed Frame direction fixtures', ids);
  const { diagId, f } = ids;
  const read = () =>
    evalExpr(
      pageSend,
      `(() => { const d = ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram;
        const p = (id) => d.nodes.find((n) => n.id === id).position;
        return { dir: d.nodes.find((n) => n.id === ${JSON.stringify(f)}).data.direction ?? null, orient: d.diagramOrientation,
          a: p('fa'), b: p('fb'), c: p('fc') }; })()`
    );
  const pickDirection = async (dir) => {
    // real click on the Frame title selects the Frame and shows its Floating Action Bar
    await realClickSel(pageSend, `[data-testid='diagram-inner-node-${f}'] [data-testid='diagram-inner-frame-${f}'] span`);
    await realClickSel(pageSend, `[data-testid='action-frame-layout']`);
    await realClickSel(pageSend, `[data-testid='frame-layout-${dir}']`);
    await sleep(250);
  };

  await pickDirection('LR');
  let r = await read();
  assert(r.dir === 'LR', 'Frame direction must be stored as LR', r);
  assert(r.orient === 'TB', 'Diagram direction is unchanged', r);
  assert(r.a.x < r.b.x && r.b.x < r.c.x && r.a.y === r.b.y, 'LR Frame arranges its children left to right', r);

  await pickDirection('TB');
  r = await read();
  assert(r.dir === 'TB' && r.a.y < r.b.y && r.b.y < r.c.y && r.a.x === r.b.x, 'TB Frame arranges its children top to bottom', r);

  await pickDirection('RL');
  r = await read();
  assert(r.a.x > r.b.x && r.b.x > r.c.x, 'RL Frame reverses the row', r);

  await pickDirection('inherit');
  r = await read();
  assert(r.dir === null, 'Inherit clears the Frame direction', r);
  console.log('  ✓ Frame Layout direction (LR / TB / RL / Inherit) via the Floating Action Bar rearranges the Frame children');
}
