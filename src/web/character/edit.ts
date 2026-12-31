import type { Fields } from "../../shared/types.js";

export type Path = (string | number)[];

/**
 * Returns a copy with one value changed. Missing or unusable parents are created, and everything else
 * stays as it is in the file, including fields the sheet does not know. `undefined` removes the value.
 */
export function setIn(fields: Fields, path: Path, value: unknown): Fields {
  return change(fields, path, value) as Fields;
}

function change(node: unknown, [key, ...rest]: Path, value: unknown): unknown {
  if (key === undefined) return value;
  const isObject = typeof node === "object" && node !== null;
  if (typeof key === "number") {
    const list: unknown[] = isObject && Array.isArray(node) ? [...node] : [];
    if (rest.length === 0 && value === undefined) list.splice(key, 1);
    else list[key] = change(list[key], rest, value);
    return list;
  }
  const map: Fields = isObject && !Array.isArray(node) ? { ...(node as Fields) } : {};
  if (rest.length === 0 && value === undefined) delete map[key];
  else map[key] = change(map[key], rest, value);
  return map;
}
