/**
 * Creative-Neuro Workspace - Page Auto Layout Controls (#115)
 * Path: src/components/workspace/PageAutoLayoutControls.tsx
 *
 * The Header's single integrated layout control for the active Page: the same Auto Layout button + Pop-out
 * Menu the Diagram uses (shared `AutoLayoutControlsBase`), bound to the Page's persisted layout settings.
 */

import React from 'react';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { resolvePageLayoutSettings } from '../../engine/index.ts';
import {
  AutoLayoutControlsBase,
  type AutoLayoutActions,
  type AutoLayoutSettings,
} from '../diagram/AutoLayoutControlsBase.tsx';

export interface PageAutoLayoutControlsProps {
  isDark: boolean;
  initialMenuOpen?: boolean;
}

export const PageAutoLayoutControls: React.FC<PageAutoLayoutControlsProps> = ({
  isDark,
  initialMenuOpen = false,
}) => {
  const activePageId = useProjectStore((s) => s.activePageId);
  const page = useProjectStore((s) => s.pages[s.activePageId]);
  const autoLayoutPage = useProjectStore((s) => s.autoLayoutPage);
  const setPageLayoutDirection = useProjectStore((s) => s.setPageLayoutDirection);
  const setPageLayoutSpacing = useProjectStore((s) => s.setPageLayoutSpacing);
  const setPageConnectorRouting = useProjectStore((s) => s.setPageConnectorRouting);
  const setPageFloatingLayout = useProjectStore((s) => s.setPageFloatingLayout);
  const setPageLineJump = useProjectStore((s) => s.setPageLineJump);
  const setPageContinuousLayout = useProjectStore((s) => s.setPageContinuousLayout);

  const resolved = resolvePageLayoutSettings(page);
  const settings: AutoLayoutSettings = {
    orientation: resolved.layoutDirection,
    spacing: resolved.layoutSpacing,
    routing: resolved.connectorRouting,
    floating: resolved.floatingLayout,
    lineJump: resolved.lineJump,
    continuous: resolved.continuousLayout,
  };
  const actions: AutoLayoutActions = {
    run: () => autoLayoutPage(),
    setOrientation: (v) => setPageLayoutDirection(v, activePageId),
    setSpacing: (v) => setPageLayoutSpacing(v, activePageId),
    setRouting: (v) => setPageConnectorRouting(v, activePageId),
    setFloating: (v) => setPageFloatingLayout(v, activePageId),
    setLineJump: (v) => setPageLineJump(v, activePageId),
    setContinuous: (v) => setPageContinuousLayout(v, activePageId),
  };

  return (
    <AutoLayoutControlsBase
      settings={settings}
      actions={actions}
      isDark={isDark}
      disabled={!page}
      variant="focus"
      initialMenuOpen={initialMenuOpen}
      autoTestId="auto-layout-btn"
      menuBtnTestId="auto-layout-menu-btn"
      popoverTestId="page-auto-layout-popover"
      popoverClassName="z-[10000]"
    />
  );
};
