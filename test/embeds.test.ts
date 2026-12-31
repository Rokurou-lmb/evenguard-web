import { expect, test } from "vitest";
import { embedPictures, pictureAt, readCaption, resizePicture } from "../src/web/embeds.js";

const a = `${"a".repeat(32)}.jpg`;
const b = `${"b".repeat(32)}.png`;
const add = (body: string, start: number, files = [a], end = start) => {
  const { insert, caption } = embedPictures(body, start, end, "sessions", "003-lamp", files, "small");
  return { text: body.slice(0, start) + insert + body.slice(end), caption };
};

test("a picture gets a paragraph of its own, and the caption comes next", () => {
  const embed = `![|small](../pictures/sessions/003-lamp/${a})`;
  expect(add("", 0)).toEqual({ text: `${embed}\n\n`, caption: 2 });
  expect(add("One two", 3).text).toBe(`One\n\n${embed}\n\n two`);
  expect(add("One\n\nTwo", 3).text).toBe(`One\n\n${embed}\n\nTwo`);
  const { text, caption } = add("One\nTwo", 4);
  expect(text).toBe(`One\n\n${embed}\n\nTwo`);
  expect(text.slice(caption - 2, caption + 1)).toBe("![|");
});

test("several pictures stay in order", () => {
  expect(add("", 0, [a, b]).text).toMatch(/a\.jpg\)\n\n!\[\|small\]\(.*b\.png\)\n\n$/);
});

test("only uploaded pictures are recognised", () => {
  expect(pictureAt(`../pictures/dm-notes/x/${a}`)).toEqual({ kind: "dm-notes", id: "x", file: a });
  for (const other of [`https://example.com/${a}`, `../pictures/other/x/${a}`, "../pictures/sessions/x/map.svg", `../pictures/sessions/../${a}`]) {
    expect(pictureAt(other)).toBe(null);
  }
});

test("the size is read from the caption and can be changed", () => {
  expect(readCaption("Lamp room|full")).toEqual({ caption: "Lamp room", size: "full" });
  expect(readCaption("Lamp | room")).toEqual({ caption: "Lamp | room", size: "medium" });
  const body = "x ![Lamp|small](p) ![Two](q)";
  expect(resizePicture(body, 2, 18, "full")).toBe("x ![Lamp|full](p) ![Two](q)");
  expect(resizePicture(body, 19, body.length, "small")).toBe("x ![Lamp|small](p) ![Two|small](q)");
});
