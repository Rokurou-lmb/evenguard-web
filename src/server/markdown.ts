import { isDeepStrictEqual } from "node:util";
import { type Document, isMap, isScalar, isSeq, parse, parseDocument, stringify } from "yaml";
import type { Fields } from "../shared/types.js";

export class MarkdownFormatError extends Error {}

const FRONT_MATTER = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)??---[ \t]*(?:\r?\n|$)/;

/** Splits a file into its fields and its text. Text without fields is allowed. */
export function parseMarkdown(text: string): { fields: Fields; body: string } {
  const match = FRONT_MATTER.exec(text);
  if (!match) return { fields: {}, body: text };

  let fields: unknown;
  try {
    fields = parse(match[1] ?? "") ?? {};
  } catch (error) {
    throw new MarkdownFormatError(`The fields at the top are not valid YAML: ${(error as Error).message}`);
  }
  if (typeof fields !== "object" || Array.isArray(fields)) {
    throw new MarkdownFormatError("The fields at the top must be a list of names and values.");
  }
  // formatMarkdown writes one blank line between the fields and the text.
  const body = text.slice(match[0].length).replace(/^\r?\n/, "");
  return { fields: fields as Fields, body };
}

const YAML_OPTIONS = { aliasDuplicateObjects: false, lineWidth: 0 };

/**
 * Builds the text of a file. Given the current text, it changes only the fields that differ,
 * so comments and formatting that someone added by hand stay.
 */
export function formatMarkdown(fields: Fields, body: string, current?: string | null): string {
  const yaml = (current && updateYaml(current, fields)) || stringify(fields, YAML_OPTIONS);
  return `---\n${yaml}---\n\n${body}`;
}

/** Returns null when the current fields cannot be updated in place. */
function updateYaml(current: string, fields: Fields): string | null {
  const source = FRONT_MATTER.exec(current)?.[1];
  if (!source) return null;
  try {
    const document = parseDocument(source);
    if (document.errors.length > 0 || !isMap(document.contents)) return null;
    updateNode(document, document.contents, fields);
    const yaml = document.toString(YAML_OPTIONS);
    // Unusual YAML, such as shared anchors, can come out wrong. Then the fields are written afresh.
    return isDeepStrictEqual(parse(yaml), fields) ? yaml : null;
  } catch {
    return null;
  }
}

/** Changes the node in place and returns it, or returns a new node when the type differs. */
function updateNode(document: Document, node: unknown, value: unknown): unknown {
  if (isMap(node) && typeof value === "object" && value !== null && !Array.isArray(value)) {
    const wanted = new Map(Object.entries(value));
    // Keys such as 1 are numbers in YAML but text in JavaScript.
    const keyOf = (key: unknown) => String(isScalar(key) ? key.value : key);
    node.items = node.items.filter((pair) => wanted.has(keyOf(pair.key)));
    for (const pair of node.items) {
      const key = keyOf(pair.key);
      pair.value = updateNode(document, pair.value, wanted.get(key));
      wanted.delete(key);
    }
    for (const [key, added] of wanted) node.items.push(document.createPair(key, added));
    return node;
  }
  if (isSeq(node) && Array.isArray(value)) {
    node.items = value.map((item, index) =>
      index < node.items.length ? updateNode(document, node.items[index], item) : document.createNode(item),
    );
    return node;
  }
  if (isScalar(node) && (typeof value !== "object" || value === null)) {
    if (node.value !== value) node.value = value;
    return node;
  }
  return document.createNode(value);
}
