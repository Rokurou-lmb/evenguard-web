import { expect, test } from "vitest";
import { setIn } from "../src/web/character/edit.js";

test("a change keeps every other field and leaves the original alone", () => {
  const fields = { owner: "sam", homebrew: { luck: 3 }, hp: { max: 10, current: 4, note: "x" } };
  expect(setIn(fields, ["hp", "current"], 7)).toEqual({ ...fields, hp: { max: 10, current: 7, note: "x" } });
  expect(fields.hp.current).toBe(4);
});

test("missing and unusable parents are created", () => {
  expect(setIn({}, ["classes", 0, "name"], "Bard")).toEqual({ classes: [{ name: "Bard" }] });
  expect(setIn({ spellcasting: "none" }, ["spellcasting", "slots", "1"], { max: 2 })).toEqual({
    spellcasting: { slots: { 1: { max: 2 } } },
  });
});

test("undefined removes a field or a list entry", () => {
  expect(setIn({ skills: { stealth: "half", arcana: "half" } }, ["skills", "stealth"], undefined)).toEqual({ skills: { arcana: "half" } });
  expect(setIn({ attacks: ["a", "b", "c"] }, ["attacks", 1], undefined)).toEqual({ attacks: ["a", "c"] });
});
