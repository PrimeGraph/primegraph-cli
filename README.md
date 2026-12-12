# primegraph

The PrimeGraph command-line tool. It is a client of the PrimeGraph MCP server: it signs you in,
reaches every tool of the server as `primegraph <resource> <verb>`, and fetches the generated code
of a graph or a whole project into a folder with `primegraph code pull`.

The CLI holds no product logic. It does not compile, validate or transform graphs; the server
does, and the CLI shows what the server answers.

## Install

```sh
npm i -g @primegraph/cli
yarn global add @primegraph/cli
pnpm add -g @primegraph/cli
bun add -g @primegraph/cli
npx @primegraph/cli --help   # without installing
```

Requirements: Node.js 24. The package has no native addons, so the same install works
on Windows, macOS and Linux.

## Quick start

```sh
primegraph auth sign-in                      # opens the browser
primegraph projects list                     # the projects you are a member of
primegraph config set project <projectId>    # optional: the default for --project
primegraph code pull --graph <graphId> --out ./code
```

`primegraph --help` lists the command groups; `--help` after any command shows its flags.
`primegraph --version` prints the version of the CLI.

## Commands

| Group                                                             | Holds                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`                                                            | sign-in, sign-out, status                                                                                                                                                                                                                                               |
| `config`                                                          | default project                                                                                                                                                                                                                                                         |
| `user`                                                            | profile: read, rename, photo                                                                                                                                                                                                                                            |
| `projects`                                                        | list, create, delete, clone, declaration export/import, transfers                                                                                                                                                                                                       |
| `demos`                                                           | demo catalog: list, read, install, parts                                                                                                                                                                                                                                |
| `project`                                                         | details, name, description, environments, logo, cover, screenshots, tags, links, demo catalog entry, folders; the project graph by version: read, variants, nodes, dependencies, packages, validation, publish, deploy, hosting resources, deployment targets, versions |
| `integrations`                                                    | list, check, unlink, GitHub repositories, Codemagic applications                                                                                                                                                                                                        |
| `variables`                                                       | project and graph variables, secrets, sync status, effective variables                                                                                                                                                                                                  |
| `themes`                                                          | project themes, global themes, built-in templates, fonts                                                                                                                                                                                                                |
| `stores`                                                          | list, read, save, delete, profile                                                                                                                                                                                                                                       |
| `assets`                                                          | list, upload, rename, delete, sign                                                                                                                                                                                                                                      |
| `members`                                                         | project users and roles                                                                                                                                                                                                                                                 |
| `models` `database` `connector` `backend` `frontend` `screen-kit` | the graph of that kind: version state, nodes, validation, export/import, and the tools of the kind                                                                                                                                                                      |
| `reference`                                                       | reference examples, chains, product overview                                                                                                                                                                                                                            |
| `runs`                                                            | runs of the PrimeGraph team: start, read, next, answer, cancel, and the steps agents work on                                                                                                                                                                            |
| `code`                                                            | `pull`                                                                                                                                                                                                                                                                  |
| `mcp`                                                             | `tools`, `call`                                                                                                                                                                                                                                                         |

Every command with its flags: [docs/commands.md](docs/commands.md).

The ids of the scope of a tool are the flags `--project`, `--graph` (the graph entity id) and
`--version` (the graph version id). `--project` falls back to the default project set with
`primegraph config set project <id>`; an explicit flag wins. `--version` defaults to the head
version of the graph: with `--graph` (or `entityId` in `--input`) and no version, the CLI reads the
head from `get_project_graph` and sends it; a graph that is not on the project graph is an error.

`primegraph mcp tools` lists the tools this CLI was built with (`--live` asks the server), and
`primegraph mcp call <tool> --input '<json>'` calls any tool by its name, including one the server
added after this CLI was released.

## Passing arguments

- A string, number, boolean or enum parameter is a typed flag: `--new-name Shop`, `--limit 20`.
- A list of strings is a repeatable flag: `--tags a --tags b`.
- An object or anything deeper is a flag that takes JSON text, or `@path` to a JSON or YAML file:
  `--settings '{"theme":"dark"}'`, `--settings @settings.yaml`.
- `--input` gives the whole argument object at once (JSON or `@file`); flags given beside it
  override its fields: `--input @args.json --project p-1`.

A required parameter left out is an error before anything is sent; a required parameter that may
be null is sent as `null`.

## Files

A parameter that takes a file takes a local path. The CLI uploads the file first and passes the
server the reference it got back. The logo of a project, for example, is given as
`--logo '{"file":"./logo.svg"}'` to the command of `set_project_logo` (see
[docs/commands.md](docs/commands.md) for where it is mounted). `mcp call` passes its input as
given and uploads nothing.

An answer that carries a download link accepts `--out <path>`: the file is saved there instead of
the link being printed. When `--out` names an existing folder, the file is saved inside it under
the name the server gave it. A download is written to a temporary file next to the target and
renamed when complete, so a failed download leaves nothing behind.

## Output

Answers are printed as YAML; `--format json` prints JSON. Progress lines (for example of
`code pull`) go to stderr, so stdout carries only the result and can be piped.

## Environment

| Variable                | Effect                                                                                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PRIMEGRAPH_MCP_URL`    | The server to talk to; default `https://mcp.primegraph.ai`. Either the host or its `/mcp` endpoint. Sessions and defaults are kept per host, so a dev and a prod session coexist. |
| `PRIMEGRAPH_CONFIG_DIR` | Where credentials and settings are kept; default `$XDG_CONFIG_HOME/primegraph` or `~/.config/primegraph`, and `%APPDATA%\primegraph` on Windows.                                  |
| `PRIMEGRAPH_DEBUG`      | When set, an unexpected error prints its stack.                                                                                                                                   |

## Exit codes

| Code | Meaning                                                                                                                                             |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Done                                                                                                                                                |
| 1    | A failure: the server refused the request (`valid: false`, printed with the path and message of each error), denied access, a network or file error |
| 2    | A usage error: an unknown command or flag, a missing argument                                                                                       |

## More

- [docs/authentication.md](docs/authentication.md): how sign-in works and where the session lives.
- [docs/code-delivery.md](docs/code-delivery.md): `code pull` in detail.
- [docs/commands.md](docs/commands.md): every command.

## Development

```sh
npm ci
npm run build        # bundles src/bin.ts into dist/bin.js
npm run typecheck
npm run lint
npm test
npx tsx src/bin.ts --help
```

The commands are generated from `src/commands/generated/tools.json`, a reduced snapshot of the
server's `tools/list`, and the hand-written placement in `src/commands/resource-map.ts`. A test
fails when the snapshot holds a tool the map does not place. Refresh the snapshot before a
release:

```sh
npm run sync-tools -- --from <tool-list.json>   # a list rendered offline by the server
npm run sync-tools -- --host                    # the live list of PRIMEGRAPH_MCP_URL, signed in
npm run commands-doc                            # regenerate docs/commands.md
```

## License

MIT, see [LICENSE](LICENSE).
