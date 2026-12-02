/**
 * Creative-Neuro Real-Browser Chrome CDP E2E Verification Suite for Issue #74
 * Verifies unified text size stepper/input (10~72px), custom color picker,
 * and 6-way alignment in Page Floating Action Bar across Text, Shape, Frame,
 * MindMap outer title, and Diagram outer title.
 */

export async function runStep29UnifiedTextStyleSuite(pageSend) {
  console.log('\n[E2E Step 29] Verifying Issue #74 Unified Text Style Bar across all 5 Page elements...');

  const setupRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const pageId = s.addPage('Issue 74 Text Style E2E');
        s.setActivePage(pageId);
        const textId = s.addNode({ type: 'text', position: { x: 80, y: 120 }, width: 220, height: 100, data: { label: 'E2E Text' } });
        const shapeId = s.addNode({ type: 'shape', position: { x: 340, y: 120 }, width: 220, height: 100, data: { label: 'E2E Shape' } });
        const frameId = s.addNode({ type: 'frame', position: { x: 600, y: 120 }, width: 260, height: 160, data: { label: 'E2E Frame', title: 'E2E Frame' } });
        const mindmapId = s.addNode({ type: 'mindmap', position: { x: 80, y: 300 }, width: 320, height: 180, data: { label: 'E2E MindMap', title: 'E2E MindMap' } });
        const diagramId = s.addNode({ type: 'diagram', position: { x: 440, y: 300 }, width: 320, height: 180, data: { label: 'E2E Diagram', title: 'E2E Diagram', mermaidCode: 'flowchart TD\\n  A --> B' } });
        s.setViewport({ x: 0, y: 0, zoom: 1 });
        s.setSelectedNodes([shapeId]);
        return { textId, shapeId, frameId, mindmapId, diagramId };
      })()
    `,
    returnByValue: true,
  });

  const ids = setupRes.result?.result?.value;
  if (!ids?.shapeId) {
    throw new Error('Failed to create Issue #74 test nodes');
  }
  await new Promise((r) => setTimeout(r, 200));

  // Open Text Style Palette on ShapeNode and exercise S/M/L/XL, +/-, numeric input, custom color, 6-way align
  const paletteRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const btn = document.querySelector('[data-testid="action-style-text"]');
        if (!btn) return { ok: false, reason: 'missing action-style-text' };
        btn.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!paletteRes.result?.result?.value?.ok) {
    throw new Error(`Could not open text style palette: ${JSON.stringify(paletteRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 120));

  const interactRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const palette = document.querySelector('[data-testid="style-text-palette"]');
        if (!palette) return { ok: false, reason: 'palette not rendered' };

        const incBtn = palette.querySelector('[data-testid="font-size-increase"]');
        const decBtn = palette.querySelector('[data-testid="font-size-decrease"]');
        const numInput = palette.querySelector('[data-testid="font-size-input"]');
        const colorInput = palette.querySelector('[data-testid="text-color-custom"]');
        const alignRight = palette.querySelector('[data-testid="text-align-right"]');
        const vAlignBottom = palette.querySelector('[data-testid="vertical-align-bottom"]');

        if (!incBtn || !decBtn || !numInput || !colorInput || !alignRight || !vAlignBottom) {
          return { ok: false, reason: 'missing controls in palette' };
        }

        incBtn.click();
        decBtn.click();

        // Set numeric input to 26 via React native setter
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        setter.call(numInput, '26');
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
  if (!interactRes.result?.result?.value?.ok) {
    throw new Error(`Failed interacting with text style palette: ${JSON.stringify(interactRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 150));

  // Verify ShapeNode store + DOM
  const shapeVerify = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const d = s.nodes['${ids.shapeId}']?.data;
        return {
          fontSize: d?.fontSize,
          color: d?.color,
          textAlign: d?.textAlign,
          verticalAlign: d?.verticalAlign,
        };
      })()
    `,
    returnByValue: true,
  });
  const sv = shapeVerify.result?.result?.value;
  if (sv?.fontSize !== 26 || sv?.color !== '#10b981' || sv?.textAlign !== 'right' || sv?.verticalAlign !== 'bottom') {
    throw new Error(`ShapeNode style mismatch: ${JSON.stringify(sv)}`);
  }

  // Apply unified styles via Floating Action Bar across Text, Frame, MindMap, and Diagram
  for (const [label, nodeId, selector] of [
    ['TextNode', ids.textId, `[data-id="${ids.textId}"] p, [data-id="${ids.textId}"] textarea`],
    ['FrameNode', ids.frameId, `[data-testid="frame-title-text"]`],
    ['MindMapNode', ids.mindmapId, `[data-testid="mindmap-title-${ids.mindmapId}"]`],
    ['DiagramNode', ids.diagramId, `[data-testid="diagram-title"]`],
  ]) {
    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const s = window.__CREATIVE_NEURO_STORE__.getState();
          s.setSelectedNodes(['${nodeId}']);
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 300));

    const res = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const barBtn = document.querySelector('[data-testid="action-style-text"]');
          if (!barBtn) return { ok: false, reason: 'no action-style-text for ${label}' };
          barBtn.click();
          return { ok: true };
        })()
      `,
      returnByValue: true,
    });
    if (!res.result?.result?.value?.ok) {
      throw new Error(`Floating bar failed for ${label}: ${JSON.stringify(res.result?.result?.value)}`);
    }
    await new Promise((r) => setTimeout(r, 80));

    await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const palette = document.querySelector('[data-testid="style-text-palette"]');
          palette.querySelector('[data-testid="font-size-24"]').click();
          palette.querySelector('[data-testid="text-align-center"]').click();
          palette.querySelector('[data-testid="vertical-align-top"]').click();
          const colorInput = palette.querySelector('[data-testid="text-color-custom"]');
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(colorInput, '#f43f5e');
          colorInput.dispatchEvent(new Event('input', { bubbles: true }));
          colorInput.dispatchEvent(new Event('change', { bubbles: true }));
        })()
      `,
    });
    await new Promise((r) => setTimeout(r, 300));

    const check = await pageSend('Runtime.evaluate', {
      expression: `
        (() => {
          const s = window.__CREATIVE_NEURO_STORE__.getState();
          const d = s.nodes['${nodeId}']?.data;
          const el = document.querySelector('${selector}');
          const cs = el ? getComputedStyle(el) : null;
          return {
            storeFontSize: d?.fontSize,
            storeColor: d?.color,
            storeTextAlign: d?.textAlign,
            storeVerticalAlign: d?.verticalAlign,
            domFound: Boolean(el),
            domFontSize: cs?.fontSize,
            domTextAlign: cs?.textAlign,
          };
        })()
      `,
      returnByValue: true,
    });
    const c = check.result?.result?.value;
    if (
      c?.storeFontSize !== 24 ||
      c?.storeColor !== '#f43f5e' ||
      c?.storeTextAlign !== 'center' ||
      c?.storeVerticalAlign !== 'top' ||
      !c?.domFound ||
      c?.domFontSize !== '24px' ||
      c?.domTextAlign !== 'center'
    ) {
      throw new Error(`${label} E2E verification failed: ${JSON.stringify(c)}`);
    }
  }

  console.log('  ✓ Issue #74 E2E verified across Shape, Text, Frame, MindMap, and Diagram');
}
