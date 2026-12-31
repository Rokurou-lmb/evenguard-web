import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Entry, Fields } from "../shared/types.js";
import { ApiError, api } from "./api.js";
import { Autosave, type SaveState } from "./autosave.js";
import { NotesPreview } from "./NotesPreview.js";
import { type Format, formatSelection, newestFirst, newSession, sessionNumber, splitList, toggleTask, toList } from "./sessions.js";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const VIEWS = { write: "Write", both: "Side by side", read: "Preview" } as const;
type View = keyof typeof VIEWS;

const FORMATS: [Format, string][] = [
  ["heading", "Heading"],
  ["bold", "Bold"],
  ["italic", "Italic"],
  ["list", "List"],
  ["task", "To-do"],
  ["quote", "Quote"],
];

const STATUS: Record<SaveState["status"], string> = {
  saved: "All changes saved",
  waiting: "Saving…",
  saving: "Saving…",
  failed: "Not saved",
  conflict: "Not saved",
};

interface Props {
  campaign: Entry;
  onClose: () => void;
  onOpenCharacter: (id: string) => void;
}

/** The sessions of a campaign beside an editor that saves in the background. */
export function SessionNotes({ campaign, onClose, onOpenCharacter }: Props) {
  const [sessions, setSessions] = useState<Entry[] | null>(null);
  const [characters, setCharacters] = useState<Entry[]>([]);
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [view, setView] = useState<View>("both");
  const [openId, setOpenId] = useState<string | null>(null);
  const [changes, setChanges] = useState(0);
  const [error, setError] = useState("");
  const current = useRef<Autosave | null>(null);

  useEffect(() => {
    api.listFiles(campaign.id, "characters").then(setCharacters, (problem) => setError(messageOf(problem)));
  }, [campaign.id]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () =>
        api.listFiles(campaign.id, "sessions", search.trim()).then(
          (found) => active && setSessions(newestFirst(found)),
          (problem) => active && setError(messageOf(problem)),
        ),
      search ? 200 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [campaign.id, search, changes]);

  /** Moves on only when the open notes are on the server, so nothing typed is lost. */
  async function leave(next: () => void) {
    if (!current.current || (await current.current.flush())) next();
  }

  const open = (id: string | null) =>
    leave(() => {
      setError("");
      setOpenId(id);
    });

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setError("Give the session a title first.");
    try {
      const session = newSession(title.trim(), await api.listFiles(campaign.id, "sessions"));
      await api.saveFile(campaign.id, "sessions", session.id, { fields: session.fields, body: session.body, version: null });
      setTitle("");
      setSearch("");
      setChanges((count) => count + 1);
      await open(session.id);
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  return (
    <div className="notes">
      <nav aria-label="Sessions">
        <button type="button" onClick={() => leave(onClose)}>Back to {campaign.name}</button>
        <form onSubmit={create}>
          <input aria-label="Title of the new session" placeholder="New session title" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
          <button className="primary">Create</button>
        </form>
        <input type="search" aria-label="Search notes" placeholder="Search notes" value={search} onChange={(event) => setSearch(event.target.value)} />
        {error && <p role="alert" className="error">{error}</p>}
        {sessions?.length === 0 && <p>{search ? "No session matches that search." : "No sessions yet."}</p>}
        <ul>
          {sessions?.map((session) => (
            <li key={session.id}>
              <button type="button" aria-current={session.id === openId} onClick={() => open(session.id)}>
                <b>{sessionNumber(session) || ""}</b>
                <span>
                  {session.name}
                  <small>{session.error ?? String(session.fields.date ?? "")}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {openId === null ? (
        <p className="quiet empty">Open a session, or create one.</p>
      ) : (
        <SessionEditor
          key={openId}
          campaign={campaign.id}
          id={openId}
          characters={characters}
          view={view}
          onView={setView}
          onReady={(autosave) => (current.current = autosave)}
          onSaved={() => setChanges((count) => count + 1)}
          onDiscard={() => {
            current.current = null;
            setChanges((count) => count + 1);
            setOpenId(null);
          }}
          onOpenCharacter={(character) => leave(() => onOpenCharacter(character))}
        />
      )}
    </div>
  );
}

interface EditorProps {
  campaign: string;
  id: string;
  characters: Entry[];
  view: View;
  onView: (view: View) => void;
  onReady: (autosave: Autosave | null) => void;
  onSaved: () => void;
  onDiscard: () => void;
  onOpenCharacter: (id: string) => void;
}

/** Loads a session and keeps it saved while it is open. */
function SessionEditor(props: EditorProps) {
  const { campaign, id } = props;
  const [autosave, setAutosave] = useState<Autosave | null>(null);
  const [error, setError] = useState("");
  const callbacks = useRef(props);
  callbacks.current = props;

  useEffect(() => {
    let active = true;
    let stop = () => {};
    api.readFile(campaign, "sessions", id).then(
      (file) => {
        if (!active) return;
        const created = new Autosave(file, {
          save: (request) => api.saveFile(campaign, "sessions", id, request),
          read: () =>
            api.readFile(campaign, "sessions", id).catch((problem) => {
              if (problem instanceof ApiError && problem.status === 404) return null;
              throw problem;
            }),
          isConflict: (problem) => problem instanceof ApiError && problem.status === 409,
        });
        let before = created.getState().status;
        const unsubscribe = created.subscribe(() => {
          const { status } = created.getState();
          if (status === "saved" && before !== "saved") callbacks.current.onSaved();
          before = status;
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
          unsubscribe();
          window.removeEventListener("beforeunload", warn);
          document.removeEventListener("visibilitychange", hide);
          callbacks.current.onReady(null);
        };
        setAutosave(created);
        callbacks.current.onReady(created);
      },
      (problem) => active && setError(messageOf(problem)),
    );
    return () => {
      active = false;
      stop();
    };
  }, [campaign, id]);

  if (error) return <p role="alert" className="error empty">{error}</p>;
  return autosave && <LoadedEditor {...props} autosave={autosave} />;
}

function LoadedEditor({ autosave, id, characters, view, onView, onDiscard, onOpenCharacter }: EditorProps & { autosave: Autosave }) {
  const state = useSyncExternalStore(autosave.subscribe, autosave.getState);
  const { fields, body } = state.draft;
  const text = useRef<HTMLTextAreaElement>(null);
  const setField = (change: Fields) => autosave.edit({ fields: { ...autosave.getState().draft.fields, ...change } });

  const present = toList(fields.characters);
  // Someone may have listed a character that has no file.
  const known = new Map([...present.map((name) => [name, name] as const), ...characters.map(({ id: key, name }) => [key, name] as const)]);

  function format(kind: Format) {
    const area = text.current;
    if (!area) return;
    const { start, end, insert, select } = formatSelection(area.value, area.selectionStart, area.selectionEnd, kind);
    area.focus();
    area.setSelectionRange(start, end);
    // execCommand keeps the browser's undo working. The fallback does not.
    if (!document.execCommand("insertText", false, insert)) {
      area.setRangeText(insert, start, end, "end");
      autosave.edit({ body: area.value });
    }
    area.setSelectionRange(...select);
  }

  function shortcut(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const kind = ({ b: "bold", i: "italic" } as const)[event.key.toLowerCase()];
    if (kind) {
      event.preventDefault();
      format(kind);
    } else if (event.key.toLowerCase() === "s") {
      event.preventDefault();
      void autosave.flush();
    }
  }

  return (
    <section className="editor" aria-label="Session" onKeyDown={shortcut}>
      <div className="row">
        <label className="title">
          Session {sessionNumber({ id, fields }) || ""}
          <input value={String(fields.title ?? "")} maxLength={200} onChange={(event) => setField({ title: event.target.value })} />
        </label>
        <label>
          Played on
          <input type="date" value={String(fields.date ?? "")} onChange={(event) => setField({ date: event.target.value })} />
        </label>
      </div>
      <div className="row">
        {known.size > 0 && (
          <fieldset>
            <legend>Characters</legend>
            {[...known].map(([key, name]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={present.includes(key)}
                  onChange={(event) => setField({ characters: event.target.checked ? [...present, key] : present.filter((other) => other !== key) })}
                />
                {name}
              </label>
            ))}
          </fieldset>
        )}
        <TagsField key={state.revision} tags={toList(fields.tags)} onChange={(tags) => setField({ tags })} />
      </div>
      {state.status === "conflict" && <Conflict state={state} autosave={autosave} onDiscard={onDiscard} />}
      <div className="row tools">
        <div role="group" aria-label="View">
          {(Object.keys(VIEWS) as View[]).map((key) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => onView(key)}>{VIEWS[key]}</button>
          ))}
        </div>
        {view !== "read" && (
          <div role="group" aria-label="Formatting">
            {FORMATS.map(([kind, label]) => (
              <button key={kind} type="button" onClick={() => format(kind)}>{label}</button>
            ))}
          </div>
        )}
        <span role="status">{STATUS[state.status]}</span>
      </div>
      {state.status === "failed" && (
        <p role="alert" className="error">Your text is still here, but it could not be saved: {state.problem} The app keeps trying.</p>
      )}
      <div className="panes">
        {view !== "read" && (
          <textarea ref={text} aria-label="Notes in Markdown" value={body} onChange={(event) => autosave.edit({ body: event.target.value })} />
        )}
        {view !== "write" && (
          <NotesPreview
            body={body}
            characters={characters}
            onToggleTask={(line) => autosave.edit({ body: toggleTask(autosave.getState().draft.body, line) })}
            onOpenCharacter={onOpenCharacter}
          />
        )}
      </div>
      <small className="quiet">Saved as sessions/{id}.md</small>
    </section>
  );
}

/** Keeps the text as typed, so a comma does not vanish while writing. */
function TagsField({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState(tags.join(", "));
  return (
    <label>
      Tags, separated by commas
      <input
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          onChange(splitList(event.target.value));
        }}
      />
    </label>
  );
}

function Conflict({ state, autosave, onDiscard }: { state: SaveState; autosave: Autosave; onDiscard: () => void }) {
  if (!state.theirs) {
    return (
      <div role="alert" className="conflict">
        <p><strong>This session's file was deleted while you were writing.</strong> Your text is still here.</p>
        <button type="button" onClick={() => autosave.resolve("mine")}>Save mine again</button>
        <button type="button" onClick={onDiscard}>Discard mine</button>
      </div>
    );
  }
  return (
    <div role="alert" className="conflict">
      <p><strong>Someone else saved this session while you were writing.</strong> Your text is still here. Choose what to keep.</p>
      <div className="panes">
        <div>Your version<Version {...state.draft} /></div>
        <div>Saved version<Version {...state.theirs} /></div>
      </div>
      <button type="button" onClick={() => autosave.resolve("mine")}>Keep mine</button>
      <button type="button" onClick={() => autosave.resolve("theirs")}>Use the saved one</button>
      <button type="button" onClick={() => autosave.resolve("both")}>Keep both texts</button>
    </div>
  );
}

function Version({ fields, body }: { fields: Fields; body: string }) {
  const details = [fields.title, fields.date, ...toList(fields.characters), ...toList(fields.tags)].filter(Boolean).join(", ");
  return <pre>{details}{"\n\n"}{body}</pre>;
}
