/**
 * Creative-Neuro Real-Browser Chrome CDP E2E Verification Suite for Issue #54
 * Verifies:
 * 1. Double-clicking a Connector creates/edits an attached text label.
 * 2. Dragging the label moves it along the connector path and clamps within bounds.
 * 3. Placement toggles (above, below, on-line with line masking) and text styling work via EdgeFloatingActionBar.
 */

import { dragMouse } from './cdpHelpers.mjs';

export async function runStep31ConnectorLabelsSuite(pageSend) {
  console.log('\n[E2E Step 31] Verifying Issue #54 Connector Attached Text Labels...');

  const setupRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const pageId = s.addPage('Issue 54 Connector Labels E2E');
        s.setActivePage(pageId);
        const n1 = s.addNode({
          type: 'shape',
          position: { x: 100, y: 260 },
          width: 140,
          height: 60,
          data: { label: 'Source' },
        });
        const n2 = s.addNode({
          type: 'shape',
          position: { x: 520, y: 260 },
          width: 140,
          height: 60,
          data: { label: 'Target' },
        });
        const edgeId = s.addEdge({
          source: n1,
          target: n2,
          sourceHandle: 'right',
          targetHandle: 'left',
          type: 'straight',
        });
        s.setViewport({ x: 0, y: 0, zoom: 1 });
        s.setSelectedNodes([]);
        s.setSelectedEdges([]);
        return { n1, n2, edgeId };
      })()
    `,
    returnByValue: true,
  });

  const { edgeId } = setupRes.result?.result?.value || {};
  if (!edgeId) {
    throw new Error('Failed to create Issue #54 test nodes and connector');
  }
  await new Promise((r) => setTimeout(r, 300));

  // 1. Locate the edge interaction path center and double-click it via CDP
  const edgeRectRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const path = document.querySelector('.react-flow__edge[data-id="${edgeId}"] .react-flow__edge-interaction');
        if (!path) return null;
        const r = path.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()
    `,
    returnByValue: true,
  });
  const edgePt = edgeRectRes.result?.result?.value;
  if (!edgePt) {
    throw new Error('Could not find connector interaction path in DOM');
  }

  // Dispatch double-click at edgePt
  for (let clickCount = 1; clickCount <= 2; clickCount++) {
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: edgePt.x,
      y: edgePt.y,
      button: 'left',
      clickCount,
    });
    await pageSend('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: edgePt.x,
      y: edgePt.y,
      button: 'left',
      clickCount,
    });
  }
  await new Promise((r) => setTimeout(r, 200));

  const inputCheck = await pageSend('Runtime.evaluate', {
    expression: `Boolean(document.querySelector('[data-testid="edge-label-input-${edgeId}"]'))`,
    returnByValue: true,
  });
  if (!inputCheck.result?.result?.value) {
    throw new Error('Double-clicking connector did not open inline label input');
  }

  // 2. Type label text and press Enter
  await pageSend('Input.insertText', { text: 'API Call' });
  await pageSend('Input.dispatchKeyEvent', {
    type: 'keyDown',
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
  await new Promise((r) => setTimeout(r, 200));

  const labelAfterCreate = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const el = document.querySelector('[data-testid="edge-label-${edgeId}"]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          text: el.textContent,
          placement: el.getAttribute('data-label-placement'),
          masked: el.getAttribute('data-label-masked'),
          cx: r.left + r.width / 2,
          cy: r.top + r.height / 2,
        };
      })()
    `,
    returnByValue: true,
  });
  const created = labelAfterCreate.result?.result?.value;
  if (!created || created.text !== 'API Call' || created.placement !== 'on-line' || created.masked !== 'true') {
    throw new Error(`Connector label creation mismatch: ${JSON.stringify(created)}`);
  }
  console.log('  ✓ Double-click created on-line masked label "API Call"');

  const hitCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const hit = document.elementFromPoint(${created.cx}, ${created.cy});
        return { tag: hit?.tagName, testId: hit?.getAttribute?.('data-testid'), cls: hit?.className };
      })()
    `,
    returnByValue: true,
  });

  // 3. Drag label along the path (past the right end to verify clamping within [0, 1])
  await dragMouse(pageSend, {
    startX: created.cx,
    startY: created.cy,
    endX: created.cx + 400,
    endY: created.cy + 80,
    steps: 8,
    stepDelayMs: 20,
  });
  await new Promise((r) => setTimeout(r, 200));

  const afterDrag = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const edge = s.edges['${edgeId}'];
        return { labelT: edge?.data?.labelT };
      })()
    `,
    returnByValue: true,
  });
  const draggedT = afterDrag.result?.result?.value?.labelT;
  if (typeof draggedT !== 'number' || draggedT <= 0.5 || draggedT > 1) {
    throw new Error(`Along-path drag did not clamp labelT properly: ${draggedT} (hit=${JSON.stringify(hitCheck.result?.result?.value)})`);
  }
  console.log(`  ✓ Along-path drag moved & clamped labelT to ${draggedT.toFixed(3)}`);

  // 4. Test placement toggles (above -> below -> on-line) and TextStylePalette in EdgeFloatingActionBar
  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setSelectedEdges(['${edgeId}']);`,
  });
  await new Promise((r) => setTimeout(r, 150));

  for (const [placement, expectedMasked] of [
    ['above', 'false'],
    ['below', 'false'],
    ['on-line', 'true'],
  ]) {
    const clickRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const btn = document.querySelector('[data-testid="edge-label-placement-${placement}"]');
          if (!btn) return false;
          btn.click();
          return true;
        })()
      `,
      returnByValue: true,
    });
    if (!clickRes.result?.result?.value) {
      throw new Error(`Missing placement button for ${placement}`);
    }
    await new Promise((r) => setTimeout(r, 120));

    const checkRes = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const el = document.querySelector('[data-testid="edge-label-${edgeId}"]');
          return {
            placement: el?.getAttribute('data-label-placement'),
            masked: el?.getAttribute('data-label-masked'),
          };
        })()
      `,
      returnByValue: true,
    });
    const actual = checkRes.result?.result?.value;
    if (actual?.placement !== placement || actual?.masked !== expectedMasked) {
      throw new Error(`Placement ${placement} check failed: ${JSON.stringify(actual)}`);
    }
  }
  console.log('  ✓ Placement toggles (above / below / on-line masking) verified');

  // 5. Open Label Text Style popover and bump font size
  const styleRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const btn = document.querySelector('[data-testid="edge-label-style-btn"]');
        if (!btn) return { ok: false, reason: 'missing style btn' };
        btn.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!styleRes.result?.result?.value?.ok) {
    throw new Error('Could not open edge label style popover');
  }
  await new Promise((r) => setTimeout(r, 120));

  const fontBumpRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const popover = document.querySelector('[data-testid="edge-label-style-popover"]');
        const incBtn = popover?.querySelector('[data-testid="font-size-increase"]');
        if (!incBtn) return null;
        incBtn.click();
        return window.__CREATIVE_NEURO_STORE__.getState().edges['${edgeId}']?.data?.labelStyle?.fontSize;
      })()
    `,
    returnByValue: true,
  });
  const nextFontSize = fontBumpRes.result?.result?.value;
  if (typeof nextFontSize !== 'number' || nextFontSize <= 11) {
    throw new Error(`Label font size did not increase: ${nextFontSize}`);
  }
  console.log(`  ✓ Label text styling via TextStylePalette verified (fontSize=${nextFontSize}px)`);
}
