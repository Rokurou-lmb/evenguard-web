import { expect, test } from "vitest";
import { joinSections, type Section, splitSections } from "../src/web/character/sections.js";

const write = (sections: Section[], title: string, text: string) =>
  joinSections(sections.map((section) => (section.title === title ? { ...section, text } : section)));

test.each([
  "",
  "\n\n",
  "Only text, no heading",
  "Intro\n\n## Features\nTight\n## Notes\n\n\nLoose  \n\n\n## Empty\n",
  "## Spells\r\n\r\nLight\r\n\r\n### Level 1\r\nBless\r\n",
  "## Notes\n\n```\n## not a heading\n```\n\n~~~\n```\n## nor this\n~~~\n\n## Real ##\n\nx",
])("text that was not edited is saved unchanged: %j", (body) => {
  // Blank lines alone carry nothing, so they may go.
  expect(joinSections(splitSections(body))).toBe(body.trim() === "" ? "" : body);
});

test("headings inside code stay text, and unknown sections are shown", () => {
  const sections = splitSections("## Notes\n\n```\n## no\n```\n\n## Allies\n\nOslen\n");
  expect(sections.map((section) => section.title)).toEqual(["Notes", "Allies", "Features", "Spells", "Backstory"]);
});

test("an edit changes only its own section", () => {
  expect(write(splitSections("## Spells\n\nLight\n\n## Notes\n\nOld\n"), "Spells", "Bless")).toBe("## Spells\n\nBless\n\n## Notes\n\nOld\n");
});

test("text can be added to an empty and to a missing section", () => {
  expect(write(splitSections("## Spells\n## Notes\n\nOld"), "Spells", "Bless")).toBe("## Spells\n\nBless\n\n## Notes\n\nOld");
  const added = write(splitSections("## Notes\n\nOld"), "Backstory", "Born at sea.");
  expect(added).toBe("## Notes\n\nOld\n\n## Backstory\n\nBorn at sea.\n\n");
  expect(splitSections(added).find((section) => section.title === "Backstory")?.text).toBe("Born at sea.");
});
