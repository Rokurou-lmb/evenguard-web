import { useState } from "react";
import { canRest, type Character, longRest, shortRest, signed } from "../../shared/rules.js";
import type { Numbers, SetField } from "./CharacterSheet.js";
import { NumberInput } from "./inputs.js";

interface RestsProps {
  c: Character;
  n: Numbers;
  set: SetField;
}

/** Writes only what the rest changed, so the rest of the file stays as it is. */
function apply(before: Character, after: Character, set: SetField) {
  if (after.hp.current !== before.hp.current) set(["hp", "current"], after.hp.current);
  if (after.hp.temp !== before.hp.temp) set(["hp", "temp"], after.hp.temp);
  if (after.exhaustion !== before.exhaustion) set(["exhaustion"], after.exhaustion);
  for (const kind of ["successes", "failures"] as const) {
    if (after.deathSaves[kind] !== before.deathSaves[kind]) set(["deathSaves", kind], after.deathSaves[kind]);
  }
  after.classes.forEach(({ hitDiceUsed }, i) => {
    if (hitDiceUsed !== before.classes[i]?.hitDiceUsed) set(["classes", i, "hitDiceUsed"], hitDiceUsed);
  });
  for (const [level, { used }] of Object.entries(after.spellcasting.slots)) {
    if (used !== before.spellcasting.slots[level]?.used) set(["spellcasting", "slots", level, "used"], used);
  }
  after.resources.forEach(({ used }, i) => {
    if (used !== before.resources[i]?.used) set(["resources", i, "used"], used);
  });
}

const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** What a rest gives back besides the hit points of a short one, in words. */
function changes(before: Character, after: Character): string[] {
  const lines: string[] = [];
  const sum = (c: Character) => c.classes.reduce((total, k) => total + k.hitDiceUsed, 0);
  const slots = (c: Character) => Object.values(c.spellcasting.slots).reduce((total, slot) => total + slot.used, 0);
  if (after.hp.current > before.hp.current) lines.push(`Hit points go from ${before.hp.current} to ${after.hp.current}`);
  if (after.hp.temp < before.hp.temp) lines.push("Temporary hit points end");
  if (sum(after) < sum(before)) lines.push(`${count(sum(before) - sum(after), "hit die returns", "hit dice return")}`);
  if (slots(after) < slots(before)) lines.push(`${count(slots(before) - slots(after), "spell slot returns", "spell slots return")}`);
  after.resources.forEach(({ name, used }, i) => {
    const back = (before.resources[i]?.used ?? 0) - used;
    if (back > 0) lines.push(`${name || "Limited use"}: ${count(back, "use returns", "uses return")}`);
  });
  if (after.exhaustion < before.exhaustion) lines.push(`Exhaustion goes from ${before.exhaustion} to ${after.exhaustion}`);
  return lines;
}

export function Rests({ c, n, set }: RestsProps) {
  const [open, setOpen] = useState<"short" | "long" | null>(null);
  const toggle = (rest: "short" | "long") => setOpen(open === rest ? null : rest);
  const finish = (after: Character) => {
    apply(c, after, set);
    setOpen(null);
  };
  return (
    <>
      <div className="figure">
        Rest
        <div className="row">
          <button type="button" aria-expanded={open === "short"} onClick={() => toggle("short")}>Short</button>
          <button type="button" aria-expanded={open === "long"} onClick={() => toggle("long")}>Long</button>
        </div>
      </div>
      {open !== null && (
        <section className="full rest" aria-label={`${open === "short" ? "Short" : "Long"} rest`}>
          {!canRest(c, open) ? (
            <p>{c.exhaustion >= 6 ? "At exhaustion 6 the character is dead." : "The character needs at least 1 hit point to start this rest."}</p>
          ) : open === "short" ? (
            <ShortRest c={c} n={n} onFinish={finish} />
          ) : (
            <LongRest c={c} onFinish={finish} />
          )}
        </section>
      )}
    </>
  );
}

function Changes({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null;
  return <ul>{lines.map((line, i) => <li key={i}>{line}</li>)}</ul>;
}

function ShortRest({ c, n, onFinish }: { c: Character; n: Numbers; onFinish: (after: Character) => void }) {
  const [dice, setDice] = useState<number[]>([]);
  const [healed, setHealed] = useState(0);
  const left = c.classes.map((k) => k.level - k.hitDiceUsed);
  const spent = left.map((max, i) => Math.min(max, dice[i] ?? 0));
  const total = spent.reduce((sum, amount) => sum + amount, 0);
  const extra = total * n.modifiers.con;
  const roll = c.classes.flatMap((k, i) => (spent[i] ? [`${spent[i]}d${k.hitDie}`] : [])).join(" + ");

  return (
    <>
      <div className="row">
        {c.classes.map((k, i) => (
          <NumberInput
            key={i}
            label={`d${k.hitDie} to spend, ${left[i]} left`}
            value={spent[i] ?? 0}
            min={0}
            max={left[i] ?? 0}
            onChange={(amount) => setDice(c.classes.map((_, other) => (other === i ? amount : (spent[other] ?? 0))))}
          />
        ))}
        {total > 0 && <NumberInput label="Hit points restored" value={healed} min={0} max={9999} onChange={setHealed} />}
      </div>
      {total > 0 && (
        <p>
          Roll {roll}{extra !== 0 && ` ${signed(extra).replace(/^(.)/, "$1 ")}`} and enter the total.
          {n.modifiers.con < 0 && ` Each die restores at least ${c.rules === "2024" ? 1 : 0}.`}
        </p>
      )}
      <Changes lines={changes(c, shortRest(c, [], 0))} />
      <button type="button" className="strong" onClick={() => onFinish(shortRest(c, spent, total > 0 ? healed : 0))}>Finish short rest</button>
    </>
  );
}

function LongRest({ c, onFinish }: { c: Character; onFinish: (after: Character) => void }) {
  const [fed, setFed] = useState(true);
  const after = longRest(c, fed);
  const lines = changes(c, after);
  return (
    <>
      {c.rules === "2014" && c.exhaustion > 0 && (
        <label className="check">
          <input type="checkbox" checked={fed} onChange={(event) => setFed(event.target.checked)} />
          Had food and drink, which lowers exhaustion
        </label>
      )}
      {lines.length > 0 ? <Changes lines={lines} /> : <p>There is nothing to restore.</p>}
      <button type="button" className="strong" onClick={() => onFinish(after)}>Finish long rest</button>
    </>
  );
}
