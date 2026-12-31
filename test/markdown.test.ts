import { expect, test } from "vitest";
import { formatMarkdown, MarkdownFormatError, parseMarkdown } from "../src/server/markdown.js";

test.each([
  ["", {}],
  ["Plain text", { name: "Mira", level: 3 }],
  ["\n\nStarts with blank lines\n", { name: "Mira" }],
  ["---\nlooks: like fields\n---\n", {}],
  ["A rule:\n\n---\n\nmore", { note: "line one\n---\nline two", date: "2026-01-02", code: "007" }],
  ["Umlaute äöü 🐉", { abilities: { str: 8, dex: 16 }, tags: ["a", "b"], empty: null }],
])("text %j and its fields come back unchanged", (body, fields) => {
  expect(parseMarkdown(formatMarkdown(fields, body))).toEqual({ fields, body });
});

test("reads files written by hand", () => {
  expect(parseMarkdown("---\r\nname: Mira\r\n---\r\nHello")).toEqual({ fields: { name: "Mira" }, body: "Hello" });
  expect(parseMarkdown("---\n---\nHello")).toEqual({ fields: {}, body: "Hello" });
  expect(parseMarkdown("Only text")).toEqual({ fields: {}, body: "Only text" });
});

test("refuses broken fields", () => {
  expect(() => parseMarkdown("---\nname: [\n---\n")).toThrow(MarkdownFormatError);
  expect(() => parseMarkdown("---\n- one\n---\n")).toThrow(MarkdownFormatError);
});

test("changing one field keeps comments, order and quotes", () => {
  const current = `---
# Written by hand
name: "Mira" # the rogue
hp: { max: 21, current: 14 }
slots:
  1: { max: 4, used: 1 }
attacks:
  - name: Dagger # silvered
    bonus: 5
old: gone
---
Text`;
  const { fields } = parseMarkdown(current);
  const { old: _, ...kept } = fields;
  const changed = { ...kept, hp: { max: 21, current: 9 }, slots: { 1: { max: 4, used: 2 } }, level: 3 };
  expect(formatMarkdown(changed, "Text", current)).toBe(`---
# Written by hand
name: "Mira" # the rogue
hp: { max: 21, current: 9 }
slots:
  1: { max: 4, used: 2 }
attacks:
  - name: Dagger # silvered
    bonus: 5
level: 3
---

Text`);
});

test("fields that share an anchor are still saved correctly", () => {
  const current = "---\na: &x { n: 1 }\nb: *x\n---\n";
  const fields = { a: { n: 2 }, b: { n: 1 } };
  expect(parseMarkdown(formatMarkdown(fields, "", current)).fields).toEqual(fields);
});
