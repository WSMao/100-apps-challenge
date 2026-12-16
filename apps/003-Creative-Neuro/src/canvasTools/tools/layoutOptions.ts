/**
 * Canvas Tools - the Auto Layout options shared by auto_layout_page and auto_layout_diagram
 * (and the Frame direction of the Diagram Frame tools)
 * Path: src/canvasTools/tools/layoutOptions.ts
 */
import type { DiagramFloatingLayout, DiagramOrientation, ElkSpacingPreset } from '../../types/index.ts';
import type { ToolSchema } from '../schema.ts';

export const DIRECTIONS = ['TB', 'LR', 'BT', 'RL'] as const satisfies readonly DiagramOrientation[];
export const SPACINGS = ['compact', 'normal', 'spacious'] as const satisfies readonly ElkSpacingPreset[];
/** The Floating Object setting (GLOSSARY): are objects without Connectors arranged too? */
export const SCOPES = ['leave', 'gather'] as const satisfies readonly DiagramFloatingLayout[];

export interface AutoLayoutOptions {
  direction?: DiagramOrientation;
  spacing?: ElkSpacingPreset;
  scope?: (typeof SCOPES)[number];
}

const directionDescription = 'Flow direction: TB top to bottom, LR left to right, BT bottom to top, RL right to left.';

/** The `direction` / `spacing` / `scope` parameters; `floatingNote` qualifies what counts as a Floating Object. */
export function autoLayoutOptionSchemas(floatingNote = ''): Record<keyof AutoLayoutOptions, ToolSchema> {
  return {
    direction: { type: 'string', enum: DIRECTIONS, description: directionDescription },
    spacing: { type: 'string', enum: SPACINGS, description: 'Space between objects.' },
    scope: {
      type: 'string',
      enum: SCOPES,
      description: `What happens to Floating Objects (objects without Connectors${floatingNote}): leave keeps them in place; gather arranges them into free space too.`,
    },
  };
}
