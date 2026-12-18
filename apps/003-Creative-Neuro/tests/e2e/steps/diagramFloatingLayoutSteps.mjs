/**
 * Creative-Neuro Real-Browser Chrome CDP E2E: Diagram Auto Layout "Floating" handling (#84, Spec #81)
 *
 * Real mouse clicks on the Auto Layout Pop-out Menu (Floating: 不排列 / 集中) and the Auto button:
 *  - 不排列: a Floating object keeps its position and the connected graph does not land on it
 *  - 集中: Floating objects are gathered into a free grid block, clear of the laid-out graph
 *  - Continuous: re-layout triggered by a structural change also gathers
 * Console errors are asserted globally by the suite runner (zero tolerated).
 */
import { sleep, evalExpr, clickAt } from './cdpHelpers.mjs';

const STORE = 'window.__CREATIVE_NEURO_STORE__';

function assert(cond, message, detail) {
  if (!cond) {
    throw new Error(`${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
  }
}

async function centerOf(pageSend, selector) {
  const r = await evalExpr(
    pageSend,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null;
      const r = el.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`
  );
  assert(r, `Element not found: ${selector}`);
  return r;
}

async function realClick(pageSend, selector) {
  const p = await centerOf(pageSend, selector);
  await clickAt(pageSend, p.x, p.y);
  await sleep(250);
}

async function readNodes(pageSend, diagId) {
  return evalExpr(
    pageSend,
    `(() => { const d = ${STORE}.getState().nodes[${JSON.stringify(diagId)}].data.diagram;
      return { floatingLayout: d.floatingLayout, nodes: d.nodes.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y, w: n.width ?? 160, h: n.height ?? 60 })) }; })()`
  );
}

const overlap = (p, q) => p.x < q.x + q.w && p.x + p.w > q.x && p.y < q.y + q.h && p.y + p.h > q.y;

export async function runStep34DiagramFloatingLayout(pageSend) {
  console.log('\n[E2E Step 34] Testing Diagram Auto Layout Floating handling (leave / gather / Continuous) (#84)...');

  const ids = await evalExpr(
    pageSend,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const s = ${STORE}.getState();
      s.resetToSeed();
      s.setThemeMode('light');
      const pid = s.addPage('Diagram Floating Layout E2E');
      s.setActivePage(pid);
      await sleep(150);
      const st = ${STORE}.getState();
      const diagId = st.addNode({ type: 'diagram', position: { x: 140, y: 90 }, width: 820, height: 560, locked: false,
        data: { label: 'Floating E2E', title: 'Floating E2E', locked: false } });
      const a = st.addDiagramInnerNode(diagId, { id: 'fa', type: 'shape', position: { x: 10, y: 10 }, data: { label: 'A' } });
      const b = st.addDiagramInnerNode(diagId, { id: 'fb', type: 'shape', position: { x: 10, y: 10 }, data: { label: 'B' } });
      st.addDiagramInnerEdge(diagId, { source: a, target: b, sourceHandle: 'bottom', targetHandle: 'top' });
      // Floating object parked exactly where ELK puts the first layer
      st.addDiagramInnerNode(diagId, { id: 'ff1', type: 'shape', position: { x: 100, y: 100 }, data: { label: 'F1' } });
      st.addDiagramInnerNode(diagId, { id: 'ff2', type: 'shape', position: { x: 300, y: 500 }, data: { label: 'F2' } });
      st.setDiagramViewport(diagId, { x: 0, y: 0, zoom: 1 });
      st.setSelectedNodes([]);
      await sleep(250);
      return { diagId };
    })()`
  );
  assert(ids?.diagId, 'Failed to seed Floating layout fixtures', ids);
  const { diagId } = ids;
  const autoBtn = `[data-testid='diagram-auto-layout-${diagId}']`;
  const menuBtn = `[data-testid='diagram-auto-layout-menu-btn-${diagId}']`;

  // Mode 不排列 (default): open the Pop-out Menu with a real click, then real-click Auto
  await realClick(pageSend, menuBtn);
  const hasOptions = await evalExpr(
    pageSend,
    `Boolean(document.querySelector("[data-testid='diagram-floating-leave']") && document.querySelector("[data-testid='diagram-floating-gather']"))`
  );
  assert(hasOptions, 'Expected Floating options (Leave / Gather) in the Auto Layout Pop-out Menu');
  const leaveActive = await evalExpr(
    pageSend,
    `document.querySelector("[data-testid='diagram-floating-leave']").getAttribute('aria-pressed')`
  );
  assert(leaveActive === 'true', 'Expected Leave to be the default Floating mode', leaveActive);
  await realClick(pageSend, autoBtn);
  const leave = await readNodes(pageSend, diagId);
  const L = Object.fromEntries(leave.nodes.map((n) => [n.id, n]));
  assert(L.ff1.x === 100 && L.ff1.y === 100 && L.ff2.x === 300 && L.ff2.y === 500, 'Leave: Floating objects must stay in place', leave.nodes);
  assert(!overlap(L.fa, L.ff1) && !overlap(L.fb, L.ff1), 'Leave: connected graph must not land on a Floating object', leave.nodes);
  console.log('  ✓ Leave: Floating objects stay put and act as obstacles');

  // Mode 集中: real click on the option (menu stays open), then real-click Auto
  const gatherSel = "[data-testid='diagram-floating-gather']";
  const menuStillOpen = await evalExpr(pageSend, `Boolean(document.querySelector(${JSON.stringify(gatherSel)}))`);
  if (!menuStillOpen) await realClick(pageSend, menuBtn);
  await realClick(pageSend, gatherSel);
  const gathered = await readNodes(pageSend, diagId);
  assert(gathered.floatingLayout === 'gather', 'Expected floatingLayout=gather after clicking Gather', gathered.floatingLayout);
  await realClick(pageSend, autoBtn);
  const g = Object.fromEntries((await readNodes(pageSend, diagId)).nodes.map((n) => [n.id, n]));
  for (const f of [g.ff1, g.ff2]) {
    assert(!overlap(f, g.fa) && !overlap(f, g.fb), 'Gather: Floating must not overlap the laid-out graph', g);
  }
  assert(!overlap(g.ff1, g.ff2), 'Gather: Floating objects must not overlap each other', g);
  assert(g.ff1.x !== 100 || g.ff1.y !== 100, 'Gather: Floating object should have moved into the gathered block', g.ff1);
  console.log('  ✓ Gather: Floating objects gathered into a free grid block');

  // Continuous (real click on its checkbox) also gathers on later structural changes
  await realClick(pageSend, "[data-testid='focus-diagram-continuous-checkbox']");
  await evalExpr(
    pageSend,
    `(() => { ${STORE}.getState().addDiagramInnerNode(${JSON.stringify(diagId)}, { id: 'ff3', type: 'shape', position: { x: 5, y: 5 }, data: { label: 'F3' } }); return true; })()`
  );
  await sleep(400);
  const c = Object.fromEntries((await readNodes(pageSend, diagId)).nodes.map((n) => [n.id, n]));
  for (const id of ['ff1', 'ff2', 'ff3']) {
    assert(!overlap(c[id], c.fa) && !overlap(c[id], c.fb), 'Continuous: Floating must stay clear of the graph', c);
  }
  assert(c.ff3.x !== 5 || c.ff3.y !== 5, 'Continuous re-layout must also gather the new Floating object', c.ff3);
  console.log('  ✓ Continuous re-layout also gathers Floating objects');
}
