import { isPicture, type Kind, KINDS } from "../shared/types.js";

export const SIZES = { small: "Small", medium: "Medium", full: "Full width" } as const;
export type Size = keyof typeof SIZES;

/** The address of a picture as seen from the Markdown file, so that other Markdown apps show it too. */
const addressOf = (kind: Kind, id: string, file: string) => `../pictures/${kind}/${id}/${file}`;

/** Answers null for a picture that was not uploaded here. */
export function pictureAt(address: string): { kind: Kind; id: string; file: string } | null {
  const [, kind, id = "", file] = /^\.\.\/pictures\/([a-z-]+)\/([a-z0-9-]+)\/([^/]+)$/.exec(address) ?? [];
  const known = KINDS.find((name) => name === kind);
  return known && isPicture(file) ? { kind: known, id, file } : null;
}

/** Splits "The lamp room|small". A picture without a size is medium. */
export function readCaption(text: string): { caption: string; size: Size } {
  const [, caption = "", size = "medium"] = /^(.*?)(?:\|(small|medium|full))?$/s.exec(text) ?? [];
  return { caption, size: size as Size };
}

/** What to insert for new pictures, in paragraphs of their own, and where the first caption goes. */
export function embedPictures(body: string, start: number, end: number, kind: Kind, id: string, files: string[], size: Size) {
  const before = body.slice(0, start);
  const after = body.slice(end);
  const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const tail = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const insert = lead + files.map((file) => `![|${size}](${addressOf(kind, id, file)})`).join("\n\n") + tail;
  return { insert, caption: start + lead.length + 2 };
}

/** Changes the size of the picture whose Markdown stands between the two positions. */
export function resizePicture(body: string, start: number, end: number, size: Size): string {
  const changed = body.slice(start, end).replace(/^!\[(.*?)(?:\|(?:small|medium|full))?\]\(/s, (_, caption: string) => `![${caption}|${size}](`);
  return body.slice(0, start) + changed + body.slice(end);
}
