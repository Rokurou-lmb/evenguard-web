import { useEffect, useRef, useState } from "react";
import { api, ApiError, messageOf } from "../web/api.js";
import type { Autosave } from "../web/autosave.js";
import { CharacterSheet } from "../web/character/CharacterSheet.js";
import { type Part, Parts, useParts } from "../web/Parts.js";
import { Register } from "../web/Register.js";
import { SessionNotes } from "../web/SessionNotes.js";
import { AccountForm } from "../web/SignIn.js";
import { campaignOf, leave, onSignedOut, sendPictures, signIn, usernameAt } from "./campaigns.js";
import type { Character, Link } from "./files.js";
import { type Guard, useGuard } from "./guard.js";

interface Props {
  character: Character & { link: Link };
  guard: Guard;
  onClose: () => void;
  /** Runs when the character is no longer in the campaign. */
  onLeft: () => Promise<void>;
}

type State = "opening" | "open" | { problem: string; isGone: boolean };

/** A character in a campaign: the sheet, the party, the shared notes, and the player's own notes on this device. */
export function CampaignView(props: Props) {
  const { character } = props;
  const [state, setState] = useState<State>("opening");
  const [isSignedOut, setSignedOut] = useState(false);
  const { address } = character.link;

  async function open() {
    setState("opening");
    try {
      await api.readFile(campaignOf(character.folder), "characters", character.id);
      // The sheet works without this, so a problem can wait until the next time.
      void sendPictures(character).catch(() => {});
      setState("open");
    } catch (problem) {
      setState({ problem: messageOf(problem), isGone: problem instanceof ApiError && problem.status === 404 });
    }
  }
  useEffect(() => void open(), []);
  useEffect(() => onSignedOut((from) => from === address && setSignedOut(true)), [address]);

  return (
    <>
      {isSignedOut && (
        <SignInAgain
          address={address}
          onDone={() => {
            setSignedOut(false);
            if (state !== "open") void open();
          }}
        />
      )}
      {state === "opening" ? <main><p role="status">Connecting to {character.link.name}…</p></main> : <Opened {...props} state={state} onRetry={open} />}
    </>
  );
}

function Opened({ character, guard, onClose, onLeft, state, onRetry }: Props & { state: Exclude<State, "opening">; onRetry: () => Promise<void> }) {
  const { folder, id, name, link } = character;
  const isOpen = state === "open";
  const parts = useParts(isOpen ? ["character", "party", "notes", "own"] : ["character", "own"]);
  const unsaved = useRef(new Map<Part, Autosave | null>());
  const keep = (part: Part) => (autosave: Autosave | null) => void unsaved.current.set(part, autosave);
  const shared = campaignOf(folder);

  useGuard(guard, unsaved, parts.choose);

  const own = (
    <main>
      <p className="quiet">Only on this device. Neither the DM nor the party can read these.</p>
      <SessionNotes
        kind="sessions"
        campaign={{ id: folder, name, fields: {}, role: "player" }}
        openNewest
        shownCharacter={id}
        onReady={keep("own")}
        onOpenCharacter={() => parts.show("character")}
      />
    </main>
  );

  if (!isOpen) {
    return (
      <Parts
        parts={parts}
        content={{
          character: (
            <>
              <main>
                <p role="alert"><strong>{state.isGone ? `${name} is no longer in ${link.name}.` : state.problem}</strong></p>
                <p>{state.isGone ? "This is the copy on this device." : "This is the copy from the last time you were connected. You can read it, but not change it."}</p>
                <p>
                  {state.isGone
                    ? <button type="button" onClick={() => leave(character).then(onLeft)}>Keep it on this device</button>
                    : <button type="button" onClick={onRetry}>Try again</button>}{" "}
                  <button type="button" onClick={onClose}>All characters</button>
                </p>
              </main>
              <div inert>
                <CharacterSheet campaign={folder} id={id} isDm={false} alone onReady={() => {}} onClose={() => {}} />
              </div>
            </>
          ),
          own,
        }}
      />
    );
  }

  return (
    <Parts
      parts={parts}
      content={{
        character: (
          <CharacterSheet
            campaign={shared}
            id={id}
            isDm={false}
            onReady={keep("character")}
            onShowNotes={parts.beside ? undefined : () => parts.showBeside("notes")}
            closeLabel="All characters"
            onClose={onClose}
          />
        ),
        party: (
          <main>
            <h1>{link.name}</h1>
            <Register campaign={shared} isDm={false} usernames={[]} visit={parts.tab === "party" ? 1 : 0} onOpen={() => parts.show("character")} />
            <Leave
              name={name}
              campaign={link.name}
              onLeave={async () => {
                if (!(await guard.current!())) return;
                await leave(character);
                await onLeft();
              }}
            />
          </main>
        ),
        notes: (
          <main>
            <SessionNotes
              kind="sessions"
              campaign={{ id: shared, name: link.name, fields: {}, role: "player" }}
              openNewest
              shownCharacter={id}
              onReady={keep("notes")}
              onOpenCharacter={() => parts.showBeside("character")}
            />
          </main>
        ),
        own,
      }}
    />
  );
}

function Leave({ name, campaign, onLeave }: { name: string; campaign: string; onLeave: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  if (!asking) return <p><button type="button" onClick={() => setAsking(true)}>Leave with {name}</button></p>;
  return (
    <div>
      <p>{name} stays on this device as they are now, with your own notes. {campaign} keeps its copy of the sheet, and changes on one side no longer reach the other.</p>
      <button type="button" onClick={() => onLeave().catch((problem) => setError(messageOf(problem)))}>Leave {campaign}</button>{" "}
      <button type="button" onClick={() => setAsking(false)}>Cancel</button>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}

/** Lies over the character, so that nothing typed is lost while signing in. */
function SignInAgain({ address, onDone }: { address: string; onDone: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const username = usernameAt(address) ?? "";
  return (
    <dialog ref={dialog} className="register-card" aria-label="Sign in again" onCancel={(event) => event.preventDefault()}>
      <p>{new URL(address).host} no longer knows this device. That happens after 30 days.</p>
      <AccountForm title={`Sign in as ${username}`} button="Sign in" username={username} onSubmit={(_, password) => signIn(address, username, password).then(onDone)} />
      <p><button type="button" onClick={onDone}>Not now</button></p>
    </dialog>
  );
}
