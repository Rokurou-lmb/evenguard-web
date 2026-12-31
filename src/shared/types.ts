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

/** The file name of an uploaded picture. The server makes it from the content. */
const PICTURE = /^[0-9a-f]{32}\.(?:jpg|png|webp|gif)$/;
export const isPicture = (value: unknown): value is string => typeof value === "string" && PICTURE.test(value);

export const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const MAX_PICTURE_MB = 10;

/** What everyone in a campaign sees of a player's character. */
export interface PartyMember {
  id: string;
  name: string;
  portrait: string;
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

/** The colour themes to choose from. Their colours are in src/web/themes.css. */
export const THEMES = [
  { id: "solarized-light", name: "Solarized Light", scheme: "light" },
  { id: "catppuccin-latte", name: "Catppuccin Latte", scheme: "light" },
  { id: "gruvbox-light", name: "Gruvbox Light", scheme: "light" },
  { id: "solarized-dark", name: "Solarized Dark", scheme: "dark" },
  { id: "nord", name: "Nord", scheme: "dark" },
  { id: "dracula", name: "Dracula", scheme: "dark" },
  { id: "gruvbox-dark", name: "Gruvbox Dark", scheme: "dark" },
  { id: "catppuccin-mocha", name: "Catppuccin Mocha", scheme: "dark" },
] as const;
export type Theme = (typeof THEMES)[number]["id"];

export const isTheme = (value: unknown): value is Theme => THEMES.some(({ id }) => id === value);

export interface Me {
  username: string | null;
  /** Null for the default, which follows the light or dark setting of the device. */
  theme: Theme | null;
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
