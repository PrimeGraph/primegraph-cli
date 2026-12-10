const SCOPE_FLAGS: Record<string, string> = {
  projectId: 'project',
  entityId: 'graph',
  versionId: 'version',
};

/**
 * Flags every generated command carries itself: the whole argument object, the output format,
 * the help and the download target. A parameter of the same name moves to `<name>-value`.
 */
export const RESERVED_FLAGS: readonly string[] = ['input', 'format', 'help', 'out'];

export function flagNameOf(param: string): string {
  const scope = SCOPE_FLAGS[param];
  if (scope !== undefined) {
    return scope;
  }

  const kebab = param.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);
  return RESERVED_FLAGS.includes(kebab) ? `${kebab}-value` : kebab;
}
