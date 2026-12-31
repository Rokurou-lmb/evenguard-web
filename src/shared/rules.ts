import { isPicture } from "./types.js";

// D&D 5e sheet maths. No dependencies and no I/O: a character goes in, calculated numbers come out.
// Calculated numbers are never written to the character's file.

export type Ability = "str" | "dex" | "con" | "int" | "wis" | "cha";
export type Training = "none" | "half" | "proficient" | "expertise";
export type Rules = "2014" | "2024";

export const ABILITIES: { id: Ability; name: string }[] = [
  { id: "str", name: "Strength" },
  { id: "dex", name: "Dexterity" },
  { id: "con", name: "Constitution" },
  { id: "int", name: "Intelligence" },
  { id: "wis", name: "Wisdom" },
  { id: "cha", name: "Charisma" },
];

export const SKILLS: { id: string; name: string; ability: Ability }[] = [
  { id: "athletics", name: "Athletics", ability: "str" },
  { id: "acrobatics", name: "Acrobatics", ability: "dex" },
  { id: "sleightOfHand", name: "Sleight of Hand", ability: "dex" },
  { id: "stealth", name: "Stealth", ability: "dex" },
  { id: "arcana", name: "Arcana", ability: "int" },
  { id: "history", name: "History", ability: "int" },
  { id: "investigation", name: "Investigation", ability: "int" },
  { id: "nature", name: "Nature", ability: "int" },
  { id: "religion", name: "Religion", ability: "int" },
  { id: "animalHandling", name: "Animal Handling", ability: "wis" },
  { id: "insight", name: "Insight", ability: "wis" },
  { id: "medicine", name: "Medicine", ability: "wis" },
  { id: "perception", name: "Perception", ability: "wis" },
  { id: "survival", name: "Survival", ability: "wis" },
  { id: "deception", name: "Deception", ability: "cha" },
  { id: "intimidation", name: "Intimidation", ability: "cha" },
  { id: "performance", name: "Performance", ability: "cha" },
  { id: "persuasion", name: "Persuasion", ability: "cha" },
];

export interface CharacterClass { name: string; subclass: string; level: number; hitDie: number; hitDiceUsed: number }
export interface Attack { name: string; ability: Ability; proficient: boolean; bonus: number; damage: string; damageType: string }
export type Regain = number | "all";
export interface Resource { name: string; max: number; used: number; regain: { shortRest?: Regain; longRest?: Regain } }
export interface Item { name: string; qty: number; note: string }
export type Coin = "pp" | "gp" | "ep" | "sp" | "cp";
export const COINS: Coin[] = ["pp", "gp", "ep", "sp", "cp"];
export interface HitPoints { max: number; current: number; temp: number }
export interface Picture {
  file: string;
  caption: string;
}

export interface Character {
  rules: Rules;
  name: string;
  /** The file of the main picture, which the whole campaign sees, or "". */
  portrait: string;
  pictures: Picture[];
  /** What everyone in the campaign may read about the character. */
  about: string;
  species: string;
  background: string;
  alignment: string;
  xp: number;
  classes: CharacterClass[];
  abilities: Record<Ability, number>;
  saveProficiencies: Ability[];
  skills: Record<string, Training>;
  hp: HitPoints;
  ac: number;
  speed: number;
  initiativeBonus: number;
  saveBonus: number;
  conditions: string[];
  exhaustion: number;
  inspiration: boolean;
  deathSaves: { successes: number; failures: number };
  attacks: Attack[];
  /** `shortRest` marks slots that also return on a short rest, as a Warlock's do. */
  spellcasting: { ability: Ability | null; shortRest: boolean; slots: Record<string, { max: number; used: number }> };
  resources: Resource[];
  coins: Record<Coin, number>;
  inventory: Item[];
}

/** Whole number within bounds. Blank, missing or unreadable input gives the fallback. */
export function int(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return fallback;
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

const text = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");
const isAbility = (value: unknown): value is Ability => ABILITIES.some((a) => a.id === value);
const record = (value: unknown): Record<string, any> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, any>) : {};
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

function regain(value: unknown): Resource["regain"] {
  const out: Resource["regain"] = {};
  for (const rest of ["shortRest", "longRest"] as const) {
    const v = record(value)[rest];
    if (v === "all") out[rest] = "all";
    else if (int(v, 0, 99, 0) > 0) out[rest] = int(v, 0, 99, 0);
  }
  return out;
}

/**
 * Turns whatever is in the file, which people may edit by hand, into a complete valid character.
 * Fields the app does not know are left out here, so saving must update the file's own front matter
 * rather than replace it with this result.
 */
export function normalize(input: unknown): Character {
  const c = record(input);
  const hp = record(c.hp);
  const death = record(c.deathSaves);
  const casting = record(c.spellcasting);
  const abilities = {} as Record<Ability, number>;
  for (const { id } of ABILITIES) abilities[id] = int(record(c.abilities)[id], 1, 30, 10);
  const skills: Record<string, Training> = {};
  for (const { id } of SKILLS) {
    const t = record(c.skills)[id];
    if (t === "half" || t === "proficient" || t === "expertise") skills[id] = t;
  }
  const slots: Character["spellcasting"]["slots"] = {};
  for (let l = 1; l <= 9; l++) {
    const s = record(record(casting.slots)[l]);
    const max = int(s.max, 0, 99, 0);
    if (max > 0) slots[l] = { max, used: int(s.used, 0, max, 0) };
  }
  const classes = list(c.classes).map(record).map((k) => {
    const level = int(k.level, 1, 20, 1);
    return {
      name: text(k.name),
      subclass: text(k.subclass),
      level,
      hitDie: [6, 8, 10, 12].includes(Number(k.hitDie)) ? Number(k.hitDie) : 8,
      hitDiceUsed: int(k.hitDiceUsed, 0, level, 0),
    };
  });
  const max = int(hp.max, 1, 9999, 1);
  return {
    rules: String(c.rules) === "2014" ? "2014" : "2024",
    name: text(c.name),
    portrait: isPicture(c.portrait) ? c.portrait : "",
    pictures: list(c.pictures).map(record).filter((p) => isPicture(p.file)).map((p) => ({ file: p.file, caption: text(p.caption) })),
    about: text(c.about),
    species: text(c.species),
    background: text(c.background),
    alignment: text(c.alignment),
    xp: int(c.xp, 0, 9999999, 0),
    classes: classes.length ? classes : [{ name: "", subclass: "", level: 1, hitDie: 8, hitDiceUsed: 0 }],
    abilities,
    saveProficiencies: ABILITIES.map((a) => a.id).filter((id) => list(c.saveProficiencies).includes(id)),
    skills,
    hp: { max, current: int(hp.current, 0, max, max), temp: int(hp.temp, 0, 9999, 0) },
    ac: int(c.ac, 0, 99, 10),
    speed: int(c.speed, 0, 999, 30),
    initiativeBonus: int(c.initiativeBonus, -99, 99, 0),
    saveBonus: int(c.saveBonus, -99, 99, 0),
    conditions: list(c.conditions).map(text).filter(Boolean),
    exhaustion: int(c.exhaustion, 0, 6, 0),
    inspiration: c.inspiration === true,
    deathSaves: { successes: int(death.successes, 0, 3, 0), failures: int(death.failures, 0, 3, 0) },
    attacks: list(c.attacks).map(record).map((a) => ({
      name: text(a.name),
      ability: isAbility(a.ability) ? a.ability : "str",
      proficient: a.proficient !== false,
      bonus: int(a.bonus, -99, 99, 0),
      damage: text(a.damage),
      damageType: text(a.damageType),
    })),
    spellcasting: { ability: isAbility(casting.ability) ? casting.ability : null, shortRest: casting.shortRest === true, slots },
    resources: list(c.resources).map(record).map((x) => {
      const top = int(x.max, 0, 999, 0);
      return { name: text(x.name), max: top, used: int(x.used, 0, top, 0), regain: regain(x.regain) };
    }),
    coins: Object.fromEntries(COINS.map((k) => [k, int(record(c.coins)[k], 0, 9999999, 0)])) as Record<Coin, number>,
    inventory: list(c.inventory).map(record).map((x) => ({ name: text(x.name), qty: int(x.qty, 0, 99999, 1), note: text(x.note) })),
  };
}

export const abilityModifier = (score: number): number => Math.floor((score - 10) / 2);
export const totalLevel = (classes: { level: number }[]): number =>
  Math.min(20, classes.reduce((sum, k) => sum + k.level, 0));
export const proficiencyBonus = (level: number): number => 2 + Math.floor((Math.max(1, level) - 1) / 4);
export function trainingBonus(training: Training, pb: number): number {
  return training === "expertise" ? pb * 2 : training === "proficient" ? pb : training === "half" ? Math.floor(pb / 2) : 0;
}
export const signed = (n: number): string => (n < 0 ? `\u2212${-n}` : `+${n}`);

/** 2024: a flat penalty per level. 2014: a cumulative table, where rolls get disadvantage. */
export function exhaustionEffects(rules: Rules, level: number, speed: number, maxHp: number) {
  if (rules === "2024") {
    return {
      d20Penalty: level * 2, speed: Math.max(0, speed - level * 5), maxHp, dead: level >= 6,
      checksDisadvantage: false, savesAndAttacksDisadvantage: false,
    };
  }
  return {
    d20Penalty: 0,
    speed: level >= 5 ? 0 : level >= 2 ? Math.floor(speed / 2) : speed,
    maxHp: level >= 4 ? Math.floor(maxHp / 2) : maxHp,
    dead: level >= 6,
    checksDisadvantage: level >= 1,
    savesAndAttacksDisadvantage: level >= 3,
  };
}

/** Every calculated number on the sheet. Expects a normalized character. */
export function calculate(c: Character) {
  const level = totalLevel(c.classes);
  const pb = proficiencyBonus(level);
  const ex = exhaustionEffects(c.rules, c.exhaustion, c.speed, c.hp.max);
  const modifiers = {} as Record<Ability, number>;
  const saves = {} as Record<Ability, number>;
  for (const { id } of ABILITIES) {
    modifiers[id] = abilityModifier(c.abilities[id]);
    saves[id] = modifiers[id] + (c.saveProficiencies.includes(id) ? pb : 0) + c.saveBonus - ex.d20Penalty;
  }
  const skills: Record<string, number> = {};
  for (const s of SKILLS) skills[s.id] = modifiers[s.ability] + trainingBonus(c.skills[s.id] ?? "none", pb) - ex.d20Penalty;
  // Passive scores and save DCs are not rolls, so the exhaustion penalty is left off them.
  const passivePerception = 10 + modifiers.wis + trainingBonus(c.skills.perception ?? "none", pb);
  const cast = c.spellcasting.ability;
  return {
    level, proficiencyBonus: pb, modifiers, saves, skills, passivePerception,
    initiative: modifiers.dex + c.initiativeBonus - ex.d20Penalty,
    speed: ex.speed,
    maxHp: ex.maxHp,
    exhaustion: ex,
    spellSaveDc: cast ? 8 + pb + modifiers[cast] : null,
    spellAttack: cast ? pb + modifiers[cast] - ex.d20Penalty : null,
    attacks: c.attacks.map((a) => ({
      toHit: modifiers[a.ability] + (a.proficient ? pb : 0) + a.bonus - ex.d20Penalty,
      damageBonus: modifiers[a.ability] + a.bonus,
    })),
  };
}

/** Damage takes temporary hit points first and stops at 0. */
export function takeDamage(hp: HitPoints, amount: number): HitPoints {
  const n = Math.max(0, amount);
  const soaked = Math.min(hp.temp, n);
  return { ...hp, temp: hp.temp - soaked, current: Math.max(0, hp.current - (n - soaked)) };
}

/** Healing stops at the maximum, which exhaustion can lower under the 2014 rules. */
export function heal(hp: HitPoints, amount: number, maxHp: number = hp.max): HitPoints {
  return { ...hp, current: Math.max(hp.current, Math.min(maxHp, hp.current + Math.max(0, amount))) };
}

/** What comes back of a limited use. A long rest is also good for whatever a short rest restores. */
function regained({ used, regain }: Resource, rest: "short" | "long"): number {
  const back = (value: Regain | undefined) => (value === "all" ? used : (value ?? 0));
  return Math.min(used, rest === "short" ? back(regain.shortRest) : Math.max(back(regain.shortRest), back(regain.longRest)));
}

const restoreResources = (resources: Resource[], rest: "short" | "long"): Resource[] =>
  resources.map((resource) => ({ ...resource, used: resource.used - regained(resource, rest) }));

function restoreSlots(spellcasting: Character["spellcasting"]): Character["spellcasting"] {
  const slots = Object.fromEntries(Object.entries(spellcasting.slots).map(([level, slot]) => [level, { ...slot, used: 0 }]));
  return { ...spellcasting, slots };
}

/** Both editions need a hit point to start a long rest. Only 2024 also asks it for a short one. */
export const canRest = (c: Character, rest: "short" | "long"): boolean =>
  c.exhaustion < 6 && (c.hp.current > 0 || (rest === "short" && c.rules === "2014"));

/** `dice` holds how many hit dice each class spends, and `healed` what they restored, rolled at the table. */
export function shortRest(c: Character, dice: number[], healed: number): Character {
  const { maxHp } = calculate(c);
  const hp = heal(c.hp, healed, maxHp);
  return {
    ...c,
    hp,
    deathSaves: hp.current > 0 ? { successes: 0, failures: 0 } : c.deathSaves,
    classes: c.classes.map((k, i) => ({ ...k, hitDiceUsed: Math.min(k.level, k.hitDiceUsed + (dice[i] ?? 0)) })),
    spellcasting: c.spellcasting.shortRest ? restoreSlots(c.spellcasting) : c.spellcasting,
    resources: restoreResources(c.resources, "short"),
  };
}

/**
 * 2024 returns every hit die. 2014 returns half of the total, at least one, and lowers exhaustion only
 * with food and drink (`fed`). With several classes the largest dice return first.
 */
export function longRest(c: Character, fed: boolean): Character {
  const total = c.classes.reduce((sum, k) => sum + k.level, 0);
  let back = c.rules === "2024" ? total : Math.max(1, Math.floor(total / 2));
  const classes = c.classes.map((k) => ({ ...k }));
  for (const k of [...classes].sort((a, b) => b.hitDie - a.hitDie)) {
    const restored = Math.min(back, k.hitDiceUsed);
    k.hitDiceUsed -= restored;
    back -= restored;
  }
  const exhaustion = c.rules === "2024" || fed ? Math.max(0, c.exhaustion - 1) : c.exhaustion;
  const { maxHp } = exhaustionEffects(c.rules, exhaustion, c.speed, c.hp.max);
  return {
    ...c,
    exhaustion,
    classes,
    hp: { ...c.hp, current: maxHp, temp: 0 },
    deathSaves: { successes: 0, failures: 0 },
    spellcasting: restoreSlots(c.spellcasting),
    resources: restoreResources(c.resources, "long"),
  };
}
