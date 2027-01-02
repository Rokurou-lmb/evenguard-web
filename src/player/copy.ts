import { strFromU8, strToU8, unzip, zip } from "fflate";
import { parseMarkdown } from "../shared/markdown.js";
import { type Fields, isId, isPicture, pictureType } from "../shared/types.js";
import { toId } from "../web/api.js";
import type { Folder } from "./files.js";

const MIME = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };

/** Puts all files of a character into one ZIP file, in the same folders as on a server. */
export async function pack({ texts, pictures }: Folder): Promise<Blob> {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, text] of texts) entries[`${path}.md`] = strToU8(text);
  for (const [path, picture] of pictures) entries[`pictures/${path}`] = new Uint8Array(await picture.arrayBuffer());
  const packed = await new Promise<Uint8Array>((resolve, reject) => zip(entries, (error, data) => (error ? reject(error) : resolve(data))));
  return new Blob([packed as Uint8Array<ArrayBuffer>], { type: "application/zip" });
}

/** Reads a copy that the app saved, or a single Markdown file of a character. */
export async function unpack(file: File): Promise<{ name: string } & Folder> {
  const content = new Uint8Array(await file.arrayBuffer());
  const isZip = content[0] === 0x50 && content[1] === 0x4b;
  const entries = isZip ? await unzipped(content, file.name) : { [`characters/${toId(file.name.replace(/\.md$/i, "")) || "character"}.md`]: content };

  const texts = new Map<string, string>();
  const pictures = new Map<string, Blob>();
  for (const [path, data] of Object.entries(entries)) {
    // Someone may have packed the files again inside another folder.
    const text = /(?:^|\/)((characters|sessions)\/([^/]+))\.md$/.exec(path);
    const picture = /(?:^|\/)pictures\/((?:characters|sessions)\/([^/]+)\/([^/]+))$/.exec(path);
    if (text && isId(text[3]!)) texts.set(text[1]!, strFromU8(data));
    else if (picture && isId(picture[2]!) && isPicture(picture[3])) {
      const type = pictureType(data);
      if (type) pictures.set(picture[1]!, new Blob([data as Uint8Array<ArrayBuffer>], { type: MIME[type] }));
    }
  }
  const characters = [...texts].filter(([path]) => path.startsWith("characters/"));
  if (characters.length !== 1) {
    throw new Error(characters.length === 0 ? `There is no character in "${file.name}".` : `"${file.name}" holds more than one character. Open a file with only one.`);
  }
  let fields: Fields;
  try {
    for (const text of texts.values()) parseMarkdown(text);
    fields = parseMarkdown(characters[0]![1]).fields;
  } catch (problem) {
    throw new Error(`"${file.name}" can't be read. ${(problem as Error).message}`);
  }
  // Any text could be a Markdown file, and a picture or a letter is not a character.
  if (Object.keys(fields).length === 0) throw new Error(`There is no character in "${file.name}".`);
  const name = typeof fields.name === "string" && fields.name ? fields.name : characters[0]![0].split("/")[1]!;
  return { name, texts, pictures };
}

function unzipped(content: Uint8Array, name: string): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) =>
    unzip(content, (error, entries) => (error ? reject(new Error(`"${name}" can't be opened. It may be damaged.`)) : resolve(entries))),
  );
}
