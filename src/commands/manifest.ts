/**
 * How a parameter of a tool is taken on the command line: a typed flag for a scalar, a
 * repeatable flag for a list of strings, JSON text or a file for anything deeper.
 */
export type ParamKind = 'string' | 'number' | 'boolean' | 'enum' | 'string-array' | 'json';

export interface ToolParam {
  name: string;
  kind: ParamKind;
  required: boolean;
  nullable: boolean;
  /** The values of an `enum` parameter; null for every other kind. */
  enum: string[] | null;
  description: string;
}

export interface ToolEntry {
  name: string;
  description: string;
  params: ToolParam[];
  /**
   * JSON pointers into the arguments where the tool takes a file reference. A local path given
   * there is uploaded first and replaced by the reference.
   */
  filePaths: string[];
}

/** The tools of the server reduced to what the command line needs. */
export interface ToolManifest {
  tools: ToolEntry[];
}
