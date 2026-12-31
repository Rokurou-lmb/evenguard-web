/** Structured values kept in the YAML block at the top of a file. */
export type Fields = Record<string, unknown>;

export const KINDS = ["characters", "sessions"] as const;
export type Kind = (typeof KINDS)[number];

export interface Entry {
  id: string;
  /** The "name" or "title" field, or the id when there is neither. */
  name: string;
  fields: Fields;
  /** Set when the file exists but cannot be read, so the page can still list it. */
  error?: string;
}

export interface StoredFile {
  id: string;
  fields: Fields;
  /** Free Markdown text below the fields. */
  body: string;
  /** Changes whenever the file changes. Send it back when saving. */
  version: string;
}

export interface SaveRequest {
  fields: Fields;
  body: string;
  /** The version last read, or null to create a new file. */
  version: string | null;
}
