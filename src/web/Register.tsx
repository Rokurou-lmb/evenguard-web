import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { RegisterEntry } from "../shared/types.js";
import { api, changeCharacter, createCharacter, messageOf, toId } from "./api.js";
import { Owner } from "./Members.js";
import { matching } from "./mentions.js";
import { Picture } from "./Pictures.js";

interface Props {
  campaign: string;
  isDm: boolean;
  usernames: string[];
  /** Reads the list again whenever this changes. */
  visit?: number;
  onOpen: (id: string) => void;
}

/** From this many characters on, the register has a search field. */
const MANY = 8;

/** Everyone in the campaign: the party, and the NPCs that the person looking may know about. */
export function Register({ campaign, isDm, usernames, visit, onOpen }: Props) {
  const [entries, setEntries] = useState<RegisterEntry[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  const refresh = () =>
    api.listRegister(campaign).then(
      (found) => {
        setEntries(found);
        setError("");
      },
      (problem) => setError(messageOf(problem)),
    );
  useEffect(() => void refresh(), [campaign, visit]);


  async function reveal({ id }: RegisterEntry, revealed: boolean) {
    try {
      await changeCharacter(campaign, id, ({ revealed: _, ...rest }) => (revealed ? { ...rest, revealed } : rest));
      await refresh();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  const shown = matching(entries ?? [], search);
  const listOf = (npc: boolean, none: string) => {
    const found = shown.filter((entry) => entry.npc === npc);
    if (entries && found.length === 0) return <p className="quiet">{search ? "Nobody matches that search." : none}</p>;
    return (
      <ul className="register">
        {found.map((entry) => (
          <li key={entry.id}>
            <Description campaign={campaign} entry={entry}>
              {entry.canOpen ? <button onClick={() => onOpen(entry.id)}>{entry.name}</button> : <strong>{entry.name}</strong>}
            </Description>
            {isDm && (
              <div className="controls">
                {npc && !entry.error && (
                  <span>
                    {entry.visible ? "Players see this NPC" : "Hidden from players"}{" "}
                    <button aria-label={`${entry.visible ? "Hide" : "Reveal"} ${entry.name}`} onClick={() => reveal(entry, !entry.visible)}>
                      {entry.visible ? "Hide" : "Reveal"}
                    </button>
                  </span>
                )}
                <Owner campaign={campaign} character={entry} usernames={usernames} onChange={refresh} />
              </div>
            )}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <section>
      <h3>Character register</h3>
      {(entries?.length ?? 0) >= MANY && (
        <input type="search" aria-label="Search characters" placeholder="Search characters" value={search} onChange={(event) => setSearch(event.target.value)} />
      )}
      <h4>The party</h4>
      {listOf(false, "Nobody here yet.")}
      <h4>NPCs</h4>
      {listOf(true, isDm ? "No NPCs yet." : "You don't know any NPCs yet.")}
      {isDm && (
        <>
          <AddForm label="New NPC" create={(id, name) => createCharacter(campaign, id, name)} onAdded={refresh} />
          <p className="quiet">Players don't see an NPC until you reveal it, and never its sheet. To make a character for a player, add it here and choose who plays it.</p>
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}

function Description({ campaign, entry: { id, name, portrait, about, error }, children }: { campaign: string; entry: RegisterEntry; children: ReactNode }) {
  return (
    <div className="description">
      {portrait && <Picture campaign={campaign} kind="characters" id={id} file={portrait} alt={name} />}
      <div>
        {children}
        {about && <p>{about}</p>}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}

/** What the register says about a character whose sheet the reader may not open. */
export function RegisterCard({ campaign, entry, onClose }: { campaign: string; entry: RegisterEntry; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  // The page holds it, because the tag that opens it can be in a paragraph.
  return createPortal(
    <dialog ref={dialog} className="register-card" aria-label={entry.name} onClose={(event) => event.target === dialog.current && onClose()}>
      <Description campaign={campaign} entry={entry}>
        <h2>{entry.name}</h2>
        {!entry.about && <p className="quiet">There is no description yet.</p>}
      </Description>
      <button type="button" onClick={() => dialog.current?.close()}>Close</button>
    </dialog>,
    document.body,
  );
}

interface AddProps {
  label: string;
  create: (id: string, name: string) => Promise<unknown>;
  onAdded: () => Promise<unknown>;
  /** Allows names that make no file name, such as one in another script. */
  anyName?: boolean;
}

/** Creates something from a name. Its file name comes from the same name. */
export function AddForm({ label, create, onAdded, anyName }: AddProps) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const id = toId(name);
    if (anyName ? !name.trim() : !id) return setError(anyName ? "Enter a name first." : "Use at least one letter from a to z or a number in the name.");
    try {
      await create(id, name.trim());
      setName("");
      setError("");
      await onAdded();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  return (
    <>
      <form onSubmit={submit}>
        <input aria-label={label} placeholder={label} value={name} onChange={(event) => setName(event.target.value)} />
        <button>Add</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
    </>
  );
}
