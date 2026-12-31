import { expect, test } from "vitest";
import { formatSelection, newestFirst, newDmNote, newSession, splitList, toggleTask, toList } from "../src/web/sessions.js";

const entry = (id: string, fields = {}) => ({ id, name: id, fields });

test("a new session gets the next number, a fixed file name and today's date", () => {
  const session = newSession("The Drowned Lamp", [entry("002-low-tide", { number: 2 }), entry("notes")], new Date(2027, 0, 9, 23, 30));
  expect(session.id).toBe("003-the-drowned-lamp");
  expect(session.fields).toEqual({
    type: "session", format: 1, number: 3, title: "The Drowned Lamp", date: "2027-01-09", characters: [], tags: [],
  });
});

test("file names stay valid for long titles and titles without Latin letters", () => {
  const long = newSession(`${"a".repeat(75)} b`, []).id;
  expect(long.length).toBeLessThanOrEqual(80);
  expect(long).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  expect(newSession("竜", []).id).toBe("001");
});

test("sessions are listed newest first", () => {
  expect(newestFirst([entry("002-b"), entry("010-c", { number: 10 }), entry("001-a")]).map(({ id }) => id)).toEqual(["010-c", "002-b", "001-a"]);
});

test("list fields accept what people write by hand", () => {
  expect(toList(undefined)).toEqual([]);
  expect(toList("oslen")).toEqual(["oslen"]);
  expect(toList([1, "b"])).toEqual(["1", "b"]);
  expect(splitList(" a, b,, a ")).toEqual(["a", "b"]);
});

test("ticking a task changes only its own line", () => {
  const body = "- [ ] a\n  - [x] b\n1. [ ] c [ ]\ntext [ ]";
  expect(toggleTask(body, 1)).toBe("- [x] a\n  - [x] b\n1. [ ] c [ ]\ntext [ ]");
  expect(toggleTask(body, 2)).toContain("  - [ ] b");
  expect(toggleTask(body, 3)).toContain("1. [x] c [ ]");
  expect(toggleTask(body, 4)).toBe(body);
  expect(toggleTask(body, 99).startsWith(body)).toBe(true);
});

test("formatting wraps the selection or marks its lines", () => {
  expect(formatSelection("a word", 2, 6, "bold")).toEqual({ start: 2, end: 6, insert: "**word**", select: [4, 8] });
  expect(formatSelection("x\none\ntwo", 3, 9, "list")).toMatchObject({ start: 2, end: 9, insert: "- one\n- two" });
});

test("DM notes with the same title get different file names", () => {
  expect(newDmNote("The Traitor!", []).id).toBe("the-traitor");
  expect(newDmNote("The traitor", [entry("the-traitor"), entry("the-traitor-2")]).id).toBe("the-traitor-3");
  expect(newDmNote("???", []).id).toBe("note");
});
