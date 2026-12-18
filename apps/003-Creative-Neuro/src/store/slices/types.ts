/**
 * Creative-Neuro Phase 1 Store Subsystem - Slices & Store Types
 * Path: src/store/slices/types.ts
 */

import type {
  Node,
  Edge,
  NodeChange,
  EdgeChange,
  Connection,
  Viewport,
} from '@xyflow/react';

import type {
  Project,
  Board,
  Page,
  NeuroNode,
  NeuroEdge,
  NeuroEdgeData,
  NeuroNodeData,
  NeuroNodeType,
  ShapeType,
  ToolMode,
  Point,
  ThemeMode,
  SpawnDirection,
  ProjectSummary,
  ProjectLocation,
  FlowDirection,
  EdgeRoutingType,
  DiagramFloatingLayout,
  ElkSpacingPreset,
  DiagramOrientation,
  SelectionFilter,
  NodeStyle,
  MindMapDocument,
  MindMapInteractionMode,
  MindMapViewport,
} from '../../types/index.ts';
import type {
  AlignmentActionType,
  AlignmentGuide,
  AddMindMapInnerNodeOptions,
  AddMindMapConnectorParams,
  MindMapDragPreview,
} from '../../engine/index.ts';
import type { MindMapLayoutDirection, MindMapThemeConfig } from '../../types/index.ts';
import type {
  CanvasPasteOptions,
  NodeClipboardPayload,
  NodeClipPasteOutcome,
  NodeClipScope,
} from '../../utils/nodeClipboard.ts';

export interface ActiveMindMapSelection {
  mindmapPath: string[];
  nodeIds: string[];
  edgeIds: string[];
  summaryIds: string[];
  boundaryIds: string[];
  editingItemId: string | null;
  editingInitialValue?: string | null;
}

export interface ActiveDiagramSelection {
  diagramPath: string[];
  nodeIds: string[];
  edgeIds: string[];
  editingItemId: string | null;
  editingInitialValue?: string | null;
  /** Connector whose attached text label is being edited (double-click on a Connector, #54/#89). */
  editingEdgeId?: string | null;
  /** Logical Group entered for in-group individual editing (double-click a member, #89). */
  editingGroupId?: string | null;
}

export interface PureMermaidPendingWarning {
  diagramPath: string[];
  diagramId: string;
  outOfScopeNodeIds: string[];
}

export interface FocusedNestedDiagramTarget {
  mindmapPath: string[];
  nodeId: string;
}

export type { ProjectRecord } from '../../types/projectRecord.ts';
import type { ProjectDetails, ProjectRecord } from '../../types/projectRecord.ts';
import type { PageObjectsLayout } from './pageLayout.ts';

export interface ProjectState {
  // --- Persistent Graph State (Tracked by Zundo) ---
  project: Project;
  boards: Record<string, Board>;
  pages: Record<string, Page>;
  nodes: Record<string, NeuroNode>;
  edges: Record<string, NeuroEdge>;
  activePageId: string;

  // --- Persistent, NOT tracked by Zundo (undo must never revert it) ---
  projectLocation: ProjectLocation;

  // --- Ephemeral UI State (Excluded from Zundo) ---
  toolMode: ToolMode;
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  focusedDiagramId: string | null;
  /** Full Focus path `[topLevelDiagramId, ...nestedDiagramIds]`; `[]` when no Diagram is focused. */
  focusedDiagramPath: string[];
  focusedMindMapId: string | null;
  focusedMindMapPath: string[];
  activeMindMapSelection: ActiveMindMapSelection | null;
  activeDiagramSelection: ActiveDiagramSelection | null;
  pureMermaidPendingWarning: PureMermaidPendingWarning | null;
  focusedNestedDiagramTarget: FocusedNestedDiagramTarget | null;
  hoveredNodeId: string | null;
  hoveredGroupId: string | null;
  editingGroupId: string | null;
  editingNodeId: string | null;
  editingEdgeId: string | null;
  editingInitialValue: string | null;
  isDragging: boolean;
  isResizing: boolean;
  alignmentGuides: AlignmentGuide[];

  // --- Requirements State ---
  themeMode: ThemeMode;
  lastDirection: SpawnDirection;
  connectorSourceNodeId: string | null;
  defaultEdgeRoutingType: EdgeRoutingType;
  toolFeedback: { message: string; routingType?: EdgeRoutingType; timestamp: number; x?: number; y?: number } | null;
  availableProjects: ProjectSummary[];
  selectionFilter: SelectionFilter;
  lastCreatedNodeType: NeuroNodeType;
  lastCreatedShapeType: ShapeType;
  lastCreatedDiagramKind: 'flowchart' | 'mindmap';
}

export interface ProjectActions {
  // Required Core Actions
  setProject: (
    project: ProjectRecord | Project,
    pages?: Record<string, Page>,
    nodes?: Record<string, NeuroNode>,
    edges?: Record<string, NeuroEdge>,
    boards?: Record<string, Board>
  ) => void;
  addPage: (name?: string) => string;
  importPages: (
    pagesToAdd: Page[],
    nodesToAdd: Record<string, NeuroNode>,
    edgesToAdd: Record<string, NeuroEdge>
  ) => void;
  setActivePage: (pageId: string) => void;
  addNode: (
    node: Omit<Partial<NeuroNode>, 'data'> & {
      type?: NeuroNodeType;
      data?: Partial<NeuroNodeData>;
    }
  ) => string;
  updateNodePosition: (id: string, position: Point) => void;
  /**
   * Moves and/or resizes a Page node in one write (`position` is relative to its parent Frame, as
   * stored). Like the end of a manual drag, connected Connectors drop their hand-placed step route.
   * Does not check Lock; callers do.
   */
  setNodeBounds: (id: string, bounds: { position?: Point; width?: number; height?: number }) => void;
  /**
   * The end of a manual drag for Page nodes already moved: each joins the innermost expanded Frame
   * under its center, or leaves its Frame when its center is outside (Frame-relative position,
   * Z-Order above the Frame, Frame auto-growth). Does not check Lock; callers do.
   */
  dropNodesIntoFrames: (ids: string[]) => void;
  /**
   * Puts Page nodes directly into the Frame `frameId` (moving those not over it inside), or with
   * `null` takes them out onto the Page (beside their Frame), with the drag-in / drag-out result.
   * Does not check Lock, Frame cycles or folded Frames; callers do.
   */
  moveNodesToFrame: (ids: string[], frameId: string | null) => void;
  updateNodeData: (id: string, data: Partial<NeuroNodeData>) => void;
  batchUpdateNodeData: (ids: string[], data: Partial<NeuroNodeData>) => void;
  removeNode: (id: string) => void;
  addEdge: (edge: Omit<NeuroEdge, 'id'> & { id?: string }) => string;
  updateEdgeData: (id: string, data: Partial<NeuroEdgeData>) => void;
  batchUpdateEdgeData: (ids: string[], data: Partial<NeuroEdgeData>) => void;
  reconnectEdge: (edgeId: string, newConnection: Connection) => void;
  removeEdge: (id: string) => void;
  undo: () => void;
  redo: () => void;
  addConnectedNode: (
    node: Omit<Partial<NeuroNode>, 'data'> & {
      type?: NeuroNodeType;
      data?: Partial<NeuroNodeData>;
    },
    edge?: Omit<NeuroEdge, 'id'> & { id?: string }
  ) => { nodeId: string; edgeId?: string };
  batchDelete: (nodeIds?: string[], edgeIds?: string[]) => void;

  // Extended React Flow & Workspace Actions
  onNodesChange: (changes: NodeChange<Node>[]) => void;
  onEdgesChange: (changes: EdgeChange<Edge>[]) => void;
  onConnect: (connection: Connection) => void;
  deleteNodes: (ids: string[]) => void;
  deleteFrameWithContent: (frameId: string) => void;
  deleteEdges: (ids: string[]) => void;
  deletePage: (pageId: string) => void;
  hidePage: (pageId: string) => void;
  reopenPage: (pageId: string, activate?: boolean) => void;
  updatePageTitle: (pageId: string, title: string) => void;
  reorderPageTabs: (sourcePageId: string, targetPageId: string) => void;
  duplicatePage: (pageId: string) => string | null;
  pastePagePayload: (
    payload: import('../../utils/pageClipboard.ts').PageClipboardPayload,
    options?: {
      insertAfterPageId?: string;
      database?: import('../../db/index.ts').CreativeNeuroDB;
    }
  ) => Promise<string | null>;
  movePageToProject: (
    pageId: string,
    targetProjectId: string,
    database?: import('../../db/index.ts').CreativeNeuroDB
  ) => Promise<boolean>;
  setPageLineJump: (enabled: boolean, pageId?: string) => void;
  togglePageLineJump: (pageId?: string) => void;
  /** #115 Page Auto Layout settings. Direction / Spacing / Floating re-run the layout while Continuous is on. */
  setPageLayoutDirection: (direction: DiagramOrientation, pageId?: string) => void;
  setPageContinuousLayout: (enabled: boolean, pageId?: string) => void;
  setPageFloatingLayout: (floating: DiagramFloatingLayout, pageId?: string) => void;
  setPageConnectorRouting: (routing: EdgeRoutingType, pageId?: string) => void;
  setPageLayoutSpacing: (spacing: ElkSpacingPreset, pageId?: string) => void;
  setViewport: (pageId: string, viewport: Viewport) => void;
  setToolMode: (mode: ToolMode) => void;
  setToolFeedback: (
    feedback: { message: string; routingType?: EdgeRoutingType; timestamp: number } | null
  ) => void;
  setSelectedNodes: (ids: string[]) => void;
  setSelectedEdges: (ids: string[]) => void;
  setEditingNodeId: (id: string | null, initialValue?: string | null) => void;
  setEditingEdgeId: (id: string | null) => void;
  setFocusedDiagramId: (id: string | null) => void;
  /** Enters (or moves) Diagram Focus at a possibly nested path; `null` / `[]` leaves Focus. */
  setFocusedDiagramPath: (path: string[] | null) => void;
  setFocusedMindMapId: (id: string | null, path?: string[]) => void;
  setActiveMindMapSelection: (selection: ActiveMindMapSelection | null) => void;
  setFocusedNestedDiagramTarget: (target: FocusedNestedDiagramTarget | null) => void;
  updateMindMapDocument: (
    mindmapPath: string[],
    updater: (doc: MindMapDocument) => MindMapDocument,
    options?: { recordHistory?: boolean }
  ) => void;
  setMindMapMode: (mindmapPath: string[], mode: MindMapInteractionMode) => void;
  setMindMapViewport: (mindmapPath: string[], viewport: MindMapViewport) => void;
  addMindMapInnerNode: (
    mindmapPath: string[],
    options: AddMindMapInnerNodeOptions
  ) => string | null;
  addMindMapConnector: (
    mindmapPath: string[],
    params: AddMindMapConnectorParams
  ) => string | null;
  updateMindMapInnerNode: (
    mindmapPath: string[],
    nodeId: string,
    patch: Omit<Partial<NeuroNode>, 'data'> & { data?: Partial<NeuroNodeData> },
    options?: { recordHistory?: boolean }
  ) => void;
  /**
   * Renames the MindMap addressed by `mindmapPath`, wherever it lives: on the Page, in a Diagram
   * document (`[diagramId, ..., mindmapId]`) or nested in another MindMap.
   */
  setMindMapTitle: (mindmapPath: string[], title: string) => void;
  alignMindMapNodes: (
    mindmapPath: string[],
    nodeIds: string[],
    action: AlignmentActionType
  ) => void;
  updateMindMapInnerEdge: (
    mindmapPath: string[],
    edgeId: string,
    patch: Omit<Partial<NeuroEdge>, 'data'> & { data?: Partial<NeuroEdgeData> }
  ) => void;
  deleteMindMapSelection: (
    mindmapPath: string[],
    selection: {
      nodeIds?: string[];
      edgeIds?: string[];
      summaryIds?: string[];
      boundaryIds?: string[];
      deleteSubtree?: boolean;
    }
  ) => void;
  addMindMapChild: (
    mindmapPath: string[],
    parentId: string,
    labelOrOptions?:
      | string
      | {
          label?: string;
          type?: NeuroNodeType;
          shapeType?: ShapeType;
          width?: number;
          height?: number;
          data?: Partial<NeuroNodeData>;
        }
  ) => string | null;
  addMindMapSibling: (mindmapPath: string[], nodeId: string, label?: string) => string | null;
  setMindMapAutoLayout: (mindmapPath: string[], enabled: boolean) => void;
  setMindMapNodeLayout: (
    mindmapPath: string[],
    nodeId: string,
    layout: MindMapLayoutDirection
  ) => void;
  toggleMindMapNodeCollapse: (mindmapPath: string[], nodeId: string) => void;
  nudgeMindMapInnerNodes: (
    mindmapPath: string[],
    nodeIds: string[],
    dx: number,
    dy: number
  ) => void;
  /** Group drag (#110): moves a multi-selection (each with its subtree) as ONE history step. */
  moveMindMapNodeGroup: (
    mindmapPath: string[],
    nodeIds: string[],
    dx: number,
    dy: number
  ) => void;
  /** Group drop (#110): re-parent / re-order block / detach / plain move of a multi-selection as ONE history step. */
  commitMindMapGroupDragDrop: (
    mindmapPath: string[],
    nodeIds: string[],
    anchorId: string,
    preview: MindMapDragPreview,
    dx: number,
    dy: number
  ) => void;
  commitMindMapNodeDragDrop: (
    mindmapPath: string[],
    nodeId: string,
    preview: MindMapDragPreview,
    finalPosition?: Point
  ) => void;
  setMindMapMainRoot: (mindmapPath: string[], rootId: string) => void;
  focusMainRootInMindMap: (
    mindmapPath: string[],
    frameWidth: number,
    frameHeight: number
  ) => void;
  setMindMapTheme: (mindmapPath: string[], theme: MindMapThemeConfig) => void;
  addMindMapSummary: (
    mindmapPath: string[],
    siblingIds: string[],
    label?: string
  ) => string | null;
  assignNodeToMindMapSummary: (
    mindmapPath: string[],
    summaryId: string,
    nodeId: string
  ) => void;
  updateMindMapSummarySpan: (
    mindmapPath: string[],
    summaryId: string,
    previewRect: { x: number; y: number; width: number; height: number }
  ) => void;
  updateMindMapBoundarySpan: (
    mindmapPath: string[],
    boundaryId: string,
    previewRect: { x: number; y: number; width: number; height: number }
  ) => void;
  addMindMapBoundary: (
    mindmapPath: string[],
    siblingIds: string[],
    title?: string
  ) => string | null;
  updateMindMapBoundary: (
    mindmapPath: string[],
    boundaryId: string,
    patch: {
      title?: string;
      titleStyle?: import('../../types/index.ts').MindMapBoundaryTitleStyle;
      style?: Partial<NodeStyle>;
    }
  ) => void;
  importMermaidIntoMindMap: (
    mindmapPath: string[],
    code: string
  ) => { ok: boolean; error?: string };
  setMindMapMermaidRawTextOnly: (mindmapPath: string[], rawCode: string) => void;
  setMindMapMermaidSync: (mindmapPath: string[], enabled: boolean) => void;
  syncMindMapMermaidCode: (
    mindmapPath: string[],
    code: string
  ) => { ok: boolean; error?: string };
  setHoveredNodeId: (id: string | null) => void;
  setHoveredGroupId: (groupId: string | null) => void;
  setEditingGroupId: (groupId: string | null) => void;
  setAlignmentGuides: (guides: AlignmentGuide[]) => void;
  clearAlignmentGuides: () => void;
  alignSelectedNodes: (action: AlignmentActionType) => void;
  /** `alignSelectedNodes` for the given Page objects instead of the selection (canvas tools). */
  alignNodes: (nodeIds: string[], action: AlignmentActionType) => void;
  resetToSeed: () => void;

  // Requirements: OP-07, PM, TL, UI-04, FN
  setLastDirection: (dir: SpawnDirection) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setNodeLocked: (nodeId: string, locked: boolean) => void;
  batchSetNodeLocked: (nodeIds: string[], locked: boolean) => void;
  autoLayoutPage: (direction?: string) => void;
  /**
   * Where the Page Auto Layout of only these objects of the active Page would put them (unconnected
   * ones gathered; nothing else on the Page counts), without changing anything (#281). Null if none.
   */
  previewPageObjectsLayout: (ids: readonly string[]) => PageObjectsLayout | null;
  /** Applies a `previewPageObjectsLayout` result to the active Page; one Undo step. */
  applyPageObjectsLayout: (layout: PageObjectsLayout) => void;
  setDefaultEdgeRoutingType: (type: EdgeRoutingType) => void;
  handleConnectorNodeClick: (nodeId: string) => string | null;
  resetConnector: () => void;
  toggleNodeSelection: (nodeId: string) => void;
  bringToFront: (nodeIdOrIds: string | string[]) => void;
  sendToBack: (nodeIdOrIds: string | string[]) => void;
  bringForward: (nodeIdOrIds: string | string[]) => void;
  sendBackward: (nodeIdOrIds: string | string[]) => void;
  groupSelectedNodes: (title?: string) => string | null;
  /** Puts exactly `ids` (at least 2) in a new Logical Group and returns its id; null for fewer. */
  groupNodes: (ids: string[]) => string | null;
  ungroupNodes: (frameId: string) => void;
  setGroupStyle: (groupId: string, style: Partial<NodeStyle> | null) => void;
  captureNodesInFrame: (frameId: string) => string[];
  toggleFrameCollapse: (frameId: string) => void;

  // Project Management Actions (PM-01, PM-02)
  createProject: (name?: string) => string;
  switchProject: (projectId: string) => Promise<boolean>;
  setProjectLocation: (location: ProjectLocation) => void;
  /** Renames the project or changes its description. Not an undoable edit (#173, #175). */
  setProjectDetails: (details: ProjectDetails) => void;
  /** Deletes a stored project; refuses (false) the project open in this tab. */
  deleteProject: (projectId: string) => Promise<boolean>;
  refreshAvailableProjects: () => Promise<void>;

  // Selection Filter Actions
  setSelectionFilter: (filter: Partial<SelectionFilter>) => void;
  toggleSelectionFilterItem: (key: keyof SelectionFilter) => void;
  resetSelectionFilter: () => void;
  clearSelectionFilter: () => void;
  spawnNodeForLastCreatedType: (centerPos: Point) => string;

  /** Pastes a node clipboard payload into a Page / Diagram / MindMap as one Undo step (#99). */
  pasteNodeClip: (
    scope: NodeClipScope,
    clip: NodeClipboardPayload,
    anchor: Point,
    options?: CanvasPasteOptions
  ) => NodeClipPasteOutcome | null;

  // Diagram Container Actions (#82)
  updateDiagramDocument: (
    diagramIdOrPath: string | string[],
    updater: (doc: import('../../types/index.ts').DiagramDocument) => import('../../types/index.ts').DiagramDocument,
    options?: { recordHistory?: boolean; skipAutoMermaidSync?: boolean }
  ) => void;
  toggleDiagramMermaidPanel: (diagramIdOrPath: string | string[]) => void;
  setDiagramMermaidPanelOpen: (diagramIdOrPath: string | string[], open: boolean) => void;
  setDiagramMermaidPanelWidth: (diagramIdOrPath: string | string[], width: number) => void;
  setDiagramMermaidType: (
    diagramIdOrPath: string | string[],
    mermaidType: import('../../types/index.ts').MermaidDiagramType
  ) => void;
  requestDiagramPureMermaidMode: (
    diagramIdOrPath: string | string[],
    enabled: boolean
  ) => { ok: boolean; requiresConfirmation: boolean; outOfScopeNodeIds: string[] };
  confirmDiagramPureMermaidMode: (diagramIdOrPath: string | string[]) => void;
  cancelDiagramPureMermaidMode: () => void;
  setDiagramMermaidCode: (diagramIdOrPath: string | string[], code: string) => void;
  setDiagramMermaidSyncEnabled: (diagramIdOrPath: string | string[], enabled: boolean) => void;
  setDiagramMermaidFileName: (diagramIdOrPath: string | string[], fileName: string | undefined) => void;
  syncDiagramMermaidToCanvas: (
    diagramIdOrPath: string | string[],
    mermaidCode?: string
  ) => { ok: boolean; error?: string };
  syncDiagramCanvasToMermaid: (diagramIdOrPath: string | string[]) => string;
  setDiagramViewport: (
    diagramIdOrPath: string | string[],
    viewport: import('../../types/index.ts').DiagramViewport
  ) => void;
  setDiagramMode: (
    diagramIdOrPath: string | string[],
    mode: import('../../types/index.ts').DiagramInteractionMode
  ) => void;
  fitDiagramViewport: (
    diagramIdOrPath: string | string[],
    frameWidth: number,
    frameHeight: number
  ) => void;
  setActiveDiagramSelection: (selection: ActiveDiagramSelection | null) => void;
  /** Starts attached-label editing for a Connector on Page (`path === null`) or inside a Diagram. */
  beginConnectorLabelEdit: (path: string[] | null, edgeId: string) => void;
  addDiagramInnerNode: (
    diagramIdOrPath: string | string[],
    node: Omit<Partial<NeuroNode>, 'data'> & {
      type?: NeuroNodeType;
      data?: Partial<NeuroNodeData>;
    }
  ) => string | null;
  /** Atomically adds a node and its connecting Connector (single undo step), selecting the new node. */
  addDiagramConnectedNode: (
    diagramIdOrPath: string | string[],
    node: Omit<Partial<NeuroNode>, 'data'> & {
      type?: NeuroNodeType;
      data?: Partial<NeuroNodeData>;
    },
    edge: Omit<NeuroEdge, 'id' | 'target'> & { id?: string; target?: string }
  ) => { nodeId: string; edgeId: string } | null;
  updateDiagramInnerNode: (
    diagramIdOrPath: string | string[],
    innerNodeId: string,
    patch: Omit<Partial<NeuroNode>, 'data'> & { data?: Partial<NeuroNodeData> },
    options?: { recordHistory?: boolean }
  ) => void;
  batchUpdateDiagramInnerNodes: (
    diagramIdOrPath: string | string[],
    ids: string[],
    patch: Omit<Partial<NeuroNode>, 'data'> & { data?: Partial<NeuroNodeData> }
  ) => void;
  moveDiagramInnerNodes: (
    diagramIdOrPath: string | string[],
    updates: Array<{ id: string; position: Point }>
  ) => void;
  /** Resizes a Frame inside a Diagram and captures / releases objects like the Page (one undo step). */
  resizeDiagramFrame: (
    diagramIdOrPath: string | string[],
    frameId: string,
    bounds: { x: number; y: number; width: number; height: number }
  ) => void;
  /**
   * Puts inner objects into the Frame `frameId` (or out of every Frame with `null`) by id, with the
   * Page's rules (`moveNodesIntoFrame` / `moveNodesOutOfFrames`). Locked objects are skipped.
   */
  setDiagramInnerNodesFrame: (
    diagramIdOrPath: string | string[],
    ids: string[],
    frameId: string | null
  ) => void;
  /** Logical Group border / background style inside a Diagram; `null` resets it (Page `setGroupStyle`). */
  setDiagramGroupStyle: (
    diagramIdOrPath: string | string[],
    groupId: string,
    style: Partial<NodeStyle> | null
  ) => void;
  /** Frame Fold inside a Diagram (recursive hide, inner Frame fold state preserved). */
  toggleDiagramFrameFold: (diagramIdOrPath: string | string[], frameId: string) => void;
  addDiagramInnerEdge: (
    diagramIdOrPath: string | string[],
    edge: Omit<NeuroEdge, 'id'> & { id?: string }
  ) => string | null;
  updateDiagramInnerEdge: (
    diagramIdOrPath: string | string[],
    edgeId: string,
    patch: Omit<Partial<NeuroEdge>, 'data'> & { data?: Partial<NeuroEdgeData> }
  ) => void;
  deleteDiagramSelection: (
    diagramIdOrPath: string | string[],
    selection?: { nodeIds?: string[]; edgeIds?: string[] }
  ) => void;
  toggleDiagramInnerLock: (
    diagramIdOrPath: string | string[],
    nodeIds: string[]
  ) => void;
  groupDiagramInnerNodes: (
    diagramIdOrPath: string | string[],
    nodeIds: string[]
  ) => string | null;
  ungroupDiagramInnerNodes: (
    diagramIdOrPath: string | string[],
    targetIdOrGroupId: string
  ) => void;
  alignDiagramInnerNodes: (
    diagramIdOrPath: string | string[],
    nodeIds: string[],
    action: AlignmentActionType
  ) => void;
  nudgeDiagramInnerNodes: (
    diagramIdOrPath: string | string[],
    nodeIds: string[],
    dx: number,
    dy: number
  ) => void;
  runDiagramAutoLayout: (diagramIdOrPath: string | string[]) => void;
  setDiagramContinuousLayout: (
    diagramIdOrPath: string | string[],
    continuousLayout: boolean
  ) => void;
  setDiagramFloatingLayout: (
    diagramIdOrPath: string | string[],
    floatingLayout: DiagramFloatingLayout
  ) => void;
  setDiagramOrientation: (
    diagramIdOrPath: string | string[],
    diagramOrientation: DiagramOrientation
  ) => void;
  setDiagramFrameDirection: (
    diagramIdOrPath: string | string[],
    frameId: string,
    direction: DiagramOrientation | undefined
  ) => void;
  setDiagramLayoutSpacing: (
    diagramIdOrPath: string | string[],
    layoutSpacing: ElkSpacingPreset
  ) => void;
  setDiagramConnectorRouting: (
    diagramIdOrPath: string | string[],
    connectorRouting: EdgeRoutingType
  ) => void;
  setDiagramLineJumpsEnabled: (
    diagramIdOrPath: string | string[],
    lineJumpsEnabled: boolean
  ) => void;
}

export type ProjectStore = ProjectState & ProjectActions;

export type StoreSet = {
  (updater: (state: ProjectStore) => void, shouldReplace?: boolean): void;
  (nextState: Partial<ProjectStore>, shouldReplace?: boolean): void;
};

export type StoreGet = () => ProjectStore;


