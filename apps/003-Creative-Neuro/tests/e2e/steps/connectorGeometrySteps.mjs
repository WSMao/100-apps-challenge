/**
 * Creative-Neuro Real-Browser Chrome CDP E2E Verification Suite for Issue #55
 * Verifies interactive Connector geometry controls (Line waypoints, Step offset, Curve control points)
 * and free perimeter anchor point dragging on the live canvas.
 */

import { clickAt } from './cdpHelpers.mjs';

export async function runStep31ConnectorGeometrySuite(pageSend) {
  console.log('\n[E2E Step 31] Verifying Issue #55 Connector Geometry & Perimeter Anchors...');

  // 1. Create two shape nodes and a straight connector, then select the connector
  const setupRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const n1 = s.addNode({
          type: 'shape',
          position: { x: 180, y: 220 },
          width: 140,
          height: 80,
          data: { label: 'CG Source', shapeType: 'rectangle' },
        });
        const n2 = s.addNode({
          type: 'shape',
          position: { x: 480, y: 320 },
          width: 140,
          height: 80,
          data: { label: 'CG Target', shapeType: 'rectangle' },
        });
        const edgeId = s.addEdge({
          source: n1,
          target: n2,
          sourceHandle: 'right',
          targetHandle: 'left',
          data: { routingType: 'straight' },
        });
        return { n1, n2, edgeId };
      })()
    `,
    returnByValue: true,
  });
  const { n1, n2, edgeId } = setupRes.result?.result?.value ?? {};
  if (!edgeId) {
    throw new Error('Failed to create test nodes/edge for Step 31');
  }
  // Earlier steps leave an arbitrary React Flow zoom (store.setViewport does not drive the live viewport).
  // The edge toolbar scales with it (at ~2x it is wider than the window and its grip is off-screen), so use the
  // real zoom-out control until the live viewport is near 1x before the real-mouse drags below.
  for (let i = 0; i < 8; i++) {
    const z = await pageSend('Runtime.evaluate', {
      expression: `(() => { const m = /scale\\(([\\d.]+)\\)/.exec(document.querySelector('.react-flow__viewport')?.style.transform ?? ''); return m ? parseFloat(m[1]) : 1; })()`,
      returnByValue: true,
    });
    if ((z.result?.result?.value ?? 1) <= 1.15) break;
    const btn = await pageSend('Runtime.evaluate', {
      expression: `(() => { const r = document.querySelector("[data-testid='canvas-zoom-out']")?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`,
      returnByValue: true,
    });
    const pos = btn.result?.result?.value;
    if (!pos) break;
    await clickAt(pageSend, pos.x, pos.y);
    await new Promise((r) => setTimeout(r, 300));
  }
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setSelectedNodes([]);
        s.setSelectedEdges(['${edgeId}']);
      })()
    `,
  });
  for (let i = 0; i < 30; i++) {
    const readyRes = await pageSend('Runtime.evaluate', {
      expression: `Boolean(document.querySelector('[data-testid="edge-waypoint-add-${edgeId}-0"]'))`,
      returnByValue: true,
    });
    if (readyRes.result?.result?.value) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  async function dragElementBy(testId, dx, dy) {
    const rectRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const el = document.querySelector('[data-testid="${testId}"]');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
        })()
      `,
      returnByValue: true,
    });
    const pt = rectRes.result?.result?.value;
    if (!pt) {
      throw new Error(`Missing handle element [data-testid="${testId}"]`);
    }
    const sx = Math.round(pt.cx);
    const sy = Math.round(pt.cy);
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: sx,
      y: sy,
      button: 'none',
      buttons: 0,
    });
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: sx,
      y: sy,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    for (let step = 1; step <= 4; step++) {
      await pageSend('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(sx + (dx * step) / 4),
        y: Math.round(sy + (dy * step) / 4),
        button: 'left',
        buttons: 1,
      });
      await new Promise((r) => setTimeout(r, 20));
    }
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: Math.round(sx + dx),
      y: Math.round(sy + dy),
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
    await new Promise((r) => setTimeout(r, 150));
  }

  // 2. Straight (Line): drag midpoint add-handle to insert waypoint
  await dragElementBy(`edge-waypoint-add-${edgeId}-0`, 0, -50);
  const straightCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const e = window.__CREATIVE_NEURO_STORE__.getState().edges['${edgeId}'];
        const wpEl = document.querySelector('[data-testid="edge-waypoint-${edgeId}-0"]');
        return {
          waypoints: e?.data?.geometry?.waypoints ?? [],
          hasWaypointHandle: Boolean(wpEl),
        };
      })()
    `,
    returnByValue: true,
  });
  const sc = straightCheck.result?.result?.value;
  if (!sc?.hasWaypointHandle || sc?.waypoints?.length !== 1) {
    throw new Error(`Straight waypoint drag failed: ${JSON.stringify(sc)}`);
  }

  // 3. Smoothstep (Step): switch to smoothstep & drag step handle
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().updateEdgeData('${edgeId}', { routingType: 'smoothstep' })`,
  });
  await new Promise((r) => setTimeout(r, 120));
  // The step handle now commits explicit orthogonal `stepPoints` (and clears the legacy scalar
  // `stepOffset`), so assert on the persisted stepPoints and on the handle really moving on screen.
  // The first step handle sits on an orthogonal segment: a vertical segment (cursor-ew-resize) moves
  // along x, a horizontal one (cursor-ns-resize) along y. Drag along the axis the handle exposes.
  const stepHandlePos = async () => {
    const r = await pageSend('Runtime.evaluate', {
      expression: `(() => { const el = document.querySelector('[data-testid="edge-step-handle-${edgeId}"]'); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, axis: el.classList.contains('cursor-ns-resize') ? 'y' : 'x' }; })()`,
      returnByValue: true,
    });
    return r.result?.result?.value;
  };
  const stepBefore = await stepHandlePos();
  if (!stepBefore) throw new Error('Smoothstep step handle missing');
  // Drag toward the gap interior (negative): with the waypoint above, the default segment already sits at the
  // target-stub clamp (target side - 20), so a positive drag is legitimately clamped and cannot move.
  await dragElementBy(`edge-step-handle-${edgeId}`, stepBefore.axis === 'x' ? -40 : 0, stepBefore.axis === 'y' ? -40 : 0);
  const stepCheck = await pageSend('Runtime.evaluate', {
    expression: `(() => { const g = window.__CREATIVE_NEURO_STORE__.getState().edges['${edgeId}']?.data?.geometry; return { stepPoints: g?.stepPoints ?? null, stepOffset: g?.stepOffset ?? null }; })()`,
    returnByValue: true,
  });
  const stepVal = stepCheck.result?.result?.value;
  const stepAfter = await stepHandlePos();
  if (!Array.isArray(stepVal?.stepPoints) || stepVal.stepPoints.length === 0) {
    throw new Error(`Smoothstep step handle drag failed: ${JSON.stringify(stepVal)}`);
  }
  const moved = stepAfter ? Math.abs(stepAfter[stepBefore.axis] - stepBefore[stepBefore.axis]) : 0;
  if (moved < 10) {
    throw new Error(`Smoothstep step handle did not follow the drag along ${stepBefore.axis}: ${JSON.stringify({ stepBefore, stepAfter })}`);
  }

  // 4. Bezier (Curve): switch to bezier & drag controlPoint1 handle
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().updateEdgeData('${edgeId}', { routingType: 'bezier' })`,
  });
  await new Promise((r) => setTimeout(r, 120));
  await dragElementBy(`edge-cp1-${edgeId}`, 20, -60);
  const bezierCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const e = window.__CREATIVE_NEURO_STORE__.getState().edges['${edgeId}'];
        return {
          cp1: e?.data?.geometry?.controlPoint1 ?? null,
          hasCp2: Boolean(document.querySelector('[data-testid="edge-cp2-${edgeId}"]')),
        };
      })()
    `,
    returnByValue: true,
  });
  const bc = bezierCheck.result?.result?.value;
  if (!bc?.cp1 || !bc?.hasCp2) {
    throw new Error(`Bezier control point drag failed: ${JSON.stringify(bc)}`);
  }

  // 5. Perimeter Anchor: drag source endpoint circle along source node perimeter
  // The edge's Floating Action Bar (~740px wide, centred over the connector midpoint) can cover a short
  // connector's endpoint handle. A user moves it out of the way with its grip, so do the same here.
  await dragElementBy('floating-bar-drag-handle', 0, -120);
  await dragElementBy(`edge-endpoint-source-${edgeId}`, -40, -40);
  const anchorCheck = await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().edges['${edgeId}']?.data?.sourceAnchor ?? null`,
    returnByValue: true,
  });
  const anc = anchorCheck.result?.result?.value;
  if (!anc || typeof anc.offset !== 'number' || !['top', 'right', 'bottom', 'left'].includes(anc.side)) {
    throw new Error(`Perimeter anchor drag failed: ${JSON.stringify(anc)}`);
  }

  // 6. Clean up test nodes & edge
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.removeEdge('${edgeId}');
        s.removeNode('${n1}');
        s.removeNode('${n2}');
      })()
    `,
  });

  console.log(`  ✓ Connector Geometry & Perimeter Anchors E2E verified (waypoints=${sc.waypoints.length}, stepPoints=${JSON.stringify(stepVal.stepPoints)}, cp1=${JSON.stringify(bc.cp1)}, sourceAnchor=${JSON.stringify(anc)})`);
}
