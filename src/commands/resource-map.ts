/** Where a tool is mounted in the command tree, and the parameters the mount sets itself. */
export interface Placement {
  path: string[];
  fixed?: Record<string, unknown>;
}

export const RESOURCE_MAP: Record<string, Placement[]> = {};
