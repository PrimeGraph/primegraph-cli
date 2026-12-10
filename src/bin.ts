import { runCli } from './cli';

process.exitCode = await runCli({ argv: process.argv.slice(2), env: process.env });
