import { type ReactNode, useEffect, useRef, useState } from "react";
import { isTheme, type Theme } from "../shared/types.js";
import { messageOf } from "../web/api.js";
import type { Autosave } from "../web/autosave.js";
import { CharacterSheet } from "../web/character/CharacterSheet.js";
import { Parts, useParts } from "../web/Parts.js";
import { AddForm } from "../web/Register.js";
import { SessionNotes } from "../web/SessionNotes.js";
import { showTheme, ThemePicker } from "../web/theme.js";
import { pack, unpack } from "./copy.js";
import { addCharacter, type Character, listCharacters, newCharacter, readFolder, removeCharacter } from "./files.js";

const folderInAddress = () => decodeURIComponent(location.hash.slice(1));
const go = (folder: string) => (location.hash = encodeURIComponent(folder));

/** The list of characters, or the character that the address names. So the back button and a reload work. */
export function PlayerApp() {
  const [folder, setFolder] = useState(folderInAddress);
  const [characters, setCharacters] = useState<Character[] | null>(null);
  const [error, setError] = useState("");

  const refresh = () =>
    listCharacters().then(
      (found) => {
        setCharacters(found);
        setError("");
      },
      (problem) => setError(messageOf(problem)),
    );

  useEffect(() => {
    const follow = () => setFolder(folderInAddress());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  useEffect(() => void refresh(), [folder]);

  const character = characters?.find((each) => each.folder === folder);
  if (character) return <CharacterView key={folder} character={character} />;
  return (
    <CharacterList characters={characters} onChange={refresh}>
      {error && <p role="alert" className="error">{error}</p>}
    </CharacterList>
  );
}

function CharacterView({ character: { folder, id, name } }: { character: Character }) {
  const parts = useParts(["character", "notes"]);
  const open = useRef(new Map<string, Autosave | null>());

  // The back button leaves at once, so this saves what was typed in the last moment.
  useEffect(() => () => open.current.forEach((autosave) => void autosave?.flush()), []);

  return (
    <Parts
      parts={parts}
      content={{
        character: (
          <CharacterSheet
            campaign={folder}
            id={id}
            isDm={false}
            alone
            onReady={(autosave) => autosave && open.current.set("sheet", autosave)}
            onShowNotes={parts.beside ? undefined : () => parts.showBeside("notes")}
            closeLabel="All characters"
            onClose={() => go("")}
          />
        ),
        notes: (
          <main>
            <SessionNotes
              kind="sessions"
              campaign={{ id: folder, name, fields: {}, role: "player" }}
              openNewest
              shownCharacter={id}
              onReady={(autosave) => autosave && open.current.set("notes", autosave)}
              onOpenCharacter={() => parts.showBeside("character")}
            />
          </main>
        ),
      }}
    />
  );
}

function CharacterList({ characters, onChange, children }: { characters: Character[] | null; onChange: () => Promise<void>; children: ReactNode }) {
  const [theme, setTheme] = useState<Theme | null>(() => {
    const { theme } = document.documentElement.dataset;
    return isTheme(theme) ? theme : null;
  });
  const [error, setError] = useState("");

  async function openFile(file: File) {
    setError("");
    try {
      const { name, ...folder } = await unpack(file);
      await addCharacter(name, folder);
      askToKeep();
      await onChange();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  return (
    <main>
      <h1>Evenguard</h1>
      <div className="account">
        <ThemePicker
          theme={theme}
          onChange={(next) => {
            setTheme(next);
            showTheme(next);
          }}
        />
      </div>
      <h2>Characters</h2>
      {characters?.length === 0 && <p className="quiet">No characters yet. Give your first one a name.</p>}
      <ul className="register">
        {characters?.map((character) => <Row key={character.folder} character={character} onChange={onChange} />)}
      </ul>
      <AddForm
        label="New character"
        anyName
        create={async (_, name) => {
          const folder = await newCharacter(name);
          askToKeep();
          go(folder);
        }}
        onAdded={onChange}
      />
      <p>
        <label className="upload">
          Open a saved copy
          <input
            type="file"
            accept=".zip,.md,application/zip,text/markdown"
            onChange={({ target }) => {
              const file = target.files?.[0];
              target.value = ""; // So that the same file can be picked again.
              if (file) void openFile(file);
            }}
          />
        </label>
      </p>
      {error && <p role="alert" className="error">{error}</p>}
      {children}
      <p className="quiet">Everything stays on this device and is sent nowhere. If you lose the device or clear the browser's data, it is gone, so save a copy now and then.</p>
      {!matchMedia("(display-mode: standalone)").matches && (
        <p className="quiet">To install the app, choose “Install” or “Add to Home Screen” in the browser's menu. On an iPhone, do that before you create a character.</p>
      )}
    </main>
  );
}

/** Asks the browser not to clear the characters when it needs space. */
const askToKeep = () => void navigator.storage?.persist?.().catch(() => false);

function Row({ character: { folder, name, picture }, onChange }: { character: Character; onChange: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");

  async function run(task: () => Promise<void>) {
    setError("");
    try {
      await task();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  async function save() {
    const address = URL.createObjectURL(await pack(await readFolder(folder)));
    const link = document.createElement("a");
    Object.assign(link, { href: address, download: `${folder}.zip` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(address), 60_000);
  }

  return (
    <li>
      <div className="description">
        {picture && <img className="face" src={picture} alt="" />}
        <button type="button" onClick={() => go(folder)}>{name}</button>
      </div>
      {asking ? (
        <span>
          Delete {name} with all notes and pictures?{" "}
          <button type="button" onClick={() => run(async () => {
            await removeCharacter(folder);
            await onChange();
          })}>Delete for good</button>{" "}
          <button type="button" onClick={() => setAsking(false)}>Cancel</button>
        </span>
      ) : (
        <span>
          <button type="button" aria-label={`Save a copy of ${name}`} onClick={() => run(save)}>Save a copy</button>{" "}
          <button type="button" aria-label={`Delete ${name}`} onClick={() => setAsking(true)}>Delete</button>
        </span>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </li>
  );
}
