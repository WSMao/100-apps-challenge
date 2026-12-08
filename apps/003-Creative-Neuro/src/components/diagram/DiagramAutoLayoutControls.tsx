/**
 * Creative-Neuro Diagram Subsystem - Diagram Auto Layout Controls
 * Path: src/components/diagram/DiagramAutoLayoutControls.tsx
 *
 * Shared between Page DiagramContainerBox header and FocusDiagramModal control bar. Adapts a
 * `DiagramDocument` to the shared `AutoLayoutControlsBase` (Auto Layout button with trigger flash and
 * Continuous highlight + Pop-out Menu with Line Jump, Connector Routing, Spacing, Continuous, Direction).
 */

import React from 'react';
import type { DiagramDocument } from '../../types/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import {
  AutoLayoutControlsBase,
  AUTO_LAYOUT_FLASH_MS,
  type AutoLayoutActions,
  type AutoLayoutSettings,
} from './AutoLayoutControlsBase.tsx';

export { AUTO_LAYOUT_FLASH_MS };

export interface DiagramAutoLayoutControlsProps {
  diagramPath: string[];
  doc: DiagramDocument;
  isDark: boolean;
  variant?: 'page' | 'focus';
  initialMenuOpen?: boolean;
  onAfterAutoLayout?: () => void;
}

export const DiagramAutoLayoutControls: React.FC<DiagramAutoLayoutControlsProps> = ({
  diagramPath,
  doc,
  isDark,
  variant = 'page',
  initialMenuOpen = false,
  onAfterAutoLayout,
}) => {
  const runDiagramAutoLayout = useProjectStore((s) => s.runDiagramAutoLayout);
  const setDiagramContinuousLayout = useProjectStore((s) => s.setDiagramContinuousLayout);
  const setDiagramFloatingLayout = useProjectStore((s) => s.setDiagramFloatingLayout);
  const setDiagramOrientation = useProjectStore((s) => s.setDiagramOrientation);
  const setDiagramLayoutSpacing = useProjectStore((s) => s.setDiagramLayoutSpacing);
  const setDiagramConnectorRouting = useProjectStore((s) => s.setDiagramConnectorRouting);
  const setDiagramLineJumpsEnabled = useProjectStore((s) => s.setDiagramLineJumpsEnabled);

  const diagramId = diagramPath[diagramPath.length - 1] || 'diagram';
  const settings: AutoLayoutSettings = {
    orientation: doc.diagramOrientation || 'TB',
    spacing: doc.layoutSpacing || 'normal',
    routing: doc.connectorRouting || 'smoothstep',
    floating: doc.floatingLayout === 'gather' ? 'gather' : 'leave',
    lineJump: Boolean(doc.lineJumpsEnabled),
    continuous: Boolean(doc.continuousLayout),
  };
  const actions: AutoLayoutActions = {
    run: () => runDiagramAutoLayout(diagramPath),
    setOrientation: (v) => setDiagramOrientation(diagramPath, v),
    setSpacing: (v) => setDiagramLayoutSpacing(diagramPath, v),
    setRouting: (v) => setDiagramConnectorRouting(diagramPath, v),
    setFloating: (v) => setDiagramFloatingLayout(diagramPath, v),
    setLineJump: (v) => setDiagramLineJumpsEnabled(diagramPath, v),
    setContinuous: (v) => setDiagramContinuousLayout(diagramPath, v),
  };

  return (
    <AutoLayoutControlsBase
      settings={settings}
      actions={actions}
      isDark={isDark}
      disabled={doc.mode === 'reading'}
      variant={variant}
      initialMenuOpen={initialMenuOpen}
      onAfterAutoLayout={onAfterAutoLayout}
      autoTestId={
        variant === 'focus' ? 'focus-diagram-auto-layout' : `diagram-auto-layout-${diagramId}`
      }
      menuBtnTestId={
        variant === 'focus'
          ? 'focus-diagram-auto-layout-menu-btn'
          : `diagram-auto-layout-menu-btn-${diagramId}`
      }
    />
  );
};
