import type { RegisterEntry } from "../shared/types.js";
import { toId } from "./api.js";

/** An @ inside a word, as in a mail address, is not a tag. */
const START = String.raw`(?<![\p{L}\p{N}@./-])@`;
/** Finds [[maelis-thornwick]], @maelis-thornwick and @maelis_thornwick. */
const LINKS = new RegExp(String.raw`\[\[([a-z0-9-]+)\]\]|${START}([a-z0-9]+(?:[-_]+[a-z0-9]+)*)(?![\p{L}\p{M}\p{N}])`, "giu");
const TYPING = new RegExp(String.raw`${START}([\p{L}\p{M}\p{N}_-]*)$`, "u");

/** The tag that is being typed right before the cursor, or null. */
export function mentionAt(text: string, cursor: number): { start: number; query: string } | null {
  const line = text.slice(text.lastIndexOf("\n", cursor - 1) + 1, cursor);
  const match = TYPING.exec(line);
  return match && { start: cursor - match[0].length, query: match[1]! };
}

/** The characters with a word that starts with the search, those whose whole name does first. */
export function matching<T extends Pick<RegisterEntry, "id" | "name">>(entries: T[], search: string): T[] {
  const wanted = `-${toId(search)}`;
  // Letters that a file name cannot hold match nothing, instead of everything.
  if (wanted === "-" && /[\p{L}\p{N}]/u.test(search)) return entries.filter(({ name }) => name.toLowerCase().includes(search.toLowerCase()));
  const rank = ({ id, name }: T) => {
    const places = [`-${toId(name)}`, `-${id}`].map((text) => text.indexOf(wanted)).filter((place) => place !== -1);
    return places.length === 0 ? -1 : Math.min(1, ...places);
  };
  return entries
    .map((entry) => ({ entry, rank: rank(entry) }))
    .filter(({ rank }) => rank !== -1)
    .sort((a, b) => a.rank - b.rank || a.entry.name.localeCompare(b.entry.name))
    .map(({ entry }) => entry);
}

export interface TextPart {
  text: string;
  /** The character that this part tags. */
  id?: string;
  /** False for an @ tag, which can also be an ordinary word. */
  certain?: boolean;
}

/** Splits text into plain parts and tags. */
export function splitMentions(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(LINKS)) {
    const [whole, link, tag] = match;
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    if (link !== undefined) parts.push({ text: link, id: link, certain: true });
    else parts.push({ text: whole, id: tag!.toLowerCase().replace(/_+/g, "-"), certain: false });
    end = match.index + whole.length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}

/** The tagged characters that players do not know about yet. */
export function hiddenIn(text: string, entries: RegisterEntry[]): RegisterEntry[] {
  const tagged = new Set(splitMentions(text).map(({ id }) => id));
  return entries.filter(({ id, visible }) => !visible && tagged.has(id));
}
