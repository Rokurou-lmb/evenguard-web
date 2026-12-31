import { expect, test } from "vitest";
import { clampShare, shareAfterKey } from "../src/web/split.js";

test("neither side of the divider can get too narrow", () => {
  expect(clampShare(40)).toBe(40);
  expect(clampShare(-10)).toBe(25);
  expect(clampShare(99)).toBe(75);
  expect(clampShare(Number.NaN)).toBe(50);
});

test("the keyboard moves the divider within its limits", () => {
  expect(shareAfterKey(50, "ArrowLeft")).toBe(45);
  expect(shareAfterKey(74, "ArrowRight")).toBe(75);
  expect(shareAfterKey(50, "Home")).toBe(25);
  expect(shareAfterKey(50, "Tab")).toBe(null);
});
