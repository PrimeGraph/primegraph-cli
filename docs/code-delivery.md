# Code delivery

`primegraph code pull` fetches the generated code of a graph or of a whole project and unpacks it
into a folder, exactly as the "Code" button of the editor hands it over. The CLI writes the bytes
of the archive the server made; nothing is added or rearranged.

```
primegraph code pull --project <id> --graph <id> [--version <id>] [--language <lang>] [--out <dir>]
primegraph code pull --project <id> [--version <id>] [--out <dir>]
```

| Flag         | Meaning                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| `--project`  | The project. Without it, the default project of the host (`primegraph config set project <id>`).                |
| `--graph`    | The graph entity id. Without it the whole project is exported.                                                  |
| `--version`  | The graph version id, or with no `--graph` the project graph version id. Without it, the head.                  |
| `--language` | The language of a models or connector graph: `TypeScript`, `Python`, `Go`, `Kotlin`, `Swift` (any letter case). |
| `--out`      | The folder to unpack into; default the current folder. Created when missing.                                    |
| `--archive`  | Keep the `.tar.gz` in `--out` under the server's file name instead of unpacking it.                             |
| `--force`    | Replace a root folder (or, with `--archive`, the archive) that already exists in `--out`.                       |

Progress goes to stderr; the result is printed to stdout in the chosen format:
`{ out, roots, bytes }` after unpacking, `{ archive, bytes }` with `--archive`.

## One graph

With `--graph` the CLI pages through the project graph (`get_project_graph`) until it finds the
graph, and takes its kind and its head version from there. A graph id that is not on the project
graph is an error naming the id. Then `export_graph_code` compiles the version on the server (it
may take minutes for a large graph) and answers a download link valid for one hour; the CLI
downloads the archive to a temporary file and unpacks it.

The version need not be published, but it must be valid: a graph the publish validators refuse is
refused with the reasons, printed with the path and message of each error, and the command exits
with 1.

### Languages per kind

| Kind                                    | `--language`                                  |
| --------------------------------------- | --------------------------------------------- |
| models, connector                       | required: the language the code is emitted in |
| backend, frontend, database, screen-kit | refused: the graph emits in its own language  |

The archive of a graph is the monorepo-mode package with the graphs it depends on included.

## A whole project

Without `--graph` the CLI starts `export_project_code`, a server workflow that compiles every graph
of the project graph version (a models or connector graph in each language its users need) into
one monorepo archive. It then asks `get_project_transfer` every 3 seconds and prints each step
once, when it finishes, is skipped or fails. When the transfer has finished the archive is
downloaded and unpacked the same way. A failed transfer ends the command with exit code 1 and the
failed steps with their errors. `--language` does not apply to a project.

The CLI waits for 30 minutes at most; after that it prints how to follow the transfer by hand.

## The folder layout

The archive is unpacked as `tar -xzf` in `--out` would: its root folder stays, so the tree on
disk is the tree of the archive. A graph archive has one root, `<package>-<version>/`.

Before anything is written every entry is checked. An entry that would land outside `--out` (an
absolute path, `..`, a symbolic or hard link) refuses the whole archive. A root folder that
already exists in `--out` is refused unless `--force` is given, which replaces it.

## Examples

```sh
# The head of a backend graph, into ./code
primegraph code pull --project p-1 --graph g-api --out ./code

# A models graph in Kotlin, a given version
primegraph code pull --project p-1 --graph g-models --version v-42 --language kotlin --out ./code

# Keep the archive instead of unpacking it
primegraph code pull --project p-1 --graph g-api --archive --out ./downloads

# The whole project, the head, replacing an earlier pull
primegraph code pull --project p-1 --out "./my project" --force

# With a default project
primegraph config set project p-1
primegraph code pull --graph g-api
```
