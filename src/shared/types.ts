/** Structured values kept in the YAML block at the top of a file. */
export type Fields = Record<string, unknown>;

export const KINDS = ["characters", "sessions", "dm-notes"] as const;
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

export type Role = "dm" | "player";

export interface Campaign extends Entry {
  /** What the person asking is in this campaign. */
  role: Role;
}

export interface Members {
  dm: string;
  /** canReset is false for someone who is also in another DM's campaign. */
  players: { username: string; canReset: boolean }[];
}

export interface Me {
  username: string | null;
  /** True until the first account exists. */
  needsSetup: boolean;
}

/** A one-time link. The page adds the token to its own address. */
export interface Link {
  token: string;
  expires: string;
}

/** What a one-time link is for. */
export type LinkInfo =
  | { kind: "setup" }
  | { kind: "invite"; campaign: string }
  | { kind: "reset"; username: string };

export const MIN_PASSWORD_LENGTH = 10;
