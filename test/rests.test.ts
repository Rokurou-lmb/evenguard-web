import { expect, test } from "vitest";
import { canRest, longRest, normalize, shortRest } from "../src/shared/rules.js";

const character = (change = {}) =>
  normalize({
    rules: "2024",
    classes: [
      { name: "Fighter", level: 5, hitDie: 10, hitDiceUsed: 4 },
      { name: "Wizard", level: 3, hitDie: 6, hitDiceUsed: 3 },
    ],
    hp: { max: 50, current: 12, temp: 6 },
    exhaustion: 2,
    spellcasting: { ability: "int", slots: { 1: { max: 4, used: 3 }, 2: { max: 2, used: 2 } } },
    resources: [
      { name: "Second Wind", max: 3, used: 3, regain: { shortRest: 1, longRest: "all" } },
      { name: "Action Surge", max: 1, used: 1, regain: { shortRest: "all" } },
      { name: "Wand", max: 7, used: 5, regain: { longRest: 3 } },
      { name: "Yearly boon", max: 1, used: 1 },
    ],
    ...change,
  });
const diceUsed = (c: ReturnType<typeof character>) => c.classes.map((k) => k.hitDiceUsed);
const slotsUsed = (c: ReturnType<typeof character>) => Object.values(c.spellcasting.slots).map((slot) => slot.used);

test("a 2024 long rest restores all hit points, hit dice and slots, and one level of exhaustion", () => {
  const c = longRest(character(), false);
  expect(c.hp).toEqual({ max: 50, current: 50, temp: 0 });
  expect(diceUsed(c)).toEqual([0, 0]);
  expect(slotsUsed(c)).toEqual([0, 0]);
  expect(c.exhaustion).toBe(1);
});

test("a 2014 long rest returns half of all hit dice, the largest first", () => {
  expect(diceUsed(longRest(character({ rules: "2014" }), true))).toEqual([0, 3]);
  expect(diceUsed(longRest(character({ rules: "2014", classes: [{ level: 5, hitDie: 8, hitDiceUsed: 5 }] }), true))).toEqual([3]);
  expect(diceUsed(longRest(character({ rules: "2014", classes: [{ level: 1, hitDie: 8, hitDiceUsed: 1 }] }), true))).toEqual([0]);
});

test("in 2014 exhaustion goes down only with food and drink", () => {
  expect(longRest(character({ rules: "2014" }), true).exhaustion).toBe(1);
  expect(longRest(character({ rules: "2014" }), false).exhaustion).toBe(2);
  expect(longRest(character({ exhaustion: 0 }), true).exhaustion).toBe(0);
});

test("a 2014 long rest heals to the maximum that exhaustion still leaves", () => {
  expect(longRest(character({ rules: "2014", exhaustion: 5 }), true).hp.current).toBe(25);
  expect(longRest(character({ rules: "2014", exhaustion: 4 }), true).hp.current).toBe(50);
});

test("limited uses return as each one says, and a long rest covers what a short rest restores", () => {
  expect(shortRest(character(), [], 0).resources.map((r) => r.used)).toEqual([2, 0, 5, 1]);
  expect(longRest(character(), true).resources.map((r) => r.used)).toEqual([0, 0, 2, 1]);
});

test("a short rest spends hit dice and heals, and keeps temporary hit points and exhaustion", () => {
  const c = shortRest(character(), [1, 0], 9);
  expect(c.hp).toEqual({ max: 50, current: 21, temp: 6 });
  expect(diceUsed(c)).toEqual([5, 3]);
  expect(c.exhaustion).toBe(2);
  expect(shortRest(character(), [1, 0], 999).hp.current).toBe(50);
});

test("slots return on a short rest only when the character says so", () => {
  expect(slotsUsed(shortRest(character(), [], 0))).toEqual([3, 2]);
  const slots = { 3: { max: 2, used: 2 } };
  expect(slotsUsed(shortRest(character({ spellcasting: { ability: "cha", shortRest: true, slots } }), [], 0))).toEqual([0]);
});

test("who can rest", () => {
  const down = { hp: { max: 50, current: 0 } };
  expect(canRest(character(down), "long")).toBe(false);
  expect(canRest(character(down), "short")).toBe(false);
  expect(canRest(character({ ...down, rules: "2014" }), "long")).toBe(false);
  expect(canRest(character({ ...down, rules: "2014" }), "short")).toBe(true);
  expect(canRest(character({ exhaustion: 6 }), "long")).toBe(false);
});
