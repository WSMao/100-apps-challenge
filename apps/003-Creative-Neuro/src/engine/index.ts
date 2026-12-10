/**
 * Creative-Neuro Algorithmic Subsystem
 * Layer 2 Zero-DOM Pure TypeScript Core Engines
 *
 * Exposes:
 * 1. Mermaid AST Parser, Serializer & Reconciliation Engine
 * 2. Hybrid ELKjs Layered Layout Engine
 * 3. Minkowski AABB Collision-Free Smart Placement Engine
 * 4. 2D Vector Cross-Product Line Jump Arc Geometry Engine
 */

// 1. Mermaid Engine
export {
  parseMermaid,
  parseNodeToken,
  validateFlowchartMermaidSyntax,
  type ParsedMermaidAST,
  type MermaidParsedNode,
  type MermaidParsedEdge,
  type MermaidParsedSubgraph,
  type MermaidSyntaxErrorDetail,
} from './mermaid/parser.ts';

export {
  serializeMermaid,
  formatNodeToken,
  formatEdgeToken,
  isMermaidFlowchartInScopeNodeType,
} from './mermaid/serializer.ts';

export {
  allocateMermaidId,
  getMermaidId,
  mermaidIdPrefixFor,
} from './mermaid/mermaidId.ts';

export {
  reconcileMermaidAST,
  type ReconcileOptions,
  type ReconcileResult,
} from './mermaid/reconciliation.ts';

export {
  MERMAID_TYPE_OPTIONS,
  MERMAID_TYPE_PREVIEWS,
  getMermaidTypePreview,
  isToolAllowedInPureMermaidMode,
  isNodeTypeInMermaidScope,
  findOutOfScopeDiagramNodes,
} from './mermaid/scope.ts';

// 1.5 Unified Diagram Pipeline Subsystem
export {
  DiagramPipeline,
  flattenNestedCoordinates,
  applyEdgeRouting,
  SPACING_PRESETS,
  type DiagramCompilationOptions,
  type DiagramCompilationResult,
  type DiagramPreviewNode,
  type DiagramPreviewEdge,
} from './diagram/diagramPipeline.ts';

export {
  withAbsolutePositions,
  excludeMovedDescendants,
  detachChildrenOfRemovedNodes,
  createDefaultDiagramDocument,
  createStandaloneDiagramPayload,
  computeDiagramViewportForFit,
  computeDiagramWheelViewport,
  resolveDiagramByPath,
  resolveActiveEditingDiagramPath,
  resolveFocusedDiagramPath,
  buildDiagramInnerNode,
  applyDiagramElkLayout,
  type DiagramWheelEventInput,
} from './diagram/diagramDocumentEngine.ts';

export {
  DEFAULT_PAGE_LAYOUT_SETTINGS,
  resolvePageLayoutSettings,
  applyPageAutoLayout,
  type PageLayoutSettings,
} from './diagram/pageLayoutEngine.ts';

// 2. ELK Layout Engine
export {
  calculateElkLayout,
  calculateElkLayoutSync,
  normalizeDirection,
  type ElkSubGraphFoldOptions,
} from './layout/elkEngine.ts';

// 3. Collision & Placement Engine
export {
  checkAABBCollision,
  getMinkowskiSumBox,
  isPointInBox,
  getBoundingBoxEnclosing,
} from './placement/collision.ts';

export {
  findCollisionFreePosition,
  findSiblingPosition,
  calculateFrameAutoGrowth,
  type PlacementDirection,
} from './placement/smartPlacement.ts';

// 4. Geometry & Line Jump Engine
export {
  crossProduct2D,
  findSegmentIntersection,
  type SegmentIntersection,
} from './geometry/lineIntersection.ts';

export {
  computeLineJumpsForSegment,
  calculateLineJumps,
} from './geometry/svgArc.ts';

export {
  LINE_SHIFT_SNAP_ANGLES,
  normalizeLineAngle,
  snapLineRotationAngle,
  computeLineEndpointDrag,
  getLineArrowPoints,
  type LineEndpointDragParams,
  type LineEndpointDragResult,
  type LineArrowPointsParams,
} from './geometry/lineShapeGeometry.ts';

export {
  GraphRoutingEngine,
  isPointInRect,
  lineSegmentsCross,
  isSegmentIntersectingRect,
  getNodeEndpoint,
  resolvePerimeterAnchorPoint,
  projectPointToNodePerimeter,
  isEdgeInSelectionRect,
  findEdgesInSelectionRect,
  computeJumpArcsForEdge,
  buildJumpSvgPath,
  sampleEdgePolyline,
  buildRoundedOrthogonalPath,
  buildConnectorGeometryPath,
  computeOrthogonalStepPolyline,
  updateSmoothstepSegment,
  getConnectorControlHandles,
  computeJumpArcsForPolyline,
  buildPolylineJumpSvgPath,
  computeSmartLabelPosition,
  evaluatePolylineAtT,
  projectPointOntoPolyline,
  computeLabelPositionWithPlacement,
  estimateConnectorLabelSize,
  type BoundingRect,
  type JumpArcData,
  type LeafRect,
  type HandleSide,
  type ConnectorGeometryPathResult,
  type ConnectorControlHandles,
} from './geometry/graphRoutingEngine.ts';

// 5. MindMap Mode Engine
export {
  resolveMindMapRootId,
  buildMindMapTree,
  calculateMindMapLayout,
  canAttachMindMapNode,
  attachMindMapNode,
  detachMindMapNode,
  swapMindMapNodes,
  findAttachTargetNode,
  serializeMindMapMermaid,
  parseMindMapMermaid,
  createMindMapDiagramPayload,
  type MindMapLayoutOptions,
  type MindMapLayoutResult,
  type MindMapTreeStructure,
} from './mindmap/mindmapEngine.ts';

export {
  DEFAULT_MINDMAP_THEME,
  MINDMAP_THEME_PRESETS,
  createDefaultMindMapTheme,
  getThemeStyleForLevel,
  normalizeMindMapLayoutDirection,
  createDefaultMindMapDocument,
  createStandaloneMindMapPayload,
  computeMindMapViewportForFit,
  computeMindMapViewportToCenterNode,
  computeMindMapWheelViewport,
  hasMindMapContentOverflow,
  resolveMindMapByPath,
  clientPointToMindMapWorld,
  getBranchEdges,
  getNodeDepthInMindMap,
  addNodeToMindMapDocument,
  addConnectorToMindMapDocument,
  updateNodeInMindMapDocument,
  alignMindMapNodesInDocument,
  updateEdgeInMindMapDocument,
  deleteSelectionFromMindMapDocument,
  getMindMapParentId,
  getMindMapChildrenIds,
  getMindMapSubtreeIds,
  getMindMapDescendantCount,
  layoutMindMapDocument,
  setNodeLayoutInMindMapDocument,
  recomputeCollapseVisibility,
  toggleNodeCollapseInMindMapDocument,
  nudgeInnerNodesInMindMapDocument,
  translateMindMapSubtree,
  translateMindMapNodeGroup,
  getMindMapGroupDragRoots,
  getMindMapGroupStructuralRoots,
  computeMindMapGroupDragPreview,
  commitMindMapGroupDragDrop,
  computeMindMapGroupLiveDragDocument,
  getMindMapGroupDragSlotNodes,
  getMindMapDragSlotNodes,
  computeMindMapDragPreview,
  commitMindMapDragDrop,
  computeMindMapLiveDragDocument,
  addMindMapChildNode,
  addMindMapSiblingNode,
  navigateMindMapSelection,
  setMainRootInMindMapDocument,
  applyThemeToMindMapDocument,
  resolveSiblingSpanSelection,
  computeMindMapSummaryBounds,
  computeMindMapBoundaryBounds,
  syncMindMapSummaryNodes,
  addSummaryToMindMapDocument,
  assignNodeToSummaryInMindMapDocument,
  addBoundaryToMindMapDocument,
  updateBoundaryInMindMapDocument,
  updateSummarySpanInMindMapDocument,
  updateBoundarySpanInMindMapDocument,
  computeNodePortPoint,
  buildMindMapEdgePath,
  computeMindMapMarqueeSelection,
  type MindMapSummaryBounds,
  type MindMapBoundaryBounds,
  type MindMapEdgePathGeometry,
  type MindMapMarqueeSelectionResult,
  type MindMapWheelEventInput,
  type ResolvedMindMapPath,
  type ViewportRectLike,
  type AddMindMapInnerNodeOptions,
  type AddMindMapChildOptions,
  type AddMindMapConnectorParams,
  type MindMapPortSide,
  type MindMapPortOptions,
  type MindMapDragPreviewKind,
  type MindMapDragPreview,
} from './mindmap/mindmapDocumentEngine.ts';

export {
  validateMindMapMermaidSyntax,
  parseStrictMindMapTree,
  serializeMindMapDocumentToMermaid,
  reconcileMermaidIntoMindMapDocument,
  importMermaidIntoMindMapDocument,
  type MermaidSyntaxValidationResult,
  type ParsedStrictMermaidNode,
} from './mindmap/mindmapMermaidSync.ts';

// 6. Alignment & Snapping Engine
export {
  calculateAlignmentPositions,
  computeDragSnap,
  computeResizeSnap,
  type AlignmentActionType,
  type AlignmentGuide,
  type SnapRect,
  type SnapOptions,
  type DragSnapResult,
  type ResizeSnapConstraints,
  type ResizeSnapResult,
} from './geometry/alignmentEngine.ts';

// Shared Interaction Layer (Page + Diagram Editing/Focus; scope + behavior policy)
export {
  resolveInteractionKey,
  createInteractionPolicy,
  createDiagramInteractionPolicy,
  isArrowKey,
  PAGE_INTERACTION_POLICY,
  DEFAULT_TOOL_KEYS,
  type InteractionScope,
  type InteractionScopeKind,
  type InteractionPolicy,
  type InteractionCommand,
  type InteractionKeyEvent,
  type ArrowKey,
  type ContainerEnterBehavior,
} from './interaction/interactionLayer.ts';

export {
  buildToolCreationPayload,
  buildLastCreatedTypePayload,
  CLICK_TO_CREATE_TOOLS,
  type NodeCreationPayload,
  type CreationContext,
} from './interaction/interactionCreate.ts';

export {
  OPPOSITE_SIDE,
  computeConnectPreview,
  nearestSide,
  sidePoint,
  type ConnectPreview,
  type ConnectPreviewInput,
} from './interaction/connectPreview.ts';

export {
  isConnectorEndpointNode,
  type ConnectorEnds,
} from './interaction/connectorEndpoints.ts';

export {
  computeSelectionBounds,
  resolveNodeAbsolutePosition,
} from './interaction/selectionBounds.ts';

export {
  FOCUS_DOUBLE_PRESS_WINDOW_MS,
  handleFocusMindMapKeyDown,
  isWithinDoublePressWindow,
  type FocusMindMapKeyInput,
  type FocusMindMapKeyResult,
} from './interaction/focusDoublePress.ts';

export {
  resolveNewNodeDefaults,
  resolveLastUsedToolPatch,
  type LastUsedToolPatch,
  type NewNodeInput,
  type ResolvedNewNode,
} from './interaction/nodeDefaults.ts';

export {
  ENGLISH_DEFAULT_LABELS,
  defaultLabels,
  provideDefaultLabels,
  type DefaultLabels,
} from './defaultLabels.ts';

export {
  findDirectionalNeighbor,
  normalizeMarqueeRect,
  selectInMarquee,
  planChildSpawn,
  planSiblingSpawn,
  planDirectionalSpawn,
  type MarqueeRect,
  type SpawnPlan,
  type SpawnContext,
} from './interaction/interactionGeometry.ts';
