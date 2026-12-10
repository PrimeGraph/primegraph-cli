import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ToolEntry } from './manifest';
import { downloadOf, printAnswer, runTool, stageFiles } from './run';
import { setDefaultProject } from '../config/settings';
import { CliError } from '../output/errors';
import { fakeCaller, serveFiles } from '../testing/archive-server';

const HOST = 'https://mcp.example.test';

function param(
  name: string,
  kind: 'string' | 'json',
  required = true,
): ToolEntry['params'][number] {
  return { name, kind, required, nullable: false, enum: null, description: '' };
}

describe('printAnswer', () => {
  it('renders the answer and sets exit code 1 only for a refusal', () => {
    const lines: string[] = [];
    const codes: number[] = [];
    const printer = {
      print: (text: string) => lines.push(text),
      format: 'json' as const,
      setExitCode: (code: number) => codes.push(code),
    };
    printAnswer({ ok: true }, printer);
    printAnswer({ valid: false, errors: [{ path: 'name', message: 'blank' }] }, printer);
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      { ok: true },
      { valid: false, errors: [{ path: 'name', message: 'blank' }] },
    ]);
    expect(codes).toEqual([1]);
  });
});

describe('downloadOf', () => {
  it('finds the link at the top level or under download', () => {
    expect(downloadOf({ downloadUrl: 'u', filename: 'f.tgz' })).toEqual({
      url: 'u',
      filename: 'f.tgz',
    });
    expect(downloadOf({ download: { downloadUrl: 'v', filename: 'g' } })).toEqual({
      url: 'v',
      filename: 'g',
    });
    expect(downloadOf({ download: null })).toBeNull();
  });
});

describe('stageFiles and runTool', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'primegraph run ü-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function uploader(): {
    caller: ReturnType<typeof fakeCaller>;
    fetch: typeof fetch;
    puts: string[];
  } {
    let next = 0;
    const puts: string[] = [];
    const caller = fakeCaller(({ name, args }) => {
      if (name === 'request_file_upload') {
        next += 1;
        return {
          fileRef: `ref-${next}-${String(args['fileName'])}`,
          uploadUrl: `u${next}`,
          headers: {},
        };
      }
      return { done: true };
    });
    const fakeFetch = ((url: string | URL) => {
      puts.push(String(url));
      return Promise.resolve(new Response(null, { status: 200 }));
    }) as typeof fetch;
    return { caller, fetch: fakeFetch, puts };
  }

  it('uploads the paths at a nested pointer and at every element of a * pointer', async () => {
    await writeFile(join(dir, 'a.png'), 'A');
    await writeFile(join(dir, 'b.png'), 'B');
    await writeFile(join(dir, 'c.png'), 'C');
    const { caller, fetch, puts } = uploader();
    const result = await stageFiles({
      toolArgs: {
        cover: { file: join(dir, 'a.png'), alt: 'x' },
        screenshots: [{ file: join(dir, 'b.png') }, { file: join(dir, 'c.png') }],
        untouched: 1,
      },
      filePaths: ['/cover/file', '/screenshots/*/file', '/missing/file'],
      call: caller.call,
      fetch,
    });
    expect(result).toEqual({
      cover: { file: 'ref-1-a.png', alt: 'x' },
      screenshots: [{ file: 'ref-2-b.png' }, { file: 'ref-3-c.png' }],
      untouched: 1,
    });
    expect(puts).toEqual(['u1', 'u2', 'u3']);
  });

  it('assembles the arguments with the default project, uploads, calls and prints', async () => {
    await writeFile(join(dir, 'logo.svg'), '<svg/>');
    await setDefaultProject({ host: HOST, project: 'p-default', dir });
    const { caller, fetch } = uploader();
    const lines: string[] = [];
    const tool: ToolEntry = {
      name: 'set_project_logo',
      description: 'Set the logo.',
      params: [param('projectId', 'string'), param('logo', 'json')],
      filePaths: ['/logo/file'],
    };
    await runTool({
      deps: {
        call: caller.call,
        fetch,
        host: HOST,
        dir,
        print: (text) => lines.push(text),
        format: 'yaml',
        setExitCode: () => undefined,
      },
      tool,
      fixed: {},
      argv: { logo: JSON.stringify({ file: join(dir, 'logo.svg') }) },
    });
    expect(caller.calls.at(-1)).toEqual({
      name: 'set_project_logo',
      args: { projectId: 'p-default', logo: { file: 'ref-1-logo.svg' } },
    });
    expect(lines).toEqual(['done: true']);
  });

  describe('the head version', () => {
    const tool: ToolEntry = {
      name: 'read_block',
      description: 'Read a block.',
      params: [
        param('projectId', 'string'),
        param('entityId', 'string'),
        param('versionId', 'string'),
      ],
      filePaths: [],
    };

    async function run(argv: Record<string, unknown>) {
      const caller = fakeCaller(({ name }) =>
        name === 'get_project_graph'
          ? { nodes: [{ entityId: 'g-1', graphKind: 'BackendGraph', versionId: 'v-head' }] }
          : { ok: true },
      );
      await runTool({
        deps: {
          call: caller.call,
          fetch,
          host: HOST,
          dir,
          print: () => undefined,
          format: 'yaml',
          setExitCode: () => undefined,
          readFile: (path) => readFile(path, 'utf8'),
        },
        tool,
        fixed: {},
        argv,
      });
      return caller.calls;
    }

    it('reads the head of the graph once when no version is given', async () => {
      const calls = await run({ project: 'p-1', graph: 'g-1' });
      expect(calls.map((call) => call.name)).toEqual(['get_project_graph', 'read_block']);
      expect(calls[1]?.args).toEqual({ projectId: 'p-1', entityId: 'g-1', versionId: 'v-head' });
    });

    it('takes the graph from --input', async () => {
      const calls = await run({ input: '{"projectId":"p-1","entityId":"g-1"}' });
      expect(calls.at(-1)?.args).toEqual({
        projectId: 'p-1',
        entityId: 'g-1',
        versionId: 'v-head',
      });
    });

    it('sends a given version without a lookup', async () => {
      const calls = await run({ project: 'p-1', graph: 'g-1', version: 'v-old' });
      expect(calls).toEqual([
        { name: 'read_block', args: { projectId: 'p-1', entityId: 'g-1', versionId: 'v-old' } },
      ]);
      const fromInput = await run({
        project: 'p-1',
        input: '{"entityId":"g-1","versionId":"v-2"}',
      });
      expect(fromInput.map((call) => call.name)).toEqual(['read_block']);
    });

    it('names a graph that is not on the project graph', async () => {
      await expect(run({ project: 'p-1', graph: 'g-none' })).rejects.toThrow(
        new CliError('The graph g-none is not on the project graph of p-1'),
      );
    });
  });

  describe('--out', () => {
    const tool: ToolEntry = { name: 'export_it', description: 'E.', params: [], filePaths: [] };

    async function run(args: { answer: unknown; out: string }): Promise<string[]> {
      const lines: string[] = [];
      const { call } = fakeCaller(() => args.answer);
      await runTool({
        deps: {
          call,
          fetch,
          host: HOST,
          dir,
          print: (text) => lines.push(text),
          format: 'yaml',
          setExitCode: () => undefined,
        },
        tool,
        fixed: {},
        argv: { out: args.out },
      });
      return lines;
    }

    it('saves the download at a file path, or inside an existing folder by its filename', async () => {
      const server = await serveFiles({ 'doc.yaml': new TextEncoder().encode('a: 1\n') });
      try {
        const file = join(dir, 'saved as.yaml');
        expect(
          await run({
            answer: { downloadUrl: server.url('doc.yaml'), filename: 'doc.yaml' },
            out: file,
          }),
        ).toEqual([file]);
        expect(await readFile(file, 'utf8')).toBe('a: 1\n');

        const folder = join(dir, 'folder');
        await mkdir(folder);
        const answer = {
          exportId: 'e',
          download: { downloadUrl: server.url('doc.yaml'), filename: 'doc.yaml' },
        };
        expect(await run({ answer, out: folder })).toEqual([join(folder, 'doc.yaml')]);
        expect(await readFile(join(folder, 'doc.yaml'), 'utf8')).toBe('a: 1\n');
      } finally {
        await server.stop();
      }
    });

    it('refuses --out on an answer without a link', async () => {
      await expect(run({ answer: { ok: true }, out: join(dir, 'x') })).rejects.toThrow(CliError);
    });
  });
});
