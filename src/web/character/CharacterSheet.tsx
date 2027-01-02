import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/700.css";
import "@fontsource/grenze/600.css";
import "./sheet.css";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ABILITIES,
  type Ability,
  calculate,
  type Character,
  COINS,
  heal,
  type HitPoints,
  normalize,
  type Regain,
  type Rules,
  signed,
  SKILLS,
  takeDamage,
  type Training,
} from "../../shared/rules.js";
import { api, ApiError } from "../api.js";
import { Autosave } from "../autosave.js";
import { type Path, setIn } from "./edit.js";
import { ListInput, NumberInput, Pips, TextInput } from "./inputs.js";
import { Rests } from "./Rests.js";
import { Gallery, Portrait } from "./Portrait.js";
import { joinSections, splitSections } from "./sections.js";

export type Numbers = ReturnType<typeof calculate>;
export type SetField = (path: Path, value: unknown) => void;
interface PartProps {
  c: Character;
  n: Numbers;
  set: SetField;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
interface SheetProps {
  campaign: string;
  id: string;
  isDm: boolean;
  /** Gets what keeps the sheet saved, or null when the sheet closes. */
  onReady: (autosave: Autosave | null) => void;
  /** Opens the notes next to the sheet. Left out when they are already there. */
  onShowNotes?: () => void;
  /** True for a character that belongs to no campaign. */
  alone?: boolean;
  /** What the button that closes the sheet says. */
  closeLabel?: string;
  onClose: () => void;
}

/** Loads a character and keeps it saved while it is open. */
export function CharacterSheet({ campaign, id, isDm, onReady, onShowNotes, alone, closeLabel, onClose }: SheetProps) {
  const [autosave, setAutosave] = useState<Autosave | null>(null);
  const [error, setError] = useState("");
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    let active = true;
    let stop = () => {};
    api.readFile(campaign, "characters", id).then(
      (file) => {
        if (!active) return;
        const created = new Autosave(file, {
          save: (request) => api.saveFile(campaign, "characters", id, request),
          read: () =>
            api.readFile(campaign, "characters", id).catch((problem) => {
              if (problem instanceof ApiError && problem.status === 404) return null;
              throw problem;
            }),
          isConflict: (problem) => problem instanceof ApiError && problem.status === 409,
        });
        const warn = (event: BeforeUnloadEvent) => {
          if (created.getState().status !== "saved") event.preventDefault();
        };
        const hide = () => {
          if (document.visibilityState === "hidden") void created.flush();
        };
        window.addEventListener("beforeunload", warn);
        document.addEventListener("visibilitychange", hide);
        stop = () => {
          window.removeEventListener("beforeunload", warn);
          document.removeEventListener("visibilitychange", hide);
          ready.current(null);
        };
        setAutosave(created);
        ready.current(created);
      },
      (problem) => active && setError(messageOf(problem)),
    );
    return () => {
      active = false;
      stop();
    };
  }, [campaign, id]);

  if (autosave) return <LoadedSheet campaign={campaign} id={id} isDm={isDm} autosave={autosave} onShowNotes={onShowNotes} alone={alone} closeLabel={closeLabel} onClose={onClose} />;
  return (
    <main>
      <button onClick={onClose}>{closeLabel ?? "Back"}</button>
      {error ? <p role="alert" className="error">{error}</p> : <p role="status">Loading…</p>}
    </main>
  );
}

function LoadedSheet({ campaign, id, isDm, autosave, onShowNotes, alone, closeLabel, onClose }: Omit<SheetProps, "onReady"> & { autosave: Autosave }) {
  const state = useSyncExternalStore(autosave.subscribe, autosave.getState);
  const set: SetField = (path, value) => autosave.edit({ fields: setIn(autosave.getState().draft.fields, path, value) });

  async function close() {
    if (await autosave.flush()) onClose();
  }

  const c = normalize(state.draft.fields);
  const n = calculate(c);
  const part = { c, n, set };
  const pictures = { campaign, id, c, autosave };
  const who = [`Level ${n.level}`, c.species, c.classes.map((k) => k.name).filter(Boolean).join(" / ")];

  return (
    <div className="sheet">
      <header className="banner">
        <div className="wide">
          <div className="topline">
            <button type="button" onClick={close}>{closeLabel ?? (onShowNotes ? "Back" : "Close sheet")}</button>
            {onShowNotes && <button type="button" onClick={onShowNotes}>Show notes</button>}
            <span role="status">{STATUS[state.status]}</span>
          </div>
          <div className="title">
            <Portrait {...pictures} />
            <div className="who">
              <h1>{c.name || "Unnamed character"}</h1>
              <p>{who.filter(Boolean).join(" ")}</p>
            </div>
            <div className="figure">
              Proficiency bonus<strong>{signed(n.proficiencyBonus)}</strong>
            </div>
            <button type="button" aria-pressed={c.inspiration} onClick={() => set(["inspiration"], !c.inspiration)}>
              {c.inspiration ? "Inspired" : "No inspiration"}
            </button>
            <div>
              Rules
              <div className="switch">
                {(["2014", "2024"] as Rules[]).map((rules) => (
                  <button key={rules} type="button" aria-pressed={c.rules === rules} onClick={() => set(["rules"], rules)}>
                    {rules}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </header>

      {state.status === "failed" && (
        <div role="alert" className="notice">
          <div className="wide">
            <p>Your latest changes are not saved. Trying again every few seconds. {state.problem}</p>
            <button type="button" onClick={() => void autosave.flush()}>Try now</button>
          </div>
        </div>
      )}
      {state.status === "conflict" && (
        <div role="alert" className="notice">
          <div className="wide">
            <p>
              {state.theirs
                ? "Someone else saved this character while you were editing it, so your latest changes are not saved."
                : "This character's file was deleted while you were editing it."}
            </p>
            <button type="button" onClick={() => autosave.resolve("mine")}>
              {state.theirs ? "Keep mine and replace theirs" : "Save mine again"}
            </button>
            {state.theirs ? (
              <button type="button" onClick={() => autosave.resolve("theirs")}>Use theirs</button>
            ) : (
              <button type="button" onClick={onClose}>Discard mine</button>
            )}
          </div>
        </div>
      )}

      <div>
        <Vitals {...part} />
        <div className="wide columns">
          <div className="main">
            <Abilities {...part} />
            <Details {...part} />
            {!alone && <Panel title="Character register">
              <label className="field">
                What everyone in the campaign can read
                <textarea rows={3} value={c.about} onChange={(event) => set(["about"], event.target.value || undefined)} />
              </label>
              {isDm && <p className="quiet">Players see this text for an NPC only after you reveal it on the campaign page.</p>}
            </Panel>}
            <Panel title="Pictures">
              <Gallery {...pictures} alone={alone} />
            </Panel>
            <Texts key={state.revision} body={state.draft.body} onChange={(body) => autosave.edit({ body })} />
          </div>
          <div className="side">
            <Attacks {...part} />
            <Spellcasting {...part} />
            <Resources {...part} />
            <Inventory {...part} />
          </div>
        </div>
      </div>
    </div>
  );
}

const STATUS = { saved: "Saved", waiting: "Saving soon…", saving: "Saving…", failed: "Not saved", conflict: "Not saved" };

/** Splits the text once, so a heading typed into one box does not move text to another while writing. */
function Texts({ body, onChange }: { body: string; onChange: (body: string) => void }) {
  const [sections, setSections] = useState(() => splitSections(body));
  function write(index: number, text: string) {
    const next = sections.map((section, i) => (i === index ? { ...section, text } : section));
    setSections(next);
    onChange(joinSections(next));
  }
  return (
    <Panel title="Notes and features">
      <div className="texts">
        {sections.map(({ title, text }, index) => (
          <label key={index} className="field">
            {title || "Introduction"}
            <textarea rows={7} value={text} onChange={(event) => write(index, event.target.value)} />
          </label>
        ))}
      </div>
    </Panel>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Vitals({ c, n, set }: PartProps) {
  const [amount, setAmount] = useState(1);
  const hp: HitPoints = { ...c.hp, current: Math.min(c.hp.current, n.maxHp) };
  const { exhaustion: ex } = n;

  function setHitPoints(next: HitPoints) {
    if (next.current !== c.hp.current) set(["hp", "current"], next.current);
    if (next.temp !== c.hp.temp) set(["hp", "temp"], next.temp);
    if (hp.current === 0 && next.current > 0) set(["deathSaves"], { successes: 0, failures: 0 });
  }

  let effect = "";
  if (ex.dead) effect = "the character dies.";
  else if (c.rules === "2024") effect = `${signed(-ex.d20Penalty)} to d20 rolls and ${signed(-5 * c.exhaustion)} ft speed, already applied.`;
  else {
    effect = `disadvantage on ability checks${ex.savesAndAttacksDisadvantage ? ", saves and attacks" : ""}.`;
    if (c.exhaustion >= 2) effect += ` Speed${c.exhaustion >= 4 ? " and maximum hit points are" : " is"} already lowered.`;
  }

  return (
    <div className="vitals">
      <div className="wide">
        <div className="figure">
          Hit points
          <div className="row">
            <strong>{hp.current} / {n.maxHp}</strong>
            <NumberInput label="Amount" value={amount} min={0} max={9999} onChange={setAmount} />
            <button type="button" className="strong" onClick={() => setHitPoints(takeDamage(hp, amount))}>Damage</button>
            <button type="button" onClick={() => setHitPoints(heal(hp, amount, n.maxHp))}>Heal</button>
          </div>
        </div>
        <NumberInput label="Temporary" value={c.hp.temp} min={0} max={9999} onChange={(v) => set(["hp", "temp"], v)} />
        <NumberInput label="Armour class" value={c.ac} min={0} max={99} onChange={(v) => set(["ac"], v)} />
        <div className="figure">Initiative<strong>{signed(n.initiative)}</strong></div>
        <div className="figure">Speed<strong>{n.speed} ft</strong></div>
        <div className="figure">Passive Perception<strong>{n.passivePerception}</strong></div>
        <div className="figure">
          Exhaustion
          <div className="row">
            <button type="button" aria-label="Less exhaustion" disabled={c.exhaustion === 0} onClick={() => set(["exhaustion"], c.exhaustion - 1)}>−</button>
            <b>{c.exhaustion}</b>
            <button type="button" aria-label="More exhaustion" disabled={c.exhaustion === 6} onClick={() => set(["exhaustion"], c.exhaustion + 1)}>+</button>
          </div>
        </div>
        <Rests c={c} n={n} set={set} />
        {c.exhaustion > 0 && <p className="full"><b>Exhaustion {c.exhaustion}:</b> {effect}</p>}
        {hp.current === 0 && (
          <div className="full row">
            {(["successes", "failures"] as const).map((kind) => (
              <div key={kind} className="row">
                <b>Death save {kind}</b>
                <Pips label={`Death save ${kind}`} count={3} filled={c.deathSaves[kind]} onChange={(v) => set(["deathSaves", kind], v)} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const TRAININGS: Training[] = ["none", "proficient", "expertise", "half"];
const TRAINING_NAMES: Record<Training, string> = {
  none: "not proficient",
  half: "half proficiency",
  proficient: "proficient",
  expertise: "expertise",
};

function Abilities({ c, n, set }: PartProps) {
  function toggleSave(id: Ability) {
    const has = c.saveProficiencies.includes(id);
    set(["saveProficiencies"], has ? c.saveProficiencies.filter((other) => other !== id) : [...c.saveProficiencies, id]);
  }
  return (
    <>
      <div className="abilities">
        {ABILITIES.map(({ id, name }) => (
          <section key={id} className="ability">
            <div className="score">
              <h2>{name}<strong>{signed(n.modifiers[id])}</strong></h2>
              <NumberInput label="Score" value={c.abilities[id]} min={1} max={30} onChange={(v) => set(["abilities", id], v)} />
            </div>
            <Trained
              name="Saving throw"
              training={c.saveProficiencies.includes(id) ? "proficient" : "none"}
              bonus={n.saves[id]}
              onClick={() => toggleSave(id)}
            />
            {SKILLS.filter((skill) => skill.ability === id).map((skill) => {
              const training = c.skills[skill.id] ?? "none";
              const next = TRAININGS[(TRAININGS.indexOf(training) + 1) % TRAININGS.length];
              return (
                <Trained
                  key={skill.id}
                  name={skill.name}
                  training={training}
                  bonus={n.skills[skill.id] ?? 0}
                  onClick={() => set(["skills", skill.id], next === "none" ? undefined : next)}
                />
              );
            })}
          </section>
        ))}
      </div>
      <p className="quiet">
        Click a save or skill to change its training. A filled circle is proficient, 2 is expertise and ½ is half proficiency.
      </p>
    </>
  );
}

function Trained({ name, training, bonus, onClick }: { name: string; training: Training; bonus: number; onClick: () => void }) {
  return (
    <button type="button" className={`trained ${training}`} aria-label={`${name} ${signed(bonus)}, ${TRAINING_NAMES[training]}`} onClick={onClick}>
      <i aria-hidden="true">{training === "expertise" ? "2" : training === "half" ? "½" : ""}</i>
      <span>{name}</span>
      <span>{signed(bonus)}</span>
    </button>
  );
}

function Details({ c, set }: PartProps) {
  return (
    <Panel title="Character details">
      <div className="grid">
        <TextInput label="Name" value={c.name} onChange={(v) => set(["name"], v)} />
        <TextInput label={c.rules === "2014" ? "Race" : "Species"} value={c.species} onChange={(v) => set(["species"], v)} />
        <TextInput label="Background" value={c.background} onChange={(v) => set(["background"], v)} />
        <TextInput label="Alignment" value={c.alignment} onChange={(v) => set(["alignment"], v)} />
        <NumberInput label="XP" value={c.xp} min={0} max={9999999} onChange={(v) => set(["xp"], v)} />
        <NumberInput label="Maximum hit points" value={c.hp.max} min={1} max={9999} onChange={(v) => set(["hp", "max"], v)} />
        <NumberInput label="Base speed (ft)" value={c.speed} min={0} max={999} onChange={(v) => set(["speed"], v)} />
        <NumberInput label="Initiative bonus" value={c.initiativeBonus} min={-99} max={99} onChange={(v) => set(["initiativeBonus"], v)} />
        <NumberInput label="Bonus to all saves" value={c.saveBonus} min={-99} max={99} onChange={(v) => set(["saveBonus"], v)} />
        <ListInput label="Conditions, with commas" value={c.conditions} onChange={(v) => set(["conditions"], v)} />
      </div>
      {c.classes.map((k, i) => (
        <div key={i} className="line">
          <TextInput label="Class" value={k.name} onChange={(v) => set(["classes", i, "name"], v)} />
          <TextInput label="Subclass" value={k.subclass} onChange={(v) => set(["classes", i, "subclass"], v)} />
          <NumberInput label="Level" value={k.level} min={1} max={20} onChange={(v) => set(["classes", i, "level"], v)} />
          <label className="field number">
            Hit die
            <select value={k.hitDie} onChange={(event) => set(["classes", i, "hitDie"], Number(event.target.value))}>
              {[6, 8, 10, 12].map((die) => <option key={die} value={die}>d{die}</option>)}
            </select>
          </label>
          <NumberInput label="Dice used" value={k.hitDiceUsed} min={0} max={k.level} onChange={(v) => set(["classes", i, "hitDiceUsed"], v)} />
          {c.classes.length > 1 && <Remove what={k.name || "class"} onClick={() => set(["classes", i], undefined)} />}
        </div>
      ))}
      <button type="button" onClick={() => set(["classes", c.classes.length], { name: "", subclass: "", level: 1, hitDie: 8, hitDiceUsed: 0 })}>
        Add class
      </button>
    </Panel>
  );
}

function Remove({ what, onClick }: { what: string; onClick: () => void }) {
  return <button type="button" className="remove" aria-label={`Remove ${what}`} title="Remove" onClick={onClick}>×</button>;
}

function AbilitySelect({ label, value, none, onChange }: { label: string; value: Ability | null; none?: boolean; onChange: (value: Ability | null) => void }) {
  return (
    <label className="field number">
      {label}
      <select value={value ?? ""} onChange={(event) => onChange((event.target.value || null) as Ability | null)}>
        {none && <option value="">None</option>}
        {ABILITIES.map(({ id }) => <option key={id} value={id}>{id.toUpperCase()}</option>)}
      </select>
    </label>
  );
}

function Attacks({ c, n, set }: PartProps) {
  return (
    <Panel title="Attacks">
      {c.attacks.map((attack, i) => {
        const { toHit, damageBonus } = n.attacks[i]!;
        const extra = damageBonus === 0 ? "" : ` ${damageBonus < 0 ? "−" : "+"} ${Math.abs(damageBonus)}`;
        return (
          <div key={i} className="attack">
            <p><b>{signed(toHit)}</b> to hit, <b>{attack.damage || "0"}{extra}</b> {attack.damageType || "damage"}</p>
            <div className="line">
              <TextInput label="Name" value={attack.name} onChange={(v) => set(["attacks", i, "name"], v)} />
              <AbilitySelect label="Ability" value={attack.ability} onChange={(v) => set(["attacks", i, "ability"], v)} />
              <NumberInput label="Bonus" value={attack.bonus} min={-99} max={99} onChange={(v) => set(["attacks", i, "bonus"], v)} />
            </div>
            <div className="line">
              <TextInput label="Damage dice" value={attack.damage} onChange={(v) => set(["attacks", i, "damage"], v)} />
              <TextInput label="Damage type" value={attack.damageType} onChange={(v) => set(["attacks", i, "damageType"], v)} />
              <Remove what={attack.name || "attack"} onClick={() => set(["attacks", i], undefined)} />
            </div>
            <label className="check">
              <input type="checkbox" checked={attack.proficient} onChange={(event) => set(["attacks", i, "proficient"], event.target.checked)} />
              Proficient
            </label>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => set(["attacks", c.attacks.length], { name: "", ability: "str", proficient: true, bonus: 0, damage: "1d6", damageType: "" })}
      >
        Add attack
      </button>
    </Panel>
  );
}

function Spellcasting({ c, n, set }: PartProps) {
  const { ability, slots } = c.spellcasting;
  return (
    <Panel title="Spellcasting">
      <div className="row">
        <AbilitySelect label="Ability" value={ability} none onChange={(v) => set(["spellcasting", "ability"], v)} />
        {n.spellSaveDc !== null && <div className="figure">Save DC<strong>{n.spellSaveDc}</strong></div>}
        {n.spellAttack !== null && <div className="figure">Spell attack<strong>{signed(n.spellAttack)}</strong></div>}
      </div>
      {Object.entries(slots).map(([level, { max, used }]) => (
        <div key={level} className="uses">
          <span>Level {level} slots, {max - used} left</span>
          <Pips label={`Level ${level} slot`} count={max} filled={max - used} onChange={(left) => set(["spellcasting", "slots", level, "used"], max - left)} />
        </div>
      ))}
      {Object.keys(slots).length > 0 && (
        <label className="check">
          <input
            type="checkbox"
            checked={c.spellcasting.shortRest}
            onChange={(event) => set(["spellcasting", "shortRest"], event.target.checked || undefined)}
          />
          Slots return on a short rest, as for Warlocks
        </label>
      )}
      <details>
        <summary>Set the number of slots</summary>
        <div className="grid small">
          {Array.from({ length: 9 }, (_, i) => String(i + 1)).map((level) => (
            <NumberInput
              key={level}
              label={`Level ${level}`}
              value={slots[level]?.max ?? 0}
              min={0}
              max={20}
              onChange={(max) =>
                set(["spellcasting", "slots", level], max === 0 ? undefined : { max, used: Math.min(max, slots[level]?.used ?? 0) })
              }
            />
          ))}
        </div>
      </details>
    </Panel>
  );
}

function Resources({ c, set }: PartProps) {
  return (
    <Panel title="Limited uses">
      {c.resources.map(({ name, max, used, regain }, i) => (
        <div key={i} className="attack">
          <div className="line">
            <TextInput label="Name" value={name} onChange={(v) => set(["resources", i, "name"], v)} />
            <NumberInput label="Uses" value={max} min={0} max={999} onChange={(v) => set(["resources", i, "max"], v)} />
            <Remove what={name || "limited use"} onClick={() => set(["resources", i], undefined)} />
          </div>
          <div className="uses">
            <span>{max - used} left</span>
            {max <= 10 ? (
              <Pips label={`${name || "Limited"} use`} count={max} filled={max - used} onChange={(left) => set(["resources", i, "used"], max - left)} />
            ) : (
              <NumberInput label="Used" value={used} min={0} max={max} onChange={(v) => set(["resources", i, "used"], v)} />
            )}
          </div>
          <div className="line">
            <RegainSelect label="Short rest returns" value={regain.shortRest} onChange={(v) => set(["resources", i, "regain", "shortRest"], v)} />
            <RegainSelect label="Long rest returns" value={regain.longRest} onChange={(v) => set(["resources", i, "regain", "longRest"], v)} />
          </div>
        </div>
      ))}
      <button type="button" onClick={() => set(["resources", c.resources.length], { name: "", max: 1, used: 0, regain: { longRest: "all" } })}>Add limited use</button>
    </Panel>
  );
}

function RegainSelect({ label, value, onChange }: { label: string; value: Regain | undefined; onChange: (value: Regain | undefined) => void }) {
  // A number typed into the file by hand stays available.
  const counts = [1, 2, 3, ...(typeof value === "number" && value > 3 ? [value] : [])];
  return (
    <label className="field">
      {label}
      <select
        value={value ?? ""}
        onChange={({ target }) => onChange(target.value === "" ? undefined : target.value === "all" ? "all" : Number(target.value))}
      >
        <option value="">None</option>
        {counts.map((count) => <option key={count} value={count}>{count}</option>)}
        <option value="all">All</option>
      </select>
    </label>
  );
}

function Inventory({ c, set }: PartProps) {
  return (
    <Panel title="Inventory">
      <div className="coins">
        {COINS.map((coin) => (
          <NumberInput key={coin} label={coin.toUpperCase()} value={c.coins[coin]} min={0} max={9999999} onChange={(v) => set(["coins", coin], v)} />
        ))}
      </div>
      {c.inventory.map((item, i) => (
        <div key={i} className="item">
          <TextInput label="Item" hideLabel value={item.name} onChange={(v) => set(["inventory", i, "name"], v)} />
          <NumberInput label="Quantity" hideLabel value={item.qty} min={0} max={99999} onChange={(v) => set(["inventory", i, "qty"], v)} />
          <Remove what={item.name || "item"} onClick={() => set(["inventory", i], undefined)} />
          <TextInput label="Note" hideLabel value={item.note} onChange={(v) => set(["inventory", i, "note"], v || undefined)} />
        </div>
      ))}
      <button type="button" onClick={() => set(["inventory", c.inventory.length], { name: "", qty: 1 })}>Add item</button>
    </Panel>
  );
}
