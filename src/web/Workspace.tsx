import { type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Campaign } from "../shared/types.js";
import type { Autosave } from "./autosave.js";
import { CharacterSheet } from "./character/CharacterSheet.js";
import { type NotesKind, SessionNotes } from "./SessionNotes.js";
import { clampShare, DEFAULT_SHARE, shareAfterKey } from "./split.js";

/** What is open in a campaign. At least one of the two is set. */
export interface Open {
  character: string | null;
  notes: NotesKind | null;
}

const KEY = "sheet-share";

type Tab = "sheet" | "notes";

/** The width of the sheet beside the notes. This device remembers it. */
export function useShare(): [share: number, resize: (next: number) => void] {
  const [share, setShare] = useState(savedShare);
  function resize(next: number) {
    setShare(next);
    try {
      localStorage.setItem(KEY, String(next));
    } catch {
      // The width then only lasts until the page is loaded again.
    }
  }
  return [share, resize];
}

function savedShare(): number {
  try {
    return clampShare(Number(localStorage.getItem(KEY) ?? DEFAULT_SHARE));
  } catch {
    return DEFAULT_SHARE;
  }
}

interface Props {
  campaign: Campaign;
  start: Open;
  /** Called when the last of the two is closed. */
  onClose: () => void;
}

/** A character sheet, the notes, or both next to each other. Opening or closing one leaves the other as it is. */
export function Workspace({ campaign, start, onClose }: Props) {
  const [{ character, notes }, setOpen] = useState(start);
  /** Which of the two a small screen shows when both are open. */
  const [tab, setTab] = useState<Tab>("sheet");
  const frame = useRef<HTMLDivElement>(null);
  const opened = useRef<Tab>("sheet");
  const [share, resize] = useShare();
  const sheet = useRef<Autosave | null>(null);
  const split = character !== null && notes !== null;

  // On a small screen the two are one swipe apart, so the scroll position decides which tab is on.
  function followScroll() {
    const { scrollLeft = 0, clientWidth = 0 } = frame.current ?? {};
    setTab(scrollLeft > clientWidth / 2 ? "notes" : "sheet");
  }

  function scrollTo(next: Tab, behavior: ScrollBehavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth") {
    frame.current?.scrollTo({ left: next === "sheet" ? 0 : frame.current.scrollWidth, behavior });
  }

  // Shows what was just opened, without sliding past the other one.
  useLayoutEffect(() => {
    if (split) scrollTo(opened.current, "instant");
    followScroll();
  }, [split]);

  useEffect(() => {
    window.addEventListener("resize", followScroll);
    return () => window.removeEventListener("resize", followScroll);
  }, []);

  async function showCharacter(id: string) {
    // The sheet that is open now stays when its changes cannot be saved. It says so itself.
    if (id !== character && sheet.current && !(await sheet.current.flush())) return scrollTo("sheet");
    setOpen((open) => ({ ...open, character: id }));
    opened.current = "sheet";
    scrollTo("sheet");
  }

  function showNotes() {
    setOpen((open) => ({ ...open, notes: "sessions" }));
    opened.current = "notes";
  }

  return (
    <div ref={frame} className={split ? "split" : undefined} onScroll={followScroll} style={{ "--share": `${share}%` } as CSSProperties}>
      {split && (
        <div key="tabs" className="tabs" role="group" aria-label="Show">
          <button type="button" aria-pressed={tab === "sheet"} onClick={() => scrollTo("sheet")}>Character</button>
          <button type="button" aria-pressed={tab === "notes"} onClick={() => scrollTo("notes")}>Notes</button>
        </div>
      )}
      {character !== null && (
        <div key="sheet" className="pane">
          <CharacterSheet
            key={character}
            campaign={campaign.id}
            id={character}
            isDm={campaign.role === "dm"}
            onReady={(autosave) => (sheet.current = autosave)}
            onShowNotes={split ? undefined : showNotes}
            onClose={() => (split ? setOpen({ character: null, notes }) : onClose())}
          />
        </div>
      )}
      {split && <Divider key="divider" share={share} onChange={resize} />}
      {notes !== null && (
        <div key="notes" className="pane">
          <main>
            <h1>Evenguard</h1>
            <SessionNotes
              kind={notes}
              campaign={campaign}
              openNewest={start.notes === null}
              shownCharacter={character}
              onClose={() => (split ? setOpen({ character, notes: null }) : onClose())}
              onOpenCharacter={showCharacter}
            />
          </main>
        </div>
      )}
    </div>
  );
}

/** Drag it, use the arrow keys, or double-click for two equal halves. */
export function Divider({ share, onChange }: { share: number; onChange: (share: number) => void }) {
  function drag(event: PointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { left, width } = event.currentTarget.parentElement!.getBoundingClientRect();
    onChange(clampShare(((event.clientX - left) / width) * 100));
  }
  function press(event: KeyboardEvent) {
    const next = shareAfterKey(share, event.key);
    if (next === null) return;
    event.preventDefault();
    onChange(next);
  }
  return (
    <div
      className="divider"
      role="separator"
      tabIndex={0}
      aria-label="Width of the character sheet"
      aria-orientation="vertical"
      aria-valuenow={Math.round(share)}
      aria-valuemin={clampShare(0)}
      aria-valuemax={clampShare(100)}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={drag}
      onKeyDown={press}
      onDoubleClick={() => onChange(DEFAULT_SHARE)}
    />
  );
}
