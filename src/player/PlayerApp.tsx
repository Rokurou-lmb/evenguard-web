import { type ReactNode, useEffect, useRef, useState } from "react";
import { isTheme, type Theme } from "../shared/types.js";
import { messageOf } from "../web/api.js";
import type { Autosave } from "../web/autosave.js";
import { CharacterSheet } from "../web/character/CharacterSheet.js";
import { type Part, Parts, useParts } from "../web/Parts.js";
import { AddForm } from "../web/Register.js";
import { SessionNotes } from "../web/SessionNotes.js";
import { showTheme, ThemePicker } from "../web/theme.js";
import { CampaignView } from "./CampaignView.js";
import { connect } from "./campaigns.js";
import { pack, unpack } from "./copy.js";
import { type Guard, useGuard } from "./guard.js";
import { Join } from "./Join.js";
import { addCharacter, type Character, listCharacters, newCharacter, readFolder, removeCharacter } from "./files.js";

const folderInAddress = () => decodeURIComponent(location.hash.slice(1));
/** No folder has such a name. */
const JOIN = "~join";
const go = (folder: string) => (location.hash = encodeURIComponent(folder));

/** The list of characters, or the character that the address names. So the back button and a reload work. */
export function PlayerApp() {
  const [folder, setFolder] = useState(folderInAddress);
  const [characters, setCharacters] = useState<Character[] | null>(null);
  const [error, setError] = useState("");
  const guard: Guard = useRef(null);
  const shown = useRef(folder);

  const refresh = () =>
    listCharacters().then(
      async (found) => {
        for (const each of found) await connect(each);
        setCharacters(found);
        setError("");
      },
      (problem) => setError(messageOf(problem)),
    );

  useEffect(() => {
    const follow = async () => {
      if (folderInAddress() === shown.current) return;
      // Also the browser's back button waits until everything is saved.
      if (guard.current && !(await guard.current())) return void go(shown.current);
      shown.current = folderInAddress();
      setFolder(shown.current);
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  useEffect(() => void refresh(), [folder]);

  const character = characters?.find((each) => each.folder === folder);
  if (folder === JOIN && characters) {
    return (
      <Join
        characters={characters}
        onCancel={() => go("")}
        onJoined={(joined) => {
          askToKeep();
          void refresh().then(() => go(joined));
        }}
      />
    );
  }
  if (character?.link) {
    return <CampaignView key={folder} character={{ ...character, link: character.link }} guard={guard} onClose={() => go("")} onLeft={refresh} />;
  }
  if (character) return <CharacterView key={`${folder} alone`} character={character} guard={guard} />;
  return (
    <CharacterList characters={characters} onChange={refresh}>
      {error && <p role="alert" className="error">{error}</p>}
    </CharacterList>
  );
}

function CharacterView({ character: { folder, id, name }, guard }: { character: Character; guard: Guard }) {
  const parts = useParts(["character", "notes"]);
  const unsaved = useRef(new Map<Part, Autosave | null>());

  useGuard(guard, unsaved, parts.choose);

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
            onReady={(autosave) => void unsaved.current.set("character", autosave)}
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
              onReady={(autosave) => void unsaved.current.set("notes", autosave)}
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
      <p><button type="button" disabled={!characters} onClick={() => go(JOIN)}>Join a campaign</button></p>
      {error && <p role="alert" className="error">{error}</p>}
      {children}
      <p className="quiet">Everything stays on this device, unless you join a campaign with a character. If you lose the device or clear the browser's data, it is gone, so save a copy now and then.</p>
      {!matchMedia("(display-mode: standalone)").matches && (
        <p className="quiet">To install the app, choose “Install” or “Add to Home Screen” in the browser's menu. On an iPhone, do that before you create a character.</p>
      )}
    </main>
  );
}

/** Asks the browser not to clear the characters when it needs space. */
const askToKeep = () => void navigator.storage?.persist?.().catch(() => false);

function Row({ character: { folder, name, picture, link }, onChange }: { character: Character; onChange: () => Promise<void> }) {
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
        {link && <span className="quiet">In {link.name}</span>}
      </div>
      {asking ? (
        <span>
          {link ? `Delete ${name} and your own notes from this device? ${link.name} keeps its copy of the sheet.` : `Delete ${name} with all notes and pictures?`}{" "}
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
