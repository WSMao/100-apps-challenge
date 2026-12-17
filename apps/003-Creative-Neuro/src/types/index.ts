/**
 * Creative-Neuro Phase 1 All-in-One Web MVP
 * Layer 1 Core Type System & Normalized Scene Graph Schema
 *
 * Conforms to:
 * - React Flow v12 (@xyflow/react)
 * - ELKjs layered layout engine (elkjs/lib/elk.bundled.js)
 * - CodeMirror 6 Mermaid AST parser & serializer
 * - Dexie.js v4 IndexedDB persistence
 * - Zundo temporal undo/redo history filtering
 */

import type { ImageGenerationRequest } from '../ai/image/types.ts';

// ============================================================================
// 1. Primitive & Geometric Types
// ============================================================================

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface BoundingBox extends Point, Size {}

export interface FreehandPoint {
  x: number;
  y: number;
  pressure?: number;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

// ============================================================================
// 2. Enums & Literal Unions
// ============================================================================

// Layout state is a single boolean `locked` on Canvas Objects (`NeuroNode.locked`),
// while Auto Layout controls live at the container level (Page & Diagram).

/**
 * Supported geometric shapes for flowchart and mindmap nodes.
 */
export type ShapeType =
  | 'rectangle'
  | 'rounded'
  | 'circle'
  | 'diamond'
  | 'cylinder'
  | 'database'
  | 'pill'
  | 'stadium'
  | 'subroutine'
  | 'note'
  | 'hexagon';

/**
 * Registered canvas node component types in React Flow.
 */
export type NeuroNodeType =
  | 'shape'
  | 'line'
  | 'text'
  | 'frame'
  | 'diagram'
  | 'mindmap'
  | 'freehand'
  | 'pageCard'
  | 'image';

/**
 * Workspace toolbar interaction modes.
 */
export type ToolMode =
  | 'select'
  | 'shape'
  | 'line'
  | 'text'
  | 'connect'
  | 'draw'
  | 'frame'
  | 'diagram'
  | 'mindmap'
  | 'image';

/**
 * Connector line rendering types.
 */
export type EdgeType = 'smoothstep' | 'bezier' | 'straight' | 'default';

export type EdgeRoutingType = 'smoothstep' | 'bezier' | 'straight';

/**
 * Diagram object interaction modes:
 * - 'embedded': Inline preview card on infinite canvas.
 * - 'focused': Full split-screen with CodeMirror 6 editor on left, camera focused on diagram.
 */
export type DiagramMode = 'embedded' | 'focused';
export type DiagramInteractionMode = 'reading' | 'editing';
export type MermaidDiagramType = 'flowchart' | 'sequence' | 'state' | 'class';

/** How Auto Layout treats Floating objects (no Connector attached): keep in place or gather into a free grid block. */
export type DiagramFloatingLayout = 'leave' | 'gather';

export interface DiagramViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface DiagramDocument {
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  viewport: DiagramViewport;
  mode: DiagramInteractionMode;
  diagramOrientation: DiagramOrientation;
  continuousLayout: boolean;
  /** Floating handling for Auto Layout; missing on legacy documents (treated as 'leave'). */
  floatingLayout: DiagramFloatingLayout;
  lineJumpsEnabled: boolean;
  connectorRouting: EdgeRoutingType;
  layoutSpacing: ElkSpacingPreset;
  mermaidPanelOpen: boolean;
  pureMermaidMode: boolean;
  mermaidType: MermaidDiagramType;
  mermaidCode?: string;
  mermaidSyncEnabled?: boolean;
  mermaidFileName?: string;
  /** Logical Group border / background styles inside this Diagram (same shape as `Page.groupStyles`). */
  groupStyles?: Record<string, NodeStyle>;
  /** Per-Diagram running number per Mermaid ID prefix (only increases; see engine/mermaid/mermaidId.ts). */
  mermaidIdCounters?: Record<string, number>;
  /** Mermaid panel width in px (drag its left edge). */
  mermaidPanelWidth?: number;
}

/**
 * Directional flow directive for Mermaid subgraphs and ELK layouts.
 */
export type DiagramOrientation = 'TB' | 'LR' | 'BT' | 'RL' | 'TD';
export type FlowDirection = DiagramOrientation;
export type MindMapLayoutDirection =
  | 'left-to-right'
  | 'right-to-left'
  | 'top-to-bottom'
  | 'bottom-to-top'
  | 'radial';
export type MindMapDirection = 'radial' | 'right' | 'down' | MindMapLayoutDirection;
export type MindMapInteractionMode = 'reading' | 'editing';
export type MindMapEdgeKind = 'branch' | 'connector';

export interface MindMapThemeLevelStyle {
  backgroundColor: string;
  borderColor: string;
  color: string;
  borderWidth?: number;
}

export interface MindMapThemeConfig {
  level1: MindMapThemeLevelStyle;
  level2: MindMapThemeLevelStyle;
  level3Plus: MindMapThemeLevelStyle;
}

export interface MindMapSummary {
  id: string;
  parentId: string | null;
  siblingIds: string[];
  summaryNodeId?: string;
  label?: string;
  style?: NodeStyle;
}

export interface MindMapBoundaryTitleStyle {
  backgroundColor?: string;
  color?: string;
  fontSize?: number;
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: VerticalAlign;
}

export interface MindMapBoundary {
  id: string;
  parentId: string | null;
  siblingIds: string[];
  title?: string;
  titleStyle?: MindMapBoundaryTitleStyle;
  style?: NodeStyle;
}

export interface MindMapViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface MindMapDocument {
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  summaries: MindMapSummary[];
  boundaries: MindMapBoundary[];
  mainRootId: string | null;
  autoLayout: boolean;
  defaultLayout: MindMapLayoutDirection;
  mode: MindMapInteractionMode;
  viewport: MindMapViewport;
  theme: MindMapThemeConfig;
  themeCustomized?: boolean;
  mermaidCode?: string;
  mermaidSyncEnabled?: boolean;
  mermaidRawMode?: boolean;
}

export type ThemeMode = 'light' | 'dark';
export type SpawnDirection = 'top' | 'right' | 'bottom' | 'left';

/**
 * Where a project's master copy lives (#133).
 * - `draft`: only in IndexedDB, no file yet.
 * - `file`: a local `.neuro.json`; `handle` is a FileSystemFileHandle when the browser supports it.
 * - `cloud`: the master copy is the signed-in user's project in the cloud database (#320, ADR-0010).
 * Kept outside `Project` so undo/redo (which tracks `project`) never reverts it.
 */
export type ProjectLocation =
  | { kind: 'draft' }
  | { kind: 'file'; fileName: string; handle?: unknown }
  | { kind: 'cloud' };

export function normalizeProjectLocation(value: unknown): ProjectLocation {
  if (value && typeof value === 'object') {
    const v = value as { kind?: unknown; fileName?: unknown; handle?: unknown };
    if (v.kind === 'file' && typeof v.fileName === 'string' && v.fileName) {
      return v.handle === undefined
        ? { kind: 'file', fileName: v.fileName }
        : { kind: 'file', fileName: v.fileName, handle: v.handle };
    }
  }
  if (value && typeof value === 'object' && (value as { kind?: unknown }).kind === 'cloud') {
    return { kind: 'cloud' };
  }
  return { kind: 'draft' };
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  pageCount: number;
  /** Empty when the project has none; missing only in summaries written before #174. */
  description?: string;
  locationKind?: ProjectLocation['kind'];
  /** For file projects: the file's name. */
  fileName?: string;
}

// ============================================================================
// 3. Styling & Presentation Types
// ============================================================================

export type VerticalAlign = 'top' | 'middle' | 'bottom';
export type ImageCaptionPosition = 'top' | 'bottom';
export type ImageCaptionOverflow = 'truncate' | 'wrap' | 'visible';

export interface NodeStyle {
  backgroundColor?: string;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: 'solid' | 'dashed' | 'dotted';
  color?: string;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: VerticalAlign;
  opacity?: number;
  strokeDasharray?: string;
  rotation?: number;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  arrowSize?: number;
}

export interface EdgeStyle {
  stroke?: string;
  strokeWidth?: number;
  strokeDasharray?: string;
  animated?: boolean;
}

// ============================================================================
// 4. Data Payloads (Node & Edge Data)
// ============================================================================

/**
 * The "pending new image" of an `Image` (spec #252, #288): a second Asset the user has not decided about.
 * The Image itself is unchanged until the user chooses the new image. Project data: saved, exported and
 * kept by the Asset sweep like `assetId`.
 */
export interface PendingImage {
  assetId: string;
  fileName?: string;
  /** Natural size in px of the pending image. */
  naturalWidth: number;
  naturalHeight: number;
}

export interface NeuroNodeData {
  label: string;
  /** Short stable Mermaid ID alias (e.g. rec_1); absent => the canvas object id is used. */
  mermaidId?: string;
  shapeType?: ShapeType;
  locked?: boolean;

  // Visual & Presentation Styling
  style?: NodeStyle;
  color?: string;
  backgroundColor?: string;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: 'solid' | 'dashed' | 'dotted';
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  textAlign?: 'left' | 'center' | 'right';
  verticalAlign?: VerticalAlign;
  opacity?: number;
  rotation?: number;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  arrowSize?: number;

  // Diagram Node & Standalone MindMap properties (Mermaid DSL & MindMap Object)
  mermaidCode?: string;
  diagramMode?: DiagramMode;
  diagramKind?: 'flowchart' | 'mindmap';
  diagramOrientation?: DiagramOrientation;
  mindMapDirection?: MindMapDirection;
  isMindMapRoot?: boolean;
  isMainRoot?: boolean;
  isFloating?: boolean;
  isSummaryNode?: boolean;
  summaryId?: string;
  mindMapLayout?: MindMapLayoutDirection;
  mindMapCollapsed?: boolean;
  mindMapStyleOverrides?: string[];
  mindmap?: MindMapDocument;
  diagram?: DiagramDocument;
  continuousLayout?: boolean;
  isFocused?: boolean;
  lineJump?: boolean;

  // Freehand Doodle specific properties (perfect-freehand)
  freehandPoints?: FreehandPoint[];
  points?: Array<[number, number, number?]>; // [x, y, pressure?]
  strokeColor?: string;
  strokeWidth?: number;

  // Frame / Subgraph specific properties
  title?: string;
  collapsed?: boolean;
  minWidth?: number;
  minHeight?: number;
  direction?: DiagramOrientation;

  // Logical Grouping property (FN-04)
  groupId?: string;

  // Page Card specific properties (inter-page navigation)
  targetPageId?: string;

  // Image Node specific properties (IndexedDB Asset or external URL)
  assetId?: string;
  src?: string;
  alt?: string;
  fileName?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  objectFit?: 'contain' | 'cover' | 'fill';
  caption?: string;
  captionPosition?: ImageCaptionPosition;
  captionOverflow?: ImageCaptionOverflow;
  /** What an AI-generated Image was generated from (#292); only these can be regenerated (#288). */
  aiImage?: ImageGenerationRequest;
  /** A new image waiting for the user to choose or discard it (#288); see src/aiImages/pendingImage.ts. */
  pendingImage?: PendingImage;

  // Algorithmic flags
  isUnplaced?: boolean;
  customData?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PerimeterAnchor {
  side: 'top' | 'right' | 'bottom' | 'left';
  /** Normalized position along the side in [0, 1] (0.5 = center). */
  offset: number;
}

export interface ConnectorGeometry {
  /** Intermediate waypoints in flow coordinates for 'straight' (Line) connectors. */
  waypoints?: Point[];
  /** Pixel offset for the middle segment of 'smoothstep' (Step) connectors. */
  stepOffset?: number;
  /** Custom intermediate orthogonal corner points for multi-segment 'smoothstep' connectors. */
  stepPoints?: Point[];
  /** Custom cubic bezier control points in flow coordinates for 'bezier' (Curve) connectors. */
  controlPoint1?: Point;
  controlPoint2?: Point;
}

export type ConnectorLabelPlacement = 'on-line' | 'above' | 'below';

export interface NeuroEdgeData {
  label?: string;
  labelT?: number;
  labelPlacement?: ConnectorLabelPlacement;
  labelStyle?: NodeStyle;
  edgeKind?: MindMapEdgeKind;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  routingType?: EdgeRoutingType;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  color?: string;
  strokeWidth?: number;
  animated?: boolean;
  jumpArc?: boolean;
  jumpPoints?: Point[];
  sourceAnchor?: PerimeterAnchor;
  targetAnchor?: PerimeterAnchor;
  geometry?: ConnectorGeometry;
  [key: string]: unknown;
}

// ============================================================================
// 5. Scene Graph Entities (React Flow Compatible)
// ============================================================================

export interface NeuroNode {
  id: string;
  type: NeuroNodeType;
  position: Point;
  size?: Size;
  width?: number;
  height?: number;
  parentId?: string; // Container grouping (FrameNode / DiagramNode)
  extent?: 'parent';
  groupId?: string; // Logical Grouping (FN-04)
  locked?: boolean;
  data: NeuroNodeData;
  selected?: boolean;
  dragging?: boolean;
  measured?: { width?: number; height?: number };
  zIndex?: number;
  hidden?: boolean;
}

export interface NeuroEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string; // 'top' | 'right' | 'bottom' | 'left'
  targetHandle?: string;
  type?: EdgeType;
  label?: string;
  animated?: boolean;
  style?: EdgeStyle;
  data?: NeuroEdgeData;
}

// ============================================================================
// 6. Hierarchy Entities (Project -> Board -> Page)
// ============================================================================

export interface Page {
  id: string;
  projectId: string;
  boardId: string;
  title: string;
  name?: string; // Alias for title
  order: number;
  hidden?: boolean;
  viewport: Viewport;
  lineJump?: boolean;
  /**
   * #115 Page Auto Layout settings (parity with `DiagramDocument`). All optional so legacy Pages and
   * `.neuro.json` files load unchanged; read them through `resolvePageLayoutSettings`.
   */
  layoutDirection?: DiagramOrientation;
  continuousLayout?: boolean;
  floatingLayout?: DiagramFloatingLayout;
  connectorRouting?: EdgeRoutingType;
  layoutSpacing?: ElkSpacingPreset;
  nodeIds: string[];
  edgeIds: string[];
  nodes?: Record<string, NeuroNode>;
  edges?: Record<string, NeuroEdge>;
  groupStyles?: Record<string, NodeStyle>;
  createdAt: number;
  updatedAt: number;
}

export interface Board {
  id: string;
  projectId: string;
  name: string;
  description?: string;
  activePageId: string;
  pageIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  version: string;
  activeBoardId: string;
  boardIds: string[];
  activePageId: string;
  pageIds: string[];
  boards?: Record<string, Board>;
  pages?: Record<string, Page>;
  createdAt: number;
  updatedAt: number;
}

// ============================================================================
// 7. Aggregate & Serialized Schemas (Dexie & Export)
// ============================================================================

export interface SerializedAsset {
  id: string;
  projectId: string;
  mimeType: string;
  dataUrl: string;
  fileName?: string;
  width?: number;
  height?: number;
  createdAt: number;
}

export interface SerializedProjectPayload {
  version: string;
  project: Project;
  boards: Record<string, Board>;
  pages: Record<string, Page>;
  nodes: Record<string, NeuroNode>;
  edges: Record<string, NeuroEdge>;
  assets?: Record<string, SerializedAsset>;
  exportedAt: number;
}

export interface StoredNode extends NeuroNode {
  pageId: string;
}

export interface StoredEdge extends NeuroEdge {
  pageId: string;
}

// ============================================================================
// 8. Algorithmic Options & Interfaces (Cross-layer Contracts)
// ============================================================================

export type ElkSpacingPreset = 'compact' | 'normal' | 'spacious';

export interface ElkLayoutOptions {
  algorithm?: 'layered' | 'mrtree';
  direction?: 'RIGHT' | 'DOWN' | 'LEFT' | 'UP' | FlowDirection | string;
  nodeSpacing?: number;
  layerSpacing?: number;
}

export interface PlacementConfig {
  margin?: number;
  defaultWidth?: number;
  defaultHeight?: number;
  maxIterations?: number;
}

export interface LineSegment {
  p1: Point;
  p2: Point;
}

export interface JumpArc {
  crossingPoint: Point;
  startPoint: Point;
  endPoint: Point;
  t: number;
  radius: number;
  svgArcCommand: string;
}

export interface LineJumpConfig {
  jumpRadius?: number;
  endpointTolerance?: number;
  suppressColinear?: boolean;
}

export interface SelectionFilter {
  shape: boolean;
  text: boolean;
  edge: boolean;
  frame: boolean;
  diagram: boolean;
  image: boolean;
}
