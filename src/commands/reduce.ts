import type { ParamKind, ToolEntry, ToolManifest, ToolParam } from './manifest';

/** The sentence the server appends to the description of every parameter that takes a fileRef. */
export const FILE_PARAM_MARKER = 'A file reference, as the tool description says.';

const DEFS_PREFIX = '#/$defs/';

type Schema = Record<string, unknown>;

interface Classified {
  kind: ParamKind;
  nullable: boolean;
  enum: string[] | null;
}

function isRecord(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordOf(value: unknown): Schema {
  return isRecord(value) ? value : {};
}

function stringsOf(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    return null;
  }
  return value as string[];
}

function refName(schema: Schema): string | null {
  const ref = schema['$ref'];
  return typeof ref === 'string' && ref.startsWith(DEFS_PREFIX)
    ? ref.slice(DEFS_PREFIX.length)
    : null;
}

class SchemaReader {
  private readonly fileMemo = new Map<string, string[][]>();

  constructor(private readonly defs: Schema) {}

  /** The schema a `$ref` chain ends at; a dangling ref resolves to an empty schema. */
  resolve(schema: Schema, seen: ReadonlySet<string> = new Set()): Schema {
    const name = refName(schema);
    if (name === null || seen.has(name)) {
      return schema;
    }
    return this.resolve(recordOf(this.defs[name]), new Set([...seen, name]));
  }

  classify(schema: Schema): Classified {
    const resolved = this.resolve(schema);
    const inner = this.nullableInner(resolved);
    if (inner !== null) {
      return { ...this.classify(inner), nullable: true };
    }
    return { ...this.classifyType(resolved), nullable: false };
  }

  private nullableInner(schema: Schema): Schema | null {
    const anyOf = schema['anyOf'];
    if (!Array.isArray(anyOf) || anyOf.length !== 2) {
      return null;
    }
    const branches = anyOf.map(recordOf);
    const nonNull = branches.filter((branch) => branch['type'] !== 'null');
    const [only] = nonNull;
    return nonNull.length === 1 && only !== undefined ? only : null;
  }

  private classifyType(schema: Schema): Omit<Classified, 'nullable'> {
    switch (schema['type']) {
      case 'string':
        return this.classifyString(schema);
      case 'integer':
      case 'number':
        return { kind: 'number', enum: null };
      case 'boolean':
        return { kind: 'boolean', enum: null };
      case 'array':
        return { kind: this.isStringList(schema) ? 'string-array' : 'json', enum: null };
      default:
        return { kind: 'json', enum: null };
    }
  }

  private classifyString(schema: Schema): Omit<Classified, 'nullable'> {
    const values = stringsOf(schema['enum']);
    if (values !== null) {
      return { kind: 'enum', enum: values };
    }
    const constant = schema['const'];
    if (typeof constant === 'string') {
      return { kind: 'enum', enum: [constant] };
    }
    return { kind: 'string', enum: null };
  }

  private isStringList(schema: Schema): boolean {
    const items = this.classify(recordOf(schema['items']));
    return !items.nullable && (items.kind === 'string' || items.kind === 'enum');
  }

  /** The relative paths below `schema` that take a fileRef; `*` stands for any list item. */
  filePaths(schema: Schema): string[][] {
    if (
      typeof schema['description'] === 'string' &&
      schema['description'].includes(FILE_PARAM_MARKER)
    ) {
      return [[]];
    }
    const name = refName(schema);
    if (name !== null) {
      return this.refFilePaths(name);
    }
    return [...this.branchFilePaths(schema), ...this.childFilePaths(schema)];
  }

  private refFilePaths(name: string): string[][] {
    const known = this.fileMemo.get(name);
    if (known !== undefined) {
      return known;
    }
    // A recursive definition reached again while it is being walked adds nothing new.
    this.fileMemo.set(name, []);
    const found = this.filePaths(recordOf(this.defs[name]));
    this.fileMemo.set(name, found);
    return found;
  }

  private branchFilePaths(schema: Schema): string[][] {
    const branches = ['anyOf', 'oneOf', 'allOf'].flatMap((key) => {
      const value = schema[key];
      return Array.isArray(value) ? value.map(recordOf) : [];
    });
    return branches.flatMap((branch) => this.filePaths(branch));
  }

  private childFilePaths(schema: Schema): string[][] {
    const found: string[][] = [];
    for (const [key, child] of Object.entries(recordOf(schema['properties']))) {
      found.push(...this.filePaths(recordOf(child)).map((rest) => [key, ...rest]));
    }
    for (const key of ['items', 'additionalProperties']) {
      const child = schema[key];
      if (isRecord(child)) {
        found.push(...this.filePaths(child).map((rest) => ['*', ...rest]));
      }
    }
    return found;
  }
}

function pointerOf(segments: string[]): string {
  return segments
    .map((segment) => `/${segment.replace(/~/gu, '~0').replace(/\//gu, '~1')}`)
    .join('');
}

function descriptionOf(property: Schema, resolved: Schema): string {
  for (const candidate of [property['description'], resolved['description']]) {
    if (typeof candidate === 'string') {
      return candidate;
    }
  }
  return '';
}

function reduceTool(raw: unknown): ToolEntry {
  const entry = recordOf(raw);
  const name = entry['name'];
  if (typeof name !== 'string' || name === '') {
    throw new Error(`A tool of the list has no name: ${JSON.stringify(raw).slice(0, 200)}`);
  }

  const inputSchema = recordOf(entry['inputSchema']);
  const reader = new SchemaReader(recordOf(inputSchema['$defs']));
  const required = new Set(stringsOf(inputSchema['required']) ?? []);

  const params: ToolParam[] = Object.entries(recordOf(inputSchema['properties'])).map(
    ([paramName, value]) => {
      const property = recordOf(value);
      const classified = reader.classify(property);
      return {
        name: paramName,
        kind: classified.kind,
        required: required.has(paramName),
        nullable: classified.nullable,
        enum: classified.enum,
        description: descriptionOf(property, reader.resolve(property)),
      };
    },
  );

  const pointers = reader.filePaths({ properties: inputSchema['properties'] }).map(pointerOf);

  return {
    name,
    description: typeof entry['description'] === 'string' ? entry['description'] : '',
    params,
    filePaths: [...new Set(pointers)],
  };
}

/** The tools of a rendered `tools/list`, reduced to what the command line needs. */
export function reduceToolList(list: { tools: unknown[] }): ToolManifest {
  const tools = list.tools.map(reduceTool);
  tools.sort((left, right) => (left.name < right.name ? -1 : Number(left.name > right.name)));
  return { tools };
}
