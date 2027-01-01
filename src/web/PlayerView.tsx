import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { Campaign, RegisterEntry } from "../shared/types.js";
import { api, createCharacter, messageOf } from "./api.js";
import type { Autosave } from "./autosave.js";
import { CharacterSheet } from "./character/CharacterSheet.js";
import { AddForm, Register } from "./Register.js";
import { SessionNotes } from "./SessionNotes.js";
import { Divider, useShare } from "./Workspace.js";

const TABS = { character: "Character", party: "Party", notes: "Notes" } as const;
type Tab = keyof typeof TABS;
const ORDER = Object.keys(TABS) as Tab[];

/** As in style.css: on such a screen the three parts are one swipe apart. */
const isNarrow = () => matchMedia("(max-width: 56rem)").matches;

const keyOf = (campaign: string) => `character:${campaign}`;

function lastCharacter(campaign: string): string | null {
  try {
    return localStorage.getItem(keyOf(campaign));
  } catch {
    return null;
  }
}

/** Everything a player needs in a campaign. All parts stay loaded, so nobody loses their place by looking at another one. */
export function PlayerView({ campaign, onClose }: { campaign: Campaign; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("character");
  /** Shows the sheet and the notes together on a wide screen. */
  const [beside, setBeside] = useState(false);
  const [character, setCharacter] = useState<string | null>(null);
  const [own, setOwn] = useState<RegisterEntry[] | null>(null);
  const [error, setError] = useState("");
  const [share, resize] = useShare();
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<Autosave | null>(null);
  const notes = useRef<Autosave | null>(null);
  const shownTab = useRef(tab);
  shownTab.current = tab;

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

  function scrollTo(next: Tab, behavior: ScrollBehavior) {
    frame.current?.scrollTo({ left: ORDER.indexOf(next) * frame.current.clientWidth, behavior });
  }

  // On a small screen the scroll position decides which tab is on.
  function followScroll() {
    const { scrollLeft = 0, clientWidth = 1 } = frame.current ?? {};
    if (isNarrow()) setTab(ORDER[Math.round(scrollLeft / clientWidth)] ?? "character");
  }

  // Turning the phone or changing the window keeps the same part in view.
  useEffect(() => {
    const keep = () => isNarrow() && scrollTo(shownTab.current, "instant");
    window.addEventListener("resize", keep);
    return () => window.removeEventListener("resize", keep);
  }, []);

  function show(next: Tab) {
    if (!isNarrow()) return setTab(next);
    const isNext = Math.abs(ORDER.indexOf(next) - ORDER.indexOf(tab)) === 1;
    scrollTo(next, isNext && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant");
  }

  function choose(next: Tab) {
    setBeside(false);
    show(next);
  }

  async function openCharacter(id: string) {
    show("character");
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
    if (sheet.current && !(await sheet.current.flush())) return choose("character");
    if (notes.current && !(await notes.current.flush())) return choose("notes");
    onClose();
  }

  const top = (
    <>
      <button type="button" onClick={leave}>All campaigns and settings</button>
      <h1>{campaign.name}</h1>
    </>
  );

  return (
    <div className="player">
      <nav aria-label="Parts of the campaign">
        {ORDER.map((key) => (
          <button key={key} type="button" aria-current={tab === key && !(beside && !isNarrow())} onClick={() => choose(key)}>{TABS[key]}</button>
        ))}
        <button type="button" className="beside" aria-pressed={beside} onClick={() => setBeside(!beside)}>Character and notes</button>
      </nav>
      <div ref={frame} className="parts" data-show={beside ? "beside" : tab} onScroll={followScroll} style={{ "--share": `${share}%` } as CSSProperties}>
        <div className="pane" data-part="character">
          {character === null ? (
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
              onShowNotes={beside ? undefined : () => (isNarrow() ? show("notes") : setBeside(true))}
              closeLabel="My characters"
              onClose={() => {
                setCharacter(null);
                void refreshOwn();
              }}
            />
          )}
        </div>
        <div className="pane" data-part="party">
          <main>
            {top}
            {/* Reads the list again on every visit, because the DM reveals NPCs while people play. */}
            <Register campaign={campaign.id} isDm={false} usernames={[]} visit={tab === "party" ? 1 : 0} onOpen={openCharacter} />
          </main>
        </div>
        <Divider share={share} onChange={resize} />
        <div className="pane" data-part="notes">
          <main>
            <SessionNotes
              kind="sessions"
              campaign={campaign}
              openNewest
              shownCharacter={character}
              onReady={(autosave) => (notes.current = autosave)}
              onOpenCharacter={(id) => {
                if (!isNarrow()) setBeside(true);
                void openCharacter(id);
              }}
            />
          </main>
        </div>
      </div>
    </div>
  );
}
