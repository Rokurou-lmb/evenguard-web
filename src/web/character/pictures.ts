import type { Fields } from "../../shared/types.js";

const listOf = ({ pictures }: Fields): unknown[] => (Array.isArray(pictures) ? pictures : []);
const isOf = (entry: unknown, file: string) => typeof entry === "object" && entry !== null && "file" in entry && entry.file === file;

/** Adds a picture to the gallery unless it is already there. */
export function addPicture(fields: Fields, file: string, asPortrait: boolean): Fields {
  const pictures = listOf(fields);
  return {
    ...fields,
    pictures: pictures.some((entry) => isOf(entry, file)) ? pictures : [...pictures, { file }],
    ...(asPortrait ? { portrait: file } : {}),
  };
}

export function removePicture(fields: Fields, file: string): Fields {
  const { portrait, ...rest } = { ...fields, pictures: listOf(fields).filter((entry) => !isOf(entry, file)) } as Fields;
  return portrait === undefined || portrait === file ? rest : { ...rest, portrait };
}

export function setCaption(fields: Fields, file: string, caption: string): Fields {
  return { ...fields, pictures: listOf(fields).map((entry) => (isOf(entry, file) ? { ...(entry as object), caption } : entry)) };
}
