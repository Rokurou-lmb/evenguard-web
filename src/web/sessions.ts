import type { Entry, Fields } from "../shared/types.js";
import { toId } from "./api.js";

const TEMPLATE = "## Summary\n\n\n## Notes\n\n- \n\n## Loot\n\n- \n\n## Open threads\n\n- [ ] \n";

/** The session number from the fields, or from a file name such as "003-the-drowned-lamp". */
export function sessionNumber({ id, fields }: Pick<Entry, "id" | "fields">): number {
  if (typeof fields.number === "number") return fields.number;
  return Number(/^\d+/.exec(id)?.[0] ?? 0);
}

export const newestFirst = (sessions: Entry[]) =>
  [...sessions].sort((a, b) => sessionNumber(b) - sessionNumber(a) || b.id.localeCompare(a.id));

/** A new session file. Its name never changes afterwards, so links to it keep working. */
export function newSession(title: string, existing: Entry[], today = new Date()): { id: string; fields: Fields; body: string } {
  const number = Math.max(0, ...existing.map(sessionNumber)) + 1;
  const id = [String(number).padStart(3, "0"), toId(title)].filter(Boolean).join("-").slice(0, 80).replace(/-+$/, "");
  const two = (value: number) => String(value).padStart(2, "0");
  const date = `${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}`;
  return {
    id,
    fields: { type: "session", format: 1, number, title, date, characters: [], tags: [] },
    body: TEMPLATE,
  };
}

/** A new private note of the DM. A second note with the same title gets a number in its file name. */
export function newDmNote(title: string, existing: Entry[]): { id: string; fields: Fields; body: string } {
  const base = toId(title).slice(0, 70).replace(/-+$/, "") || "note";
  const taken = new Set(existing.map(({ id }) => id));
  let id = base;
  for (let number = 2; taken.has(id); number++) id = `${base}-${number}`;
  return { id, fields: { type: "dm-note", format: 1, title }, body: "" };
}

/** Reads a list field, which someone may have written by hand as a single value. */
export function toList(value: unknown): string[] {
  if (value === undefined || value === null || value === "") return [];
  return (Array.isArray(value) ? value : [value]).map(String);
}

export const splitList = (text: string) => [...new Set(text.split(",").map((item) => item.trim()).filter(Boolean))];

/** Ticks or unticks the task on a line, counted from 1. */
export function toggleTask(body: string, line: number): string {
  const lines = body.split("\n");
  lines[line - 1] = (lines[line - 1] ?? "").replace(
    /^([\s>]*(?:(?:[-*+]|\d+[.)])\s+)+\[)([ xX])(?=\])/,
    (_, before: string, mark: string) => before + (mark === " " ? "x" : " "),
  );
  return lines.join("\n");
}

export type Format = "bold" | "italic" | "heading" | "list" | "task" | "quote";
const AROUND: Partial<Record<Format, string>> = { bold: "**", italic: "*" };
const BEFORE: Partial<Record<Format, string>> = { heading: "## ", list: "- ", task: "- [ ] ", quote: "> " };

/** What to insert, where, and what to select afterwards, to format the selected text. */
export function formatSelection(text: string, start: number, end: number, format: Format) {
  const around = AROUND[format];
  if (around) {
    const inner = text.slice(start, end) || "text";
    const from = start + around.length;
    return { start, end, insert: around + inner + around, select: [from, from + inner.length] as const };
  }
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const insert = text.slice(lineStart, end).split("\n").map((line) => BEFORE[format] + line).join("\n");
  const after = lineStart + insert.length;
  return { start: lineStart, end, insert, select: [after, after] as const };
}
