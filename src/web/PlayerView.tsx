import { useEffect, useRef, useState } from "react";
import type { Campaign, RegisterEntry } from "../shared/types.js";
import { api, createCharacter, messageOf } from "./api.js";
import type { Autosave } from "./autosave.js";
import { CharacterSheet } from "./character/CharacterSheet.js";
import { Parts, useParts } from "./Parts.js";
import { AddForm, Register } from "./Register.js";
import { SessionNotes } from "./SessionNotes.js";

const ORDER = ["character", "party", "notes"] as const;

const keyOf = (campaign: string) => `character:${campaign}`;

function lastCharacter(campaign: string): string | null {
  try {
    return localStorage.getItem(keyOf(campaign));
  } catch {
    return null;
  }
}

/** Everything a player needs in a campaign. */
export function PlayerView({ campaign, onClose }: { campaign: Campaign; onClose: () => void }) {
  const parts = useParts(ORDER);
  const [character, setCharacter] = useState<string | null>(null);
  const [own, setOwn] = useState<RegisterEntry[] | null>(null);
  const [error, setError] = useState("");
  const sheet = useRef<Autosave | null>(null);
  const notes = useRef<Autosave | null>(null);

  async function refreshOwn(): Promise<RegisterEntry[]> {
    try {
      const found = (await api.listRegister(campaign.id)).filter(({ canOpen }) => canOpen);
      setOwn(found);
      setError("");
      return found;
    } catch (problem) {
      setError(messageOf(problem));
      return [];
    }
  }

  useEffect(() => {
    void refreshOwn().then((found) => {
      const last = lastCharacter(campaign.id);
      const first = found.length === 1 ? found[0] : found.find(({ id }) => id === last);
      if (first) setCharacter((open) => open ?? first.id);
    });
  }, [campaign.id]);

  async function openCharacter(id: string) {
    parts.show("character");
    // The sheet that is open now stays when its changes cannot be saved. It says so itself.
    if (id !== character && sheet.current && !(await sheet.current.flush())) return;
    setCharacter(id);
    try {
      localStorage.setItem(keyOf(campaign.id), id);
    } catch {
      // Then the list of characters opens the next time.
    }
  }

  async function leave() {
    if (sheet.current && !(await sheet.current.flush())) return parts.choose("character");
    if (notes.current && !(await notes.current.flush())) return parts.choose("notes");
    onClose();
  }

  const top = (
    <>
      <button type="button" onClick={leave}>All campaigns and settings</button>
      <h1>{campaign.name}</h1>
    </>
  );

  return (
    <Parts
      parts={parts}
      content={{
        character: character === null ? (
          <main>
            {top}
            <h2>My characters</h2>
            {own?.length === 0 && <p className="quiet">You have no character here yet. Give your first one a name.</p>}
            <ul>
              {own?.map(({ id, name }) => (
                <li key={id}><button type="button" onClick={() => openCharacter(id)}>{name}</button></li>
              ))}
            </ul>
            {own && (
              <AddForm
                label="New character"
                create={async (id, name) => {
                  await createCharacter(campaign.id, id, name);
                  await openCharacter(id);
                }}
                onAdded={refreshOwn}
              />
            )}
            {error && <p role="alert" className="error">{error}</p>}
          </main>
        ) : (
          <CharacterSheet
            key={character}
            campaign={campaign.id}
            id={character}
            isDm={false}
            onReady={(autosave) => (sheet.current = autosave)}
            onShowNotes={parts.beside ? undefined : () => parts.showBeside("notes")}
            closeLabel="My characters"
            onClose={() => {
              setCharacter(null);
              void refreshOwn();
            }}
          />
        ),
        party: (
          <main>
            {top}
            {/* Reads the list again on every visit, because the DM reveals NPCs while people play. */}
            <Register campaign={campaign.id} isDm={false} usernames={[]} visit={parts.tab === "party" ? 1 : 0} onOpen={openCharacter} />
          </main>
        ),
        notes: (
          <main>
            <SessionNotes
              kind="sessions"
              campaign={campaign}
              openNewest
              shownCharacter={character}
              onReady={(autosave) => (notes.current = autosave)}
              onOpenCharacter={(id) => {
                parts.showBeside("character");
                void openCharacter(id);
              }}
            />
          </main>
        ),
      }}
    />
  );
}
