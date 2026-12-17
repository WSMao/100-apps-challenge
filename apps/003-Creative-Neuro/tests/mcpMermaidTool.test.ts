/**
 * #334 - create an editable Diagram from Mermaid text through MCP. An in-memory MCP client talks to the real server code and a
 * fake cloud database; the "in-app Mermaid import" is the Diagram's own import (Mermaid panel: Sync to Canvas) run on a store.
 */
import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createNeuroMcpServer } from '../server/mcpServer';
import { createProjectStore } from '../src/store/projectStore';
import { canvasToolDefinitions, executeCanvasToolCalls } from '../src/canvasTools/index';
import type { ProjectRecord } from '../src/types/projectRecord';
import type { NeuroNode } from '../src/types/index';
import { cloudRecord, fakeCloud } from './helpers/mcpFakes';

const textOf = (result: unknown): string => (result as { content: Array<{ text: string }> }).content[0].text;
const jsonOf = (result: unknown) => JSON.parse(textOf(result));

async function connect(userId: string, cloud = fakeCloud()) {
  const server = createNeuroMcpServer({ userId, clientId: 'claude-desktop', repository: cloud.repositoryFor(userId) });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientSide);
  return { client, call: (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }), repository: cloud.repositoryFor(userId) };
}

const PROJECT = 'proj-1';
const blank = (titles: string[]): ProjectRecord => {
  const record = cloudRecord(PROJECT, 'Mine', 1_000, titles);
  const pages = Object.fromEntries(Object.entries(record.pages).map(([key, page]) => [key, { ...page, boardId: 'board-1', nodeIds: [], edgeIds: [] }]));
  const pageIds = Object.keys(pages);
  const board = { ...Object.values(record.boards)[0], id: 'board-1', pageIds, activePageId: pageIds[0] };
  return { ...record, nodes: {}, edges: {}, pages, pageIds, activePageId: pageIds[0], boards: { 'board-1': board }, boardIds: ['board-1'], activeBoardId: 'board-1' };
};
const seeded = async () => {
  const cloud = fakeCloud();
  await cloud.repositoryFor('user-1').save(blank(['Intro', 'Second']));
  return cloud;
};

const MERMAID = 'flowchart LR\n  a[Start] --> b{Choose}\n  b -->|yes| c[Done]\n  b -->|no| a';

const diagramsOf = (record: ProjectRecord): NeuroNode[] => Object.values(record.nodes).filter((n) => n.type === 'diagram');
const insideOf = (node: NeuroNode) => (node.data as { diagram: { nodes: NeuroNode[]; edges: Array<{ source: string; target: string; data?: { label?: string } }>; mermaidCode: string; diagramOrientation: string } }).diagram;

/** What the Diagram contains without generated ids: comparable between two ways of making it. */
function contentOf(node: NeuroNode) {
  const doc = insideOf(node);
  const label = (id: string) => (doc.nodes.find((n) => n.id === id)?.data as { label?: string })?.label;
  return {
    orientation: doc.diagramOrientation,
    mermaidId: doc.nodes.map((n) => (n.data as { mermaidId?: string }).mermaidId).sort(),
    nodes: doc.nodes.map((n) => ({ label: (n.data as { label?: string }).label, shape: (n.data as { shapeType?: string }).shapeType, x: n.position.x, y: n.position.y })).sort((p, q) => String(p.label).localeCompare(String(q.label))),
    edges: doc.edges.map((e) => ({ from: label(e.source), to: label(e.target), label: e.data?.label })).sort((p, q) => `${p.from}${p.to}`.localeCompare(`${q.from}${q.to}`)),
  };
}

/** The in-app way: a Diagram made by hand, then its Mermaid text imported to the canvas and laid out. */
function inAppImport(mermaid: string, title?: string) {
  const store = createProjectStore();
  store.getState().createProject('x');
  const batch = executeCanvasToolCalls(store, [{ name: 'create_diagram', args: { title } }]);
  const id = (batch.results[0] as { result: { id: string } }).result.id;
  expect(store.getState().syncDiagramMermaidToCanvas([id], mermaid).ok).toBe(true);
  store.getState().runDiagramAutoLayout([id]);
  return store.getState().nodes[id];
}

describe('create_diagram_from_mermaid', () => {
  it('is an MCP-only tool: listed over MCP, not a canvas tool of the built-in AI', async () => {
    const { client } = await connect('user-1');
    const tool = (await client.listTools()).tools.find((t) => t.name === 'create_diagram_from_mermaid')!;
    expect(tool).toBeDefined();
    expect(tool.inputSchema.required).toEqual(['projectId', 'mermaid']);
    expect(canvasToolDefinitions.some((d) => d.name === 'create_diagram_from_mermaid')).toBe(false);
  });

  it('creates an editable Diagram in the chosen Page and saves it to the cloud', async () => {
    const cloud = await seeded();
    const { call, repository } = await connect('user-1', cloud);
    const before = (await repository.load(PROJECT))!;
    const second = before.pageIds[1];
    const result = await call('create_diagram_from_mermaid', { projectId: PROJECT, pageId: second, mermaid: MERMAID, title: 'Flow' });
    expect(result.isError).toBeFalsy();
    expect(jsonOf(result)).toMatchObject({ ok: true, saved: true });
    const saved = (await repository.load(PROJECT))!;
    const [diagram] = diagramsOf(saved);
    expect(saved.pages[second].nodeIds).toEqual([diagram.id]);
    expect(saved.pages[before.pageIds[0]].nodeIds).toEqual([]);
    expect(insideOf(diagram).nodes).toHaveLength(3);
    expect(insideOf(diagram).edges).toHaveLength(3);
    expect(insideOf(diagram).mermaidCode).toContain('Choose');
    expect((diagram.data as { title?: string }).title).toBe('Flow');
    // Editable like any Diagram: the other Diagram tools work on it.
    const edit = await call('create_diagram_node', { projectId: PROJECT, pageId: second, diagramId: diagram.id, text: 'Extra' });
    expect(edit.isError).toBeFalsy();
  });

  it('gives the same Diagram as the in-app Mermaid import', async () => {
    const { call, repository } = await connect('user-1', await seeded());
    await call('create_diagram_from_mermaid', { projectId: PROJECT, mermaid: MERMAID, x: 40, y: 60 });
    const [viaMcp] = diagramsOf((await repository.load(PROJECT))!);
    const viaApp = inAppImport(MERMAID);
    expect(contentOf(viaMcp)).toEqual(contentOf(viaApp));
  });

  it('keeps subgraphs as Frames, as the in-app import does', async () => {
    const mermaid = 'flowchart TB\n  subgraph s1[Group]\n    a[One] --> b[Two]\n  end\n  b --> c[Three]';
    const { call, repository } = await connect('user-1', await seeded());
    await call('create_diagram_from_mermaid', { projectId: PROJECT, mermaid });
    const [viaMcp] = diagramsOf((await repository.load(PROJECT))!);
    expect(insideOf(viaMcp).nodes.some((n) => n.type === 'frame')).toBe(true);
    expect(contentOf(viaMcp)).toEqual(contentOf(inAppImport(mermaid)));
  });

  it('rejects invalid Mermaid with the line and the problem, and changes nothing', async () => {
    const cloud = await seeded();
    const { call, repository } = await connect('user-1', cloud);
    const before = JSON.stringify(await repository.load(PROJECT));
    const result = await call('create_diagram_from_mermaid', { projectId: PROJECT, mermaid: 'flowchart TB\n  a[One] --> b[Two]\n  end' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/3/);
    expect(textOf(result).toLowerCase()).toContain('end');
    expect(JSON.stringify(await repository.load(PROJECT))).toBe(before);
  });

  it('rejects empty text and a missing header', async () => {
    const { call, repository } = await connect('user-1', await seeded());
    const before = JSON.stringify(await repository.load(PROJECT));
    for (const mermaid of ['   ', 'a --> b']) {
      const result = await call('create_diagram_from_mermaid', { projectId: PROJECT, mermaid });
      expect(result.isError, mermaid).toBe(true);
      expect(textOf(result)).toMatch(/flowchart|empty/i);
    }
    expect(JSON.stringify(await repository.load(PROJECT))).toBe(before);
  });

  it('places the Diagram at a given position, otherwise by the existing placement rule', async () => {
    const { call, repository } = await connect('user-1', await seeded());
    await call('create_diagram_from_mermaid', { projectId: PROJECT, mermaid: MERMAID, x: 400, y: 250 });
    await call('create_diagram_from_mermaid', { projectId: PROJECT, mermaid: MERMAID });
    const [first, second] = diagramsOf((await repository.load(PROJECT))!).sort((a, b) => a.position.x - b.position.x);
    expect(second.position).toEqual({ x: 400, y: 250 });
    // Same default as create_diagram without a position when nothing is visible.
    expect(first.position).toEqual({ x: 100, y: 100 });
  });

  it('works inside run_canvas_batch and rolls the whole batch back when the Mermaid is invalid', async () => {
    const { call, repository } = await connect('user-1', await seeded());
    const before = JSON.stringify(await repository.load(PROJECT));
    const result = await call('run_canvas_batch', {
      projectId: PROJECT,
      calls: [
        { name: 'create_shape', args: { text: 'Hello' } },
        { name: 'create_diagram_from_mermaid', args: { mermaid: 'nope' } },
      ],
    });
    expect(result.isError).toBe(true);
    expect(jsonOf(result).results.map((r: { status: string }) => r.status)).toEqual(['rolledBack', 'error']);
    expect(JSON.stringify(await repository.load(PROJECT))).toBe(before);
  });

  it('does not touch another account\'s project', async () => {
    const cloud = await seeded();
    const { call } = await connect('user-2', cloud);
    const result = await call('create_diagram_from_mermaid', { projectId: PROJECT, mermaid: MERMAID });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('not found');
  });
});
