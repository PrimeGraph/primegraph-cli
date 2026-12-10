import { stringify } from 'yaml';

export type OutputFormat = 'yaml' | 'json';

export const OUTPUT_FORMATS: readonly OutputFormat[] = ['yaml', 'json'];

export function render(value: unknown, format: OutputFormat): string {
  if (format === 'json') {
    return JSON.stringify(value, null, 2);
  }

  return stringify(value, { lineWidth: 0 }).trimEnd();
}
