/**
 * Creative-Neuro Standalone MindMap Mermaid Validation, Serialization & Non-Destructive Sync
 * Layer 2 Zero-DOM Pure TypeScript Engine (Node --experimental-strip-types compatible)
 */

import type {
  MindMapDocument,
  NeuroEdge,
  NeuroNode,
  ShapeType,
} from '../../types/index.ts';
import {
  getBranchEdges,
  getMindMapChildrenIds,
  getMindMapSubtreeIds,
  getThemeStyleForLevel,
  layoutMindMapDocument,
  syncMindMapSummaryNodes,
} from './mindmapDocumentEngine.ts';

export interface MermaidSyntaxValidationResult {
  valid: boolean;
  error?: string;
}

export interface ParsedStrictMermaidNode {
  label: string;
  shapeType: ShapeType;
  children: ParsedStrictMermaidNode[];
}

function stripMermaidInlineDirectives(raw: string): string {
  // Strip :::class and ::icon(...) suffixes cleanly without removing node text
  return raw
    .replace(/::icon\([^)]*\)/g, '')
    .replace(/:::[A-Za-z0-9_-]+/g, '')
    .trim();
}

function checkBalancedToken(token: string): {
  ok: boolean;
  label: string;
  shapeType: ShapeType;
  error?: string;
} {
  let body = stripMermaidInlineDirectives(token);
  if (!body) {
    return { ok: false, label: '', shapeType: 'rounded', error: 'Empty MindMap topic line.' };
  }

  // Detect unsupported flowchart / graph arrows
  if (/(-->|-\.->|==>|---|<--|->\s)/.test(body)) {
    return {
      ok: false,
      label: '',
      shapeType: 'rounded',
      error: `Unsupported arrow operator in MindMap topic "${body}".`,
    };
  }

  // Strip optional root / id prefix before shape delimiters e.g. `root((Label))` or `n1[Label]`
  // Require no whitespace between id and delimiter so titles like `Cost (USD)` stay intact.
  const prefixMatch = body.match(/^([A-Za-z0-9_-]+)(\(\(|\(\[|\{\{|\(|\[|\)\))(.*)$/s);
  const candidate = prefixMatch
    ? `${prefixMatch[2]}${prefixMatch[3]}`
    : body;

  const patterns: Array<{
    open: string;
    close: string;
    shapeType: ShapeType;
  }> = [
    { open: '((', close: '))', shapeType: 'circle' },
    { open: '))', close: '((', shapeType: 'pill' },
    { open: '([', close: '])', shapeType: 'stadium' },
    { open: '((', close: '))', shapeType: 'circle' },
    { open: '{{', close: '}}', shapeType: 'hexagon' },
    { open: '(', close: ')', shapeType: 'rounded' },
    { open: '[', close: ']', shapeType: 'rectangle' },
  ];

  for (const pat of patterns) {
    if (candidate.startsWith(pat.open)) {
      if (!candidate.endsWith(pat.close)) {
        return {
          ok: false,
          label: '',
          shapeType: pat.shapeType,
          error: `Unclosed "${pat.open}" delimiter in "${body}".`,
        };
      }
      const inner = candidate
        .slice(pat.open.length, candidate.length - pat.close.length)
        .trim();
      if (!inner) {
        return {
          ok: false,
          label: '',
          shapeType: pat.shapeType,
          error: `Empty label inside delimiter in "${body}".`,
        };
      }
      return {
        ok: true,
        label: inner.replace(/^["']|["']$/g, ''),
        shapeType: pat.shapeType,
      };
    }
  }

  // Check dangling closing delimiters on bare text
  if (
    /[)\]}]$/.test(candidate) &&
    !candidate.includes('(') &&
    !candidate.includes('[') &&
    !candidate.includes('{')
  ) {
    return {
      ok: false,
      label: '',
      shapeType: 'rounded',
      error: `Mismatched closing bracket in "${body}".`,
    };
  }

  return {
    ok: true,
    label: body.replace(/^["']|["']$/g, ''),
    shapeType: 'rounded',
  };
}

function getIndentWidth(line: string): number {
  let count = 0;
  for (const ch of line) {
    if (ch === ' ') count += 1;
    else if (ch === '\t') count += 2;
    else break;
  }
  return count;
}

export function validateMindMapMermaidSyntax(
  code: string
): MermaidSyntaxValidationResult {
  if (!code || !code.trim()) {
    return { valid: false, error: 'Mermaid input is empty.' };
  }

  const lines = code.split(/\r?\n/);
  let headerIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    headerIdx = i;
    break;
  }

  if (headerIdx === -1) {
    return { valid: false, error: 'No Mermaid mindmap header found.' };
  }

  const headerLine = lines[headerIdx].trim();
  if (headerLine !== 'mindmap') {
    return {
      valid: false,
      error: `Expected "mindmap" header, found "${headerLine}".`,
    };
  }

  const contentLines: Array<{ indent: number; text: string; lineNo: number }> = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    if (trimmed.startsWith('::icon(') || trimmed.startsWith(':::')) continue;
    contentLines.push({
      indent: getIndentWidth(raw),
      text: trimmed,
      lineNo: i + 1,
    });
  }

  if (contentLines.length === 0) {
    return {
      valid: false,
      error: 'MindMap must contain at least one root topic after "mindmap".',
    };
  }

  const minIndent = Math.min(...contentLines.map((l) => l.indent));
  if (contentLines[0].indent !== minIndent) {
    return {
      valid: false,
      error: `Line ${contentLines[0].lineNo}: First topic must sit at the root indent level (${minIndent}), not deeper than later topics.`,
    };
  }
  const rootLines = contentLines.filter((l) => l.indent === minIndent);
  if (rootLines.length > 1) {
    return {
      valid: false,
      error: 'Mermaid mindmap allows only a single root topic at the base indent.',
    };
  }

  for (const cl of contentLines) {
    const parsed = checkBalancedToken(cl.text);
    if (!parsed.ok) {
      return {
        valid: false,
        error: `Line ${cl.lineNo}: ${parsed.error || 'Invalid syntax.'}`,
      };
    }
  }

  return { valid: true };
}

export function parseStrictMindMapTree(
  code: string
): ParsedStrictMermaidNode | null {
  const validation = validateMindMapMermaidSyntax(code);
  if (!validation.valid) return null;

  const lines = code.split(/\r?\n/);
  let headerSeen = false;
  const contentLines: Array<{ indent: number; label: string; shapeType: ShapeType }> = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    if (!headerSeen) {
      if (trimmed === 'mindmap') headerSeen = true;
      continue;
    }
    if (trimmed.startsWith('::icon(') || trimmed.startsWith(':::')) continue;
    const tok = checkBalancedToken(trimmed);
    if (!tok.ok) return null;
    contentLines.push({
      indent: getIndentWidth(raw),
      label: tok.label,
      shapeType: tok.shapeType,
    });
  }

  if (contentLines.length === 0) return null;

  const stack: Array<{ indent: number; node: ParsedStrictMermaidNode }> = [];
  let root: ParsedStrictMermaidNode | null = null;

  for (let i = 0; i < contentLines.length; i++) {
    const item = contentLines[i];
    const node: ParsedStrictMermaidNode = {
      label: item.label,
      shapeType: i === 0 ? 'pill' : item.shapeType,
      children: [],
    };
    if (i === 0) {
      root = node;
      stack.push({ indent: item.indent, node });
      continue;
    }
    while (stack.length > 1 && stack[stack.length - 1].indent >= item.indent) {
      stack.pop();
    }
    stack[stack.length - 1].node.children.push(node);
    stack.push({ indent: item.indent, node });
  }

  return root;
}

function formatMermaidTopic(label: string, isRoot: boolean, shapeType?: ShapeType): string {
  const safe = (label || 'Topic').replace(/\r?\n/g, ' ').trim();
  if (isRoot) return `root((${safe}))`;
  if (shapeType === 'circle') return `((${safe}))`;
  if (shapeType === 'rectangle') return `[${safe}]`;
  if (shapeType === 'hexagon') return `{{${safe}}}`;
  if (shapeType === 'stadium' || shapeType === 'pill') return `(${safe})`;
  return safe;
}

export function serializeMindMapDocumentToMermaid(doc: MindMapDocument): string {
  const mainId =
    doc.mainRootId ||
    doc.nodes.find((n) => n.data.isMainRoot || n.data.isMindMapRoot)?.id;
  if (!mainId) return 'mindmap\n  root((Main Topic))';

  const nodeMap = new Map<string, NeuroNode>();
  for (const n of doc.nodes) {
    nodeMap.set(n.id, n);
  }
  const mainNode = nodeMap.get(mainId);
  if (!mainNode) return 'mindmap\n  root((Main Topic))';

  const lines: string[] = ['mindmap'];
  const visited = new Set<string>();

  const walk = (nid: string, depth: number) => {
    if (visited.has(nid)) return;
    visited.add(nid);
    const n = nodeMap.get(nid);
    if (!n) return;
    if (n.data.isSummaryNode) return;
    if (n.type !== 'shape' && n.type !== 'text') return;

    const indent = '  '.repeat(depth + 1);
    lines.push(`${indent}${formatMermaidTopic(n.data.label, depth === 0, n.data.shapeType)}`);

    const kids = getMindMapChildrenIds(doc, nid);
    for (const cid of kids) {
      walk(cid, depth + 1);
    }
  };

  walk(mainId, 0);
  return lines.join('\n');
}

function isMermaidRepresentableTreeNode(n: NeuroNode): boolean {
  return (n.type === 'shape' || n.type === 'text') && !n.data.isSummaryNode;
}

function reconcileParsedTreeAgainstMain(
  doc: MindMapDocument,
  parsedRoot: ParsedStrictMermaidNode,
  cleanCode: string
): MindMapDocument {
  const existingMainId =
    doc.mainRootId ||
    doc.nodes.find((n) => n.data.isMainRoot || n.data.isMindMapRoot)?.id ||
    null;

  const mainSubtreeIds = existingMainId
    ? new Set(getMindMapSubtreeIds(doc, existingMainId, true))
    : new Set<string>();

  const oldMermaidNodes: NeuroNode[] = [];
  const oldMermaidIdSet = new Set<string>();
  const preservedNodes: NeuroNode[] = [];

  for (const n of doc.nodes) {
    if (mainSubtreeIds.has(n.id) && isMermaidRepresentableTreeNode(n)) {
      oldMermaidNodes.push(n);
      oldMermaidIdSet.add(n.id);
    } else {
      preservedNodes.push(n);
    }
  }

  const oldChildrenByParent = new Map<string, NeuroNode[]>();
  for (const e of getBranchEdges(doc)) {
    if (oldMermaidIdSet.has(e.source) && oldMermaidIdSet.has(e.target)) {
      const targetNode = oldMermaidNodes.find((n) => n.id === e.target);
      if (targetNode) {
        const arr = oldChildrenByParent.get(e.source) || [];
        arr.push(targetNode);
        oldChildrenByParent.set(e.source, arr);
      }
    }
  }

  const consumedOldIds = new Set<string>();
  const builtNodes: NeuroNode[] = [];
  const builtBranchEdges: NeuroEdge[] = [];

  const matchChildrenToPrevious = (
    pChildren: ParsedStrictMermaidNode[],
    oldParentId: string | null
  ): Array<NeuroNode | undefined> => {
    if (!oldParentId) return pChildren.map(() => undefined);
    const prevKidsRaw = oldChildrenByParent.get(oldParentId) || [];
    const results: Array<NeuroNode | undefined> = new Array(pChildren.length).fill(undefined);

    // Pass 1: exact label matches across all siblings first so prepending a new sibling does not shift IDs/styles
    for (let i = 0; i < pChildren.length; i++) {
      const exact = prevKidsRaw.find(
        (k) => !consumedOldIds.has(k.id) && k.data.label === pChildren[i].label
      );
      if (exact) {
        consumedOldIds.add(exact.id);
        results[i] = exact;
      }
    }

    // Pass 2: positional fallback for genuinely renamed siblings
    for (let i = 0; i < pChildren.length; i++) {
      if (results[i]) continue;
      const sameIdx = prevKidsRaw[i];
      if (sameIdx && !consumedOldIds.has(sameIdx.id)) {
        consumedOldIds.add(sameIdx.id);
        results[i] = sameIdx;
      }
    }
    const remainingOld = prevKidsRaw.filter((k) => !consumedOldIds.has(k.id));
    let remPtr = 0;
    for (let i = 0; i < pChildren.length; i++) {
      if (results[i]) continue;
      if (remPtr < remainingOld.length) {
        const picked = remainingOld[remPtr++];
        consumedOldIds.add(picked.id);
        results[i] = picked;
      }
    }
    return results;
  };

  const buildSubtreeFromMatch = (
    pNode: ParsedStrictMermaidNode,
    matched: NeuroNode | undefined,
    depth: number,
    parentNodeId: string | null
  ) => {
    const themeStyle = getThemeStyleForLevel(doc.theme, depth);
    const id =
      matched?.id ||
      `mm_mmd_${depth}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const overrides = new Set(matched?.data.mindMapStyleOverrides || []);
    const mergedData = matched
      ? {
          ...matched.data,
          label: pNode.label,
          shapeType: matched.type !== 'shape' ? matched.data.shapeType : pNode.shapeType,
          isMindMapRoot: depth === 0,
          isMainRoot: depth === 0,
          isFloating: false,
          ...(!overrides.has('backgroundColor') && (matched.type === 'shape' || doc.themeCustomized)
            ? { backgroundColor: themeStyle.backgroundColor }
            : {}),
          ...(!overrides.has('borderColor') && (matched.type === 'shape' || doc.themeCustomized)
            ? { borderColor: themeStyle.borderColor }
            : {}),
          ...(!overrides.has('color') && (matched.type === 'shape' || doc.themeCustomized)
            ? { color: themeStyle.color }
            : {}),
        }
      : {
          label: pNode.label,
          shapeType: depth === 0 ? ('pill' as const) : pNode.shapeType,
          isMindMapRoot: depth === 0,
          isMainRoot: depth === 0,
          isFloating: false,
          mindMapLayout: doc.defaultLayout || ('left-to-right' as const),
          backgroundColor: themeStyle.backgroundColor,
          borderColor: themeStyle.borderColor,
          color: themeStyle.color,
          borderWidth: themeStyle.borderWidth ?? 1.5,
          fontSize: depth === 0 ? 15 : 13,
          fontWeight: depth === 0 ? ('bold' as const) : ('normal' as const),
          textAlign: 'center' as const,
        };

    const nextNode: NeuroNode = matched
      ? { ...matched, data: mergedData }
      : {
          id,
          type: 'shape',
          position: depth === 0 ? { x: 80, y: 120 } : { x: 280 + depth * 180, y: 120 },
          width: depth === 0 ? 170 : 156,
          height: depth === 0 ? 54 : 48,
          locked: false,
          data: mergedData,
        };

    builtNodes.push(nextNode);

    if (parentNodeId) {
      builtBranchEdges.push({
        id: `mm_e_${parentNodeId}_${id}`,
        source: parentNodeId,
        target: id,
        type: 'bezier',
        data: {
          edgeKind: 'branch',
          routingType: 'bezier',
          arrowEnd: false,
        },
      });
    }

    const childMatches = matchChildrenToPrevious(pNode.children, matched?.id || null);
    pNode.children.forEach((child, idx) => {
      buildSubtreeFromMatch(child, childMatches[idx], depth + 1, id);
    });
  };

  const rootMatch = existingMainId
    ? oldMermaidNodes.find((n) => n.id === existingMainId && !consumedOldIds.has(n.id))
    : undefined;
  if (rootMatch) consumedOldIds.add(rootMatch.id);
  buildSubtreeFromMatch(parsedRoot, rootMatch, 0, null);

  const nextMainId = builtNodes[0]?.id || existingMainId;
  const survivingIdSet = new Set<string>([
    ...builtNodes.map((n) => n.id),
    ...preservedNodes.map((n) => n.id),
    ...doc.boundaries.map((b) => b.id),
  ]);

  // Preserve ALL non-Main Branch edges (Floating trees, SummaryNode subtrees, non-Mermaid children attached to Main)
  // and ALL Connector edges whose endpoints still exist
  const preservedEdges = doc.edges.filter((e) => {
    const kind = e.data?.edgeKind || 'branch';
    if (kind === 'connector') {
      return survivingIdSet.has(e.source) && survivingIdSet.has(e.target);
    }
    // Branch edge: replace Main->Mermaid edges with rebuilt ones; keep Branches targeting non-Mermaid nodes or belonging to Floating/Summary trees
    const wasOldMainMermaidTarget = oldMermaidIdSet.has(e.target);
    if (wasOldMainMermaidTarget) return false;
    return survivingIdSet.has(e.source) && survivingIdSet.has(e.target);
  });

  // Update summaries & boundaries cleanly removing any deleted Main nodes
  const nextSummaries = doc.summaries
    .map((s) => ({
      ...s,
      siblingIds: s.siblingIds.filter((sid) => survivingIdSet.has(sid)),
    }))
    .filter((s) => s.siblingIds.length >= 2);

  const nextBoundaries = doc.boundaries
    .map((b) => ({
      ...b,
      siblingIds: b.siblingIds.filter((sid) => survivingIdSet.has(sid)),
    }))
    .filter((b) => b.siblingIds.length >= 1);

  const combinedDoc: MindMapDocument = {
    ...doc,
    nodes: [...builtNodes, ...preservedNodes],
    edges: [...builtBranchEdges, ...preservedEdges],
    summaries: nextSummaries,
    boundaries: nextBoundaries,
    mainRootId: nextMainId,
    mermaidCode: cleanCode,
    mermaidRawMode: false,
  };

  return syncMindMapSummaryNodes(
    combinedDoc.autoLayout ? layoutMindMapDocument(combinedDoc) : combinedDoc
  );
}

export function reconcileMermaidIntoMindMapDocument(
  doc: MindMapDocument,
  code: string
): { ok: boolean; error?: string; doc: MindMapDocument } {
  const validation = validateMindMapMermaidSyntax(code);
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.error,
      doc,
    };
  }
  const parsedRoot = parseStrictMindMapTree(code);
  if (!parsedRoot) {
    return {
      ok: false,
      error: 'Unable to parse MindMap tree from Mermaid syntax.',
      doc,
    };
  }
  return {
    ok: true,
    doc: reconcileParsedTreeAgainstMain(doc, parsedRoot, code),
  };
}

export function importMermaidIntoMindMapDocument(
  doc: MindMapDocument,
  code: string
): { ok: boolean; error?: string; doc: MindMapDocument } {
  return reconcileMermaidIntoMindMapDocument(doc, code);
}
