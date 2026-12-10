import type { ToolEntry } from './manifest';
import type { ToolCaller } from '../mcp/client';
import { CliError } from '../output/errors';
import { render } from '../output/render';

export interface GraphNode {
  entityId: string;
  graphKind: string;
  /** The head version of the graph. */
  versionId: string;
  name: string;
}

const PAGE_LIMIT = 200;

const MAX_PAGES = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function nodeOf(value: unknown): GraphNode | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    entityId: stringOf(value['entityId']),
    graphKind: stringOf(value['graphKind']),
    versionId: stringOf(value['versionId']),
    name: stringOf(value['name']),
  };
}

function nodesOfPage(args: { answer: unknown; project: string }): {
  nodes: GraphNode[];
  next: string | null;
} {
  const { answer } = args;
  if (!isRecord(answer) || answer['valid'] === false) {
    throw new CliError(
      `Cannot read the project graph of ${args.project}:\n${render(answer, 'yaml')}`,
    );
  }
  const nodes = Array.isArray(answer['nodes']) ? answer['nodes'].map(nodeOf) : [];
  return {
    nodes: nodes.filter((node): node is GraphNode => node !== null),
    next: typeof answer['next'] === 'string' ? answer['next'] : null,
  };
}

/** The node of a graph on the project graph, read page by page from `get_project_graph`. */
export async function findGraphNode(args: {
  call: ToolCaller;
  project: string;
  graph: string;
}): Promise<GraphNode> {
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const answer = await args.call('get_project_graph', {
      projectId: args.project,
      limit: PAGE_LIMIT,
      ...(after === null ? {} : { after }),
    });
    const { nodes, next } = nodesOfPage({ answer, project: args.project });
    const found = nodes.find((node) => node.entityId === args.graph);
    if (found) {
      return found;
    }
    after = next;
    if (after === null) {
      break;
    }
  }
  throw new CliError(`The graph ${args.graph} is not on the project graph of ${args.project}`);
}

/** A tool scoped to a graph version, whose version defaults to the head of the graph. */
export function defaultsToHeadVersion(tool: ToolEntry): boolean {
  const names = new Set(tool.params.map((param) => param.name));
  return names.has('entityId') && names.has('versionId');
}
