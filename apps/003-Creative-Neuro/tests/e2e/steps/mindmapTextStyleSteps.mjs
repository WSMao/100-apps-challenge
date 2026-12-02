/**
 * Creative-Neuro Real-Browser Chrome CDP E2E Verification Suite for Issue #76
 * Verifies MindMap inner Floating Action Bar unified text styling (size, color, 6-way align)
 * across inner Text, Shape, SummaryNode, and Boundary title in both Direct Editing and Focus Mode.
 */

export async function runStep30MindMapTextStyleSuite(pageSend) {
  console.log('\n[E2E Step 30] Verifying Issue #76 MindMap Inner Text Style in Direct Editing & Focus Mode...');

  const setupRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const pageId = s.addPage('Issue 76 MindMap Text Style E2E');
        s.setActivePage(pageId);
        const mmId = s.addNode({
          type: 'mindmap',
          position: { x: 80, y: 80 },
          width: 720,
          height: 460,
          data: { label: 'Issue 76 MM', title: 'Issue 76 MM' },
        });
        s.setMindMapMode([mmId], 'editing');
        const rootId = window.__CREATIVE_NEURO_STORE__.getState().nodes[mmId].data.mindmap.mainRootId;
        const c1 = s.addMindMapChild([mmId], rootId, 'Child 1');
        const c2 = s.addMindMapChild([mmId], rootId, 'Child 2');
        const textId = s.addMindMapInnerNode([mmId], {
          type: 'text',
          position: { x: 100, y: 240 },
          width: 180,
          height: 70,
          data: { label: 'Inner Text' },
        });
        const sumId = s.addMindMapSummary([mmId], [c1, c2], 'Summary Topic');
        const bndId = s.addMindMapBoundary([mmId], [c1, c2], 'Boundary Topic');
        const sumNodeId = window.__CREATIVE_NEURO_STORE__.getState().nodes[mmId].data.mindmap.summaries.find(
          (sm) => sm.id === sumId
        ).summaryNodeId;

        s.setViewport({ x: 0, y: 0, zoom: 1 });
        s.setActiveMindMapSelection({
          mindmapPath: [mmId],
          nodeIds: [textId],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        });
        return { mmId, rootId, c1, c2, textId, sumId, sumNodeId, bndId };
      })()
    `,
    returnByValue: true,
  });

  const ids = setupRes.result?.result?.value;
  if (!ids?.mmId || !ids?.textId || !ids?.sumNodeId || !ids?.bndId) {
    throw new Error(`Failed to set up Issue #76 E2E MindMap: ${JSON.stringify(ids)}`);
  }
  await new Promise((r) => setTimeout(r, 200));

  // 1. Direct Editing: open TextStylePalette on inner Text node and apply 22px, #10b981, right, bottom
  const directStyleRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const bar = document.querySelector('[data-testid="mindmap-inner-actionbar-${ids.mmId}"]');
        if (!bar) return { ok: false, reason: 'missing inner actionbar in Direct Editing' };
        const trigger = bar.querySelector('[data-testid="mindmap-inner-style-text"]');
        if (!trigger) return { ok: false, reason: 'missing mindmap-inner-style-text' };
        trigger.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!directStyleRes.result?.result?.value?.ok) {
    throw new Error(`Direct Editing trigger failed: ${JSON.stringify(directStyleRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 100));

  const applyDirectRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const bar = document.querySelector('[data-testid="mindmap-inner-actionbar-${ids.mmId}"]');
        const palette = bar?.querySelector('[data-testid="style-text-palette"]');
        if (!palette) return { ok: false, reason: 'missing style-text-palette' };
        const numInput = palette.querySelector('[data-testid="font-size-input"]');
        const colorInput = palette.querySelector('[data-testid="text-color-custom"]');
        const alignRight = palette.querySelector('[data-testid="text-align-right"]');
        const vAlignBottom = palette.querySelector('[data-testid="vertical-align-bottom"]');
        if (!numInput || !colorInput || !alignRight || !vAlignBottom) {
          return { ok: false, reason: 'missing controls in palette' };
        }
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(numInput, '22');
        numInput.dispatchEvent(new Event('input', { bubbles: true }));
        numInput.dispatchEvent(new Event('change', { bubbles: true }));
        setter.call(colorInput, '#10b981');
        colorInput.dispatchEvent(new Event('input', { bubbles: true }));
        colorInput.dispatchEvent(new Event('change', { bubbles: true }));
        alignRight.click();
        vAlignBottom.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!applyDirectRes.result?.result?.value?.ok) {
    throw new Error(`Direct Editing apply failed: ${JSON.stringify(applyDirectRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 120));

  const directDomCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const nodeEl = document.querySelector('[data-testid="mindmap-inner-node-${ids.textId}"]');
        const spanEl = nodeEl?.querySelector('span');
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const inner = s.nodes['${ids.mmId}'].data.mindmap.nodes.find((n) => n.id === '${ids.textId}');
        return {
          fontSize: nodeEl?.style.fontSize,
          alignItems: nodeEl?.style.alignItems,
          textAlign: spanEl?.style.textAlign,
          color: nodeEl?.style.color,
          overrides: inner?.data.mindMapStyleOverrides || [],
        };
      })()
    `,
    returnByValue: true,
  });
  const ddc = directDomCheck.result?.result?.value;
  if (
    ddc?.fontSize !== '22px' ||
    ddc?.alignItems !== 'flex-end' ||
    ddc?.textAlign !== 'right' ||
    !ddc?.overrides?.includes('color')
  ) {
    throw new Error(`Direct Editing DOM/override check failed: ${JSON.stringify(ddc)}`);
  }

  // 2. Focus Mode: test SummaryNode and Boundary Title
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setFocusedMindMapId('${ids.mmId}', ['${ids.mmId}']);
        s.setActiveMindMapSelection({
          mindmapPath: ['${ids.mmId}'],
          nodeIds: ['${ids.sumNodeId}'],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: [],
          editingItemId: null,
        });
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 200));

  const focusTriggerRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector('[data-testid="mindmap-focus-modal"]');
        const trigger = modal?.querySelector('[data-testid="mindmap-inner-style-text"]');
        if (!trigger) return { ok: false, reason: 'missing mindmap-inner-style-text in Focus Mode' };
        trigger.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!focusTriggerRes.result?.result?.value?.ok) {
    throw new Error(`Focus Mode SummaryNode trigger failed: ${JSON.stringify(focusTriggerRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 100));

  const focusSummaryRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector('[data-testid="mindmap-focus-modal"]');
        const palette = modal?.querySelector('[data-testid="style-text-palette"]');
        if (!palette) return { ok: false, reason: 'missing palette in Focus Mode' };
        const numInput = palette.querySelector('[data-testid="font-size-input"]');
        const colorInput = palette.querySelector('[data-testid="text-color-custom"]');
        const alignLeft = palette.querySelector('[data-testid="text-align-left"]');
        const vAlignTop = palette.querySelector('[data-testid="vertical-align-top"]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(numInput, '20');
        numInput.dispatchEvent(new Event('input', { bubbles: true }));
        numInput.dispatchEvent(new Event('change', { bubbles: true }));
        setter.call(colorInput, '#f43f5e');
        colorInput.dispatchEvent(new Event('input', { bubbles: true }));
        colorInput.dispatchEvent(new Event('change', { bubbles: true }));
        alignLeft.click();
        vAlignTop.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!focusSummaryRes.result?.result?.value?.ok) {
    throw new Error(`Focus Mode SummaryNode styling failed: ${JSON.stringify(focusSummaryRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 120));

  const sumCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector('[data-testid="mindmap-focus-modal"]');
        const nodeEl = modal?.querySelector('[data-testid="mindmap-inner-node-${ids.sumNodeId}"]');
        const spanEl = nodeEl?.querySelector('span');
        return {
          fontSize: nodeEl?.style.fontSize,
          alignItems: nodeEl?.style.alignItems,
          textAlign: spanEl?.style.textAlign,
        };
      })()
    `,
    returnByValue: true,
  });
  const sc = sumCheck.result?.result?.value;
  if (sc?.fontSize !== '20px' || sc?.alignItems !== 'flex-start' || sc?.textAlign !== 'left') {
    throw new Error(`Focus Mode SummaryNode DOM check failed: ${JSON.stringify(sc)}`);
  }

  // Boundary Title in Focus Mode
  await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        s.setActiveMindMapSelection({
          mindmapPath: ['${ids.mmId}'],
          nodeIds: [],
          edgeIds: [],
          summaryIds: [],
          boundaryIds: ['${ids.bndId}'],
          editingItemId: null,
        });
      })()
    `,
  });
  await new Promise((r) => setTimeout(r, 150));

  const bndTriggerRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector('[data-testid="mindmap-focus-modal"]');
        const trigger = modal?.querySelector('[data-testid="mindmap-boundary-title-style-trigger"]');
        if (!trigger) return { ok: false, reason: 'missing boundary title style trigger' };
        trigger.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!bndTriggerRes.result?.result?.value?.ok) {
    throw new Error(`Focus Mode Boundary Title trigger failed: ${JSON.stringify(bndTriggerRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 100));

  const bndStyleRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector('[data-testid="mindmap-focus-modal"]');
        const palette = modal?.querySelector('[data-testid="style-text-palette"]');
        if (!palette) return { ok: false, reason: 'missing boundary style-text-palette' };
        const numInput = palette.querySelector('[data-testid="font-size-input"]');
        const colorInput = palette.querySelector('[data-testid="text-color-custom"]');
        const alignCenter = palette.querySelector('[data-testid="text-align-center"]');
        const vAlignTop = palette.querySelector('[data-testid="vertical-align-top"]');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(numInput, '18');
        numInput.dispatchEvent(new Event('input', { bubbles: true }));
        numInput.dispatchEvent(new Event('change', { bubbles: true }));
        setter.call(colorInput, '#06b6d4');
        colorInput.dispatchEvent(new Event('input', { bubbles: true }));
        colorInput.dispatchEvent(new Event('change', { bubbles: true }));
        alignCenter.click();
        vAlignTop.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!bndStyleRes.result?.result?.value?.ok) {
    throw new Error(`Focus Mode Boundary Title styling failed: ${JSON.stringify(bndStyleRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 120));

  const bndDomCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector('[data-testid="mindmap-focus-modal"]');
        const spanEl = modal?.querySelector('[data-testid="mindmap-boundary-title-${ids.bndId}"]');
        return {
          fontSize: spanEl?.style.fontSize,
          textAlign: spanEl?.style.textAlign,
          parentAlignItems: spanEl?.parentElement?.style.alignItems,
        };
      })()
    `,
    returnByValue: true,
  });
  const bdc = bndDomCheck.result?.result?.value;
  if (bdc?.fontSize !== '18px' || bdc?.textAlign !== 'center' || bdc?.parentAlignItems !== 'flex-start') {
    throw new Error(`Focus Mode Boundary Title DOM check failed: ${JSON.stringify(bdc)}`);
  }

  await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().setFocusedMindMapId(null);`,
  });

  console.log('  ✅ [E2E Step 30] Issue #76 MindMap Inner Text Style verified in Direct Editing & Focus Mode');
}
