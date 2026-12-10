import { createRequire } from 'node:module';

const pkg = createRequire(import.meta.url)('../package.json') as { version: string };

process.stdout.write(`${pkg.version}\n`);
