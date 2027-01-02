/** Structured values kept in the YAML block at the top of a file. */
export type Fields = Record<string, unknown>;

export const KINDS = ["characters", "sessions", "dm-notes"] as const;
export type Kind = (typeof KINDS)[number];

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ID_LENGTH = 80;

/** Whether a text can be the name of a file or folder. */
export const isId = (id: string) => id.length <= MAX_ID_LENGTH && ID.test(id);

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

/** Goes by the content, because a browser only guesses the type from the file name. */
export function pictureType(content: Uint8Array): "jpg" | "png" | "gif" | "webp" | null {
  const text = String.fromCharCode(...content.subarray(0, 12));
  if (text.startsWith("\xff\xd8\xff")) return "jpg";
  if (text.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (text.startsWith("GIF87a") || text.startsWith("GIF89a")) return "gif";
  return text.startsWith("RIFF") && text.startsWith("WEBP", 8) ? "webp" : null;
}

export const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const MAX_PICTURE_MB = 10;

/** A character in the register of a campaign. Players get only what they may know about it. */
export interface RegisterEntry {
  id: string;
  name: string;
  /** The file of the main picture, or null. */
  portrait: string | null;
  /** What everyone may read about the character. */
  about: string;
  /** True when no player plays the character. */
  npc: boolean;
  /** Whether players see it too. Always true for their own characters. */
  visible: boolean;
  /** Whether the person asking may open the sheet. */
  canOpen: boolean;
  /** Who plays it. Only the DM gets this. */
  owner?: string | null;
  /** Set when the file cannot be read. Only the DM gets this. */
  error?: string;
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

/** Goes up when an older player app and a newer server, or the other way round, no longer understand each other. */
export const API_VERSION = 1;

export interface Me {
  apiVersion: number;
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

/** The answer to signing in or using a link. The page gets a cookie, and the player app a token that it sends itself. */
export interface SignedIn {
  token?: string;
  /** The id of the campaign that an invite was for. */
  campaign?: string;
}

/** What a one-time link is for. */
export type LinkInfo =
  | { kind: "setup" }
  | { kind: "invite"; campaign: string }
  | { kind: "reset"; username: string };

export const MIN_PASSWORD_LENGTH = 10;
