import { describe, expect, it } from 'vitest';

import manifestJson from './generated/tools.json';
import type { ToolEntry, ToolManifest } from './manifest';
import { GROUP_DESCRIPTIONS, RESOURCE_MAP } from './resource-map';

const manifest = manifestJson as ToolManifest;
const toolsByName = new Map<string, ToolEntry>(manifest.tools.map((tool) => [tool.name, tool]));

const GROUPS = [
  'user',
  'projects',
  'demos',
  'project',
  'integrations',
  'variables',
  'themes',
  'stores',
  'assets',
  'members',
  'project-graph',
  'models',
  'database',
  'connector',
  'backend',
  'frontend',
  'screen-kit',
  'reference',
];

const placements = Object.entries(RESOURCE_MAP).flatMap(([tool, list]) =>
  list.map((placement) => ({ tool, ...placement })),
);

describe('RESOURCE_MAP', () => {
  it('places every tool of the manifest at least once', () => {
    const unplaced = manifest.tools
      .map((tool) => tool.name)
      .filter((name) => (RESOURCE_MAP[name] ?? []).length === 0);
    expect(unplaced).toEqual([]);
  });

  it('names only tools of the manifest', () => {
    const unknown = Object.keys(RESOURCE_MAP).filter((name) => !toolsByName.has(name));
    expect(unknown).toEqual([]);
  });

  it('gives every placement its own path', () => {
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const placement of placements) {
      const key = placement.path.join(' ');
      const other = seen.get(key);
      if (other !== undefined) {
        duplicates.push(`${key}: ${other}, ${placement.tool}`);
      }
      seen.set(key, placement.tool);
    }
    expect(duplicates).toEqual([]);
  });

  it('never makes a command a group of another command', () => {
    const paths = placements.map((placement) => placement.path.join(' '));
    const nested = paths.filter((path) => paths.some((other) => other.startsWith(`${path} `)));
    expect(nested).toEqual([]);
  });

  it('fixes only parameters of the tool, and enum values from its enum', () => {
    const invalid: string[] = [];
    for (const placement of placements) {
      const params = toolsByName.get(placement.tool)?.params ?? [];
      for (const [name, value] of Object.entries(placement.fixed ?? {})) {
        const param = params.find((candidate) => candidate.name === name);
        const enumOk =
          param?.enum === null || param?.enum === undefined || param.enum.includes(String(value));
        if (param === undefined || !enumOk) {
          invalid.push(`${placement.tool} ${name}=${String(value)}`);
        }
      }
    }
    expect(invalid).toEqual([]);
  });

  it('mounts a graphKind tool under the group of every kind its enum allows', () => {
    const groupOf: Record<string, string> = {
      models: 'models',
      backend: 'backend',
      frontend: 'frontend',
      database: 'database',
      connector: 'connector',
      screenKit: 'screen-kit',
      ModelsGraph: 'models',
      BackendGraph: 'backend',
      FrontendGraph: 'frontend',
      DatabaseGraph: 'database',
      DatabaseConnectorGraph: 'connector',
      ScreenKitGraph: 'screen-kit',
    };
    const missing: string[] = [];
    for (const tool of manifest.tools) {
      const kinds = tool.params.find((param) => param.name === 'graphKind')?.enum ?? [];
      for (const kind of kinds) {
        const mounted = (RESOURCE_MAP[tool.name] ?? []).some(
          (placement) => placement.path[0] === groupOf[kind] && placement.fixed?.graphKind === kind,
        );
        if (!mounted) {
          missing.push(`${tool.name} ${kind}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('builds exactly the top-level groups of the spec', () => {
    const groups = new Set(placements.map((placement) => placement.path[0]));
    expect([...groups].sort()).toEqual([...GROUPS].sort());
  });

  it('spells every segment in kebab case', () => {
    const bad = placements
      .flatMap((placement) => placement.path)
      .filter((segment) => !/^[a-z][a-z0-9-]*$/u.test(segment));
    expect(bad).toEqual([]);
  });

  it('keeps every path between two and four segments', () => {
    const bad = placements.filter(
      (placement) => placement.path.length < 2 || placement.path.length > 4,
    );
    expect(bad).toEqual([]);
  });
});

describe('GROUP_DESCRIPTIONS', () => {
  const groupPaths = new Set(
    placements.flatMap((placement) =>
      placement.path.slice(0, -1).map((_, end) => placement.path.slice(0, end + 1).join(' ')),
    ),
  );

  it('describes every group of the map', () => {
    const missing = [...groupPaths].filter((path) => !(GROUP_DESCRIPTIONS[path] ?? '').trim());
    expect(missing).toEqual([]);
  });

  it('describes only groups the map produces', () => {
    const unknown = Object.keys(GROUP_DESCRIPTIONS).filter((path) => !groupPaths.has(path));
    expect(unknown).toEqual([]);
  });
});
