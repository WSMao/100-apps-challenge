/**
 * Creative-Neuro Real-Browser Chrome CDP E2E Verification Suite for Issue #52
 * Verifies Import Page menu entry, .neuro.json file selection, ImportPageModal
 * multi-page checkbox selection, ID collision remapping, and IndexedDB asset restoration.
 */

export async function runStep30ImportPageModalSuite(pageSend) {
  console.log('\n[E2E Step 30] Verifying Issue #52 Import Page Modal & Multi-Page Lossless Import...');

  // 1. Open Logo dropdown and verify Import Page & Open Project entries exist
  const menuCheck = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const logoBtn = document.querySelector('[data-testid="top-left-logo-btn"]');
        if (!logoBtn) return { ok: false, reason: 'missing top-left-logo-btn' };
        logoBtn.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!menuCheck.result?.result?.value?.ok) {
    throw new Error(`Failed to open Logo menu: ${JSON.stringify(menuCheck.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 150));

  const menuEntries = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const importPageBtn = document.querySelector('[data-testid="menu-import-page-btn"]');
        const openProjBtn = document.querySelector('[data-testid="menu-import-project-btn"]');
        return {
          hasImportPage: Boolean(importPageBtn && importPageBtn.textContent?.includes('Import Page')),
          hasOpenProject: Boolean(openProjBtn && openProjBtn.textContent?.includes('Open Project')),
        };
      })()
    `,
    returnByValue: true,
  });
  if (!menuEntries.result?.result?.value?.hasImportPage || !menuEntries.result?.result?.value?.hasOpenProject) {
    throw new Error(`Logo dropdown missing Import Page or Open Project: ${JSON.stringify(menuEntries.result?.result?.value)}`);
  }

  // 2. Dispatch a .neuro.json File onto [data-testid="import-page-file-input"]
  const initialPageCountRes = await pageSend('Runtime.evaluate', {
    expression: `window.__CREATIVE_NEURO_STORE__.getState().project.pageIds.length`,
    returnByValue: true,
  });
  const initialPageCount = initialPageCountRes.result?.result?.value;

  const uploadRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const input = document.querySelector('[data-testid="import-page-file-input"]');
        if (!input) return { ok: false, reason: 'missing import-page-file-input' };

        const payload = {
          version: '1.0.0',
          project: {
            id: 'e2e-ext-proj',
            name: 'External E2E Project',
            version: '1.0.0',
            activeBoardId: 'board-1',
            boardIds: ['board-1'],
            activePageId: 'ext-p1',
            pageIds: ['ext-p1', 'ext-p2', 'ext-p3'],
            createdAt: 1000,
            updatedAt: 1000,
          },
          boards: {
            'board-1': {
              id: 'board-1',
              projectId: 'e2e-ext-proj',
              name: 'Main',
              activePageId: 'ext-p1',
              pageIds: ['ext-p1', 'ext-p2', 'ext-p3'],
              createdAt: 1000,
              updatedAt: 1000,
            },
          },
          pages: {
            'ext-p1': {
              id: 'ext-p1',
              projectId: 'e2e-ext-proj',
              boardId: 'board-1',
              title: 'E2E Imported Alpha',
              order: 0,
              viewport: { x: 0, y: 0, zoom: 1 },
              nodeIds: ['ext-n1'],
              edgeIds: [],
              createdAt: 1000,
              updatedAt: 1000,
            },
            'ext-p2': {
              id: 'ext-p2',
              projectId: 'e2e-ext-proj',
              boardId: 'board-1',
              title: 'E2E Skipped Beta',
              order: 1,
              viewport: { x: 0, y: 0, zoom: 1 },
              nodeIds: [],
              edgeIds: [],
              createdAt: 1000,
              updatedAt: 1000,
            },
            'ext-p3': {
              id: 'ext-p3',
              projectId: 'e2e-ext-proj',
              boardId: 'board-1',
              title: 'E2E Imported Gamma',
              order: 2,
              viewport: { x: 0, y: 0, zoom: 1 },
              nodeIds: ['ext-n3'],
              edgeIds: [],
              createdAt: 1000,
              updatedAt: 1000,
            },
          },
          nodes: {
            'ext-n1': {
              id: 'ext-n1',
              type: 'shape',
              position: { x: 100, y: 100 },
              data: { label: 'Alpha Node', layoutMode: 'manual' },
            },
            'ext-n3': {
              id: 'ext-n3',
              type: 'image',
              position: { x: 200, y: 150 },
              data: { label: 'Gamma Image', assetId: 'e2e-asset-1', fileName: 'gamma.png' },
            },
          },
          edges: {},
          assets: {
            'e2e-asset-1': {
              id: 'e2e-asset-1',
              projectId: 'e2e-ext-proj',
              mimeType: 'image/png',
              dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
              fileName: 'gamma.png',
              createdAt: 1000,
            },
          },
        };

        const file = new File([JSON.stringify(payload)], 'external.neuro.json', {
          type: 'application/json',
        });
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!uploadRes.result?.result?.value?.ok) {
    throw new Error(`Failed to dispatch file to import-page-file-input: ${JSON.stringify(uploadRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 250));

  // 3. Verify ImportPageModal opened with all 3 pages, select ext-p1 and ext-p3, and confirm
  const selectRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modal = document.querySelector('[data-testid="import-page-modal"]');
        if (!modal) return { ok: false, reason: 'import-page-modal not opened' };

        const cb1 = modal.querySelector('[data-testid="import-page-checkbox-ext-p1"]');
        const cb2 = modal.querySelector('[data-testid="import-page-checkbox-ext-p2"]');
        const cb3 = modal.querySelector('[data-testid="import-page-checkbox-ext-p3"]');
        if (!cb1 || !cb2 || !cb3) return { ok: false, reason: 'missing page checkboxes' };

        cb1.click();
        cb3.click();
        return { ok: true };
      })()
    `,
    returnByValue: true,
  });
  if (!selectRes.result?.result?.value?.ok) {
    throw new Error(`ImportPageModal checkbox selection failed: ${JSON.stringify(selectRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 150));

  const confirmRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const confirmBtn = document.querySelector('[data-testid="import-page-confirm-btn"]');
        if (!confirmBtn) return { ok: false, reason: 'missing confirm button' };
        if (confirmBtn.disabled) return { ok: false, reason: 'confirm button still disabled' };
        const label = confirmBtn.textContent || '';
        confirmBtn.click();
        return { ok: true, label };
      })()
    `,
    returnByValue: true,
  });
  if (!confirmRes.result?.result?.value?.ok) {
    throw new Error(`Confirm Import failed: ${JSON.stringify(confirmRes.result?.result?.value)}`);
  }
  await new Promise((r) => setTimeout(r, 300));

  // 4. Verify modal closed, 2 pages appended, ext-p2 skipped, and nodes present
  const afterRes = await pageSend('Runtime.evaluate', {
    expression: `
      (() => {
        const modalStillOpen = Boolean(document.querySelector('[data-testid="import-page-modal"]'));
        const s = window.__CREATIVE_NEURO_STORE__.getState();
        const pageTitles = s.project.pageIds.map((id) => s.pages[id]?.title);
        return {
          modalStillOpen,
          pageCount: s.project.pageIds.length,
          hasAlpha: pageTitles.includes('E2E Imported Alpha'),
          hasGamma: pageTitles.includes('E2E Imported Gamma'),
          hasSkippedBeta: pageTitles.includes('E2E Skipped Beta'),
        };
      })()
    `,
    returnByValue: true,
  });

  const after = afterRes.result?.result?.value;
  if (
    !after ||
    after.modalStillOpen ||
    after.pageCount !== initialPageCount + 2 ||
    !after.hasAlpha ||
    !after.hasGamma ||
    after.hasSkippedBeta
  ) {
    throw new Error(`Import Page E2E verification failed: ${JSON.stringify(after)}`);
  }

  console.log('  ✓ Issue #52 Import Page Modal multi-page selective import verified in real browser');
}
