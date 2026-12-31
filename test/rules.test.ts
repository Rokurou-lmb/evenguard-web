import assert from "node:assert/strict";
import { test } from "vitest";
import {
  ABILITIES, SKILLS, abilityModifier, calculate, exhaustionEffects, heal, int, normalize,
  proficiencyBonus, signed, takeDamage, totalLevel, trainingBonus,
} from "../src/shared/rules.js";

const paladin = {
  rules: "2024", name: "Maren Voss", classes: [{ name: "Paladin", level: 5, hitDie: 10 }],
  abilities: { str: 16, dex: 10, con: 14, int: 8, wis: 12, cha: 16 },
  saveProficiencies: ["wis", "cha"],
  skills: { athletics: "proficient", persuasion: "expertise", stealth: "half", perception: "proficient" },
  hp: { max: 44, current: 31, temp: 5 }, ac: 18, speed: 30,
  attacks: [{ name: "Longsword", ability: "str", damage: "1d8", damageType: "slashing", bonus: 1 }],
  spellcasting: { ability: "cha", slots: { 1: { max: 4, used: 1 }, 2: { max: 2, used: 0 } } },
};
const calc = (change = {}) => calculate(normalize({ ...paladin, ...change }));

test("ability modifiers match the published table for every score from 1 to 30", () => {
  const table = [-5, -4, -4, -3, -3, -2, -2, -1, -1, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10];
  assert.deepEqual(table.map((_, i) => abilityModifier(i + 1)), table);
});
test("proficiency bonus matches the published table for levels 1 to 20", () => {
  const table = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6];
  assert.deepEqual(table.map((_, i) => proficiencyBonus(i + 1)), table);
});
test("there are 6 abilities and 18 skills", () => {
  assert.equal(ABILITIES.length, 6);
  assert.equal(new Set(SKILLS.map((s) => s.id)).size, 18);
});
test("multiclass levels add up to one proficiency bonus", () => {
  assert.equal(totalLevel([{ level: 5 }, { level: 4 }]), 9);
  assert.equal(calc({ classes: [{ level: 5 }, { level: 4 }] }).proficiencyBonus, 4);
});
test("half proficiency rounds down and expertise doubles", () => {
  assert.deepEqual((["none", "half", "proficient", "expertise"] as const).map((t) => trainingBonus(t, 3)), [0, 1, 3, 6]);
});
test("a level 5 paladin gets the right numbers", () => {
  const c = calc();
  assert.deepEqual(c.modifiers, { str: 3, dex: 0, con: 2, int: -1, wis: 1, cha: 3 });
  assert.deepEqual(c.saves, { str: 3, dex: 0, con: 2, int: -1, wis: 4, cha: 6 });
  assert.equal(c.skills.athletics, 6);
  assert.equal(c.skills.persuasion, 9);
  assert.equal(c.skills.stealth, 1);
  assert.equal(c.skills.arcana, -1);
  assert.equal(c.passivePerception, 14);
  assert.equal(c.spellSaveDc, 14);
  assert.equal(c.spellAttack, 6);
  assert.deepEqual(c.attacks, [{ toHit: 7, damageBonus: 4 }]);
});
test("item bonuses reach saves and initiative", () => {
  const c = calc({ saveBonus: 1, initiativeBonus: 5 });
  assert.equal(c.saves.wis, 5);
  assert.equal(c.initiative, 5);
});
test("2024 exhaustion lowers rolls and speed but not DCs or passive scores", () => {
  const c = calc({ exhaustion: 2 });
  assert.equal(c.saves.wis, 0);
  assert.equal(c.skills.athletics, 2);
  assert.equal(c.initiative, -4);
  assert.equal(c.attacks[0]?.toHit, 3);
  assert.equal(c.attacks[0]?.damageBonus, 4);
  assert.equal(c.speed, 20);
  assert.equal(c.spellSaveDc, 14);
  assert.equal(c.passivePerception, 14);
});
test("2014 exhaustion follows its table", () => {
  const at = (l: number) => exhaustionEffects("2014", l, 30, 45);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((l) => at(l).speed), [30, 30, 15, 15, 15, 0, 0]);
  assert.deepEqual([3, 4].map((l) => at(l).maxHp), [45, 22]);
  assert.deepEqual([0, 1].map((l) => at(l).checksDisadvantage), [false, true]);
  assert.deepEqual([2, 3].map((l) => at(l).savesAndAttacksDisadvantage), [false, true]);
  assert.equal(at(6).dead, true);
  assert.equal(calc({ rules: "2014", exhaustion: 2 }).skills.athletics, 6);
});
test("no spellcasting ability means no DC", () => assert.equal(calc({ spellcasting: {} }).spellSaveDc, null));
test("damage uses temporary hit points first and stops at 0", () => {
  assert.deepEqual(takeDamage({ max: 44, current: 31, temp: 5 }, 8), { max: 44, current: 28, temp: 0 });
  assert.deepEqual(takeDamage({ max: 44, current: 3, temp: 0 }, 50), { max: 44, current: 0, temp: 0 });
  assert.deepEqual(takeDamage({ max: 44, current: 3, temp: 9 }, 4), { max: 44, current: 3, temp: 5 });
});
test("healing stops at the maximum and never lowers hit points", () => {
  assert.equal(heal({ max: 44, current: 31, temp: 0 }, 99).current, 44);
  assert.equal(heal({ max: 44, current: 31, temp: 0 }, 5, 22).current, 31);
});
test("an empty or broken file still gives a usable character", () => {
  for (const bad of [undefined, null, "x", [], { abilities: "x", classes: {}, hp: 3, skills: [], attacks: [null] }]) {
    const c = normalize(bad);
    assert.equal(calculate(c).proficiencyBonus, 2);
    assert.equal(c.abilities.str, 10);
  }
});
test("out of range and mistyped values are corrected", () => {
  const c = normalize({ abilities: { str: 99, dex: "14", con: "" }, hp: { max: 10, current: 50 }, skills: { stealth: "yes", magic: "proficient" } });
  assert.equal(c.abilities.str, 30);
  assert.equal(c.abilities.dex, 14);
  assert.equal(c.abilities.con, 10);
  assert.equal(c.hp.current, 10);
  assert.deepEqual(c.skills, {});
  assert.equal(normalize({ rules: 2014 }).rules, "2014");
  assert.equal(int("abc", 0, 5, 3), 3);
});
test("normalizing twice changes nothing", () => {
  const once = normalize(paladin);
  assert.deepEqual(normalize(once), once);
});
test("signed numbers use a real minus sign", () => assert.deepEqual([2, 0, -1].map(signed), ["+2", "+0", "\u22121"]));
test("the sample character from the plan calculates to its expected numbers", () => {
  const c = normalize({
    rules: "2024", classes: [{ name: "Cleric", level: 3, hitDie: 8 }],
    abilities: { str: 13, dex: 10, con: 14, int: 8, wis: 17, cha: 13 }, saveProficiencies: ["wis", "cha"],
    skills: { insight: "proficient" }, spellcasting: { ability: "wis" },
    attacks: [{ name: "Mace", ability: "str", proficient: true, bonus: 0, damage: "1d6" }],
    resources: [{ name: "Channel Divinity", max: 2, used: 1, regain: { shortRest: 1, longRest: "all" } }],
    coins: { gp: 42 }, inventory: [{ name: "Torch", qty: 6 }],
  });
  const n = calculate(c);
  assert.equal(n.proficiencyBonus, 2);
  assert.deepEqual(n.attacks, [{ toHit: 3, damageBonus: 1 }]);
  assert.equal(n.skills.insight, 5);
  assert.equal(n.passivePerception, 13);
  assert.equal(n.spellSaveDc, 13);
  assert.deepEqual(c.resources[0]?.regain, { shortRest: 1, longRest: "all" });
  assert.deepEqual(c.coins, { pp: 0, gp: 42, ep: 0, sp: 0, cp: 0 });
  assert.deepEqual(c.inventory, [{ name: "Torch", qty: 6, note: "" }]);
});
