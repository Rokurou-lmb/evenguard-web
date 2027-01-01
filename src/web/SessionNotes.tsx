import { type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Campaign, Entry, Fields, RegisterEntry } from "../shared/types.js";
import { ApiError, api, messageOf } from "./api.js";
import { Autosave, type SaveState } from "./autosave.js";
import { embedPictures, resizePicture, type Size, SIZES } from "./embeds.js";
import { hiddenIn } from "./mentions.js";
import { NotesPreview } from "./NotesPreview.js";
import { NotesText } from "./NotesText.js";
import { Upload } from "./Pictures.js";
import { shrink } from "./shrink.js";
import { type Format, formatSelection, newestFirst, newDmNote, newSession, sessionNumber, splitList, toggleTask, toList } from "./sessions.js";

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

export type NotesKind = "sessions" | "dm-notes";

const WORDS = {
  sessions: { one: "session", many: "Sessions", create: "New session title", needsTitle: "Give the session a title first.", none: "No sessions yet.", empty: "Open a session, or create one." },
  "dm-notes": { one: "note", many: "DM notes", create: "New note title", needsTitle: "Give the note a title first.", none: "No notes yet. Only you will see them.", empty: "Open a note, or create one. Players can't see them." },
} satisfies Record<NotesKind, Record<string, string>>;

interface Props {
  kind: NotesKind;
  campaign: Campaign;
  /** Starts with the newest session, for someone who opens the notes beside a sheet. */
  openNewest: boolean;
  /** The character whose sheet is open beside the notes. */
  shownCharacter: string | null;
  /** Left out where the notes always stay open. */
  onClose?: () => void;
  /** Gets what keeps the open file saved, or null when it closes. */
  onReady?: (autosave: Autosave | null) => void;
  onOpenCharacter: (id: string) => void;
}

/** The sessions or the DM notes of a campaign beside an editor that saves in the background. */
export function SessionNotes({ kind, campaign, openNewest, shownCharacter, onClose, onReady, onOpenCharacter }: Props) {
  const words = WORDS[kind];
  /** The files in the list: sessions or DM notes. */
  const [files, setFiles] = useState<Entry[] | null>(null);
  /** The sessions that a DM note can belong to. */
  const [sessions, setSessions] = useState<Entry[]>([]);
  const [register, setRegister] = useState<RegisterEntry[]>([]);
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [view, setView] = useState<View>("both");
  const [openId, setOpenId] = useState<string | null>(null);
  const [changes, setChanges] = useState(0);
  const [error, setError] = useState("");
  const current = useRef<Autosave | null>(null);
  const startNewest = useRef(openNewest);

  useEffect(() => {
    if (kind === "dm-notes") {
      api.listFiles(campaign.id, "sessions").then((found) => setSessions(newestFirst(found)), (problem) => setError(messageOf(problem)));
    }
  }, [campaign.id, kind]);

  // Read again now and then, because the DM reveals NPCs and people rename characters while the notes are open.
  useEffect(() => void api.listRegister(campaign.id).then(setRegister, (problem) => setError(messageOf(problem))), [campaign.id, openId, shownCharacter]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () =>
        api.listFiles(campaign.id, kind, search.trim()).then(
          (found) => {
            if (!active) return;
            const sorted = kind === "sessions" ? newestFirst(found) : byName(found);
            setFiles(sorted);
            if (startNewest.current) setOpenId((id) => id ?? sorted[0]?.id ?? null);
            startNewest.current = false;
          },
          (problem) => active && setError(messageOf(problem)),
        ),
      search ? 200 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [campaign.id, kind, search, changes]);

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
    if (!title.trim()) return setError(words.needsTitle);
    try {
      const file = (kind === "sessions" ? newSession : newDmNote)(title.trim(), await api.listFiles(campaign.id, kind));
      await api.saveFile(campaign.id, kind, file.id, { fields: file.fields, body: file.body, version: null });
      setTitle("");
      setSearch("");
      setChanges((count) => count + 1);
      await open(file.id);
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  return (
    <div className="notes">
      <nav aria-label={words.many}>
        {onClose && <button type="button" onClick={() => leave(onClose)}>{shownCharacter === null ? `Back to ${campaign.name}` : "Close notes"}</button>}
        <CharacterChoice characters={register.filter(({ canOpen }) => canOpen)} shown={shownCharacter} onOpen={onOpenCharacter} />
        <form onSubmit={create}>
          <input aria-label={words.create} placeholder={words.create} maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
          <button className="primary">Create</button>
        </form>
        <input type="search" aria-label="Search notes" placeholder="Search notes" value={search} onChange={(event) => setSearch(event.target.value)} />
        {error && <p role="alert" className="error">{error}</p>}
        {files?.length === 0 && <p>{search ? `No ${words.one} matches that search.` : words.none}</p>}
        <ul>
          {files?.map((file) => (
            <li key={file.id}>
              <button type="button" aria-current={file.id === openId} onClick={() => open(file.id)}>
                {kind === "sessions" && <b>{sessionNumber(file) || ""}</b>}
                <span>
                  {file.name}
                  <small>{file.error ?? String((kind === "sessions" ? file.fields.date : file.fields.session) ?? "")}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {openId === null ? (
        <p className="quiet empty">{words.empty}</p>
      ) : (
        <SessionEditor
          key={openId}
          kind={kind}
          campaign={campaign.id}
          id={openId}
          register={register}
          sessions={sessions}
          view={view}
          onView={setView}
          onReady={(autosave) => {
            current.current = autosave;
            onReady?.(autosave);
          }}
          onSaved={() => setChanges((count) => count + 1)}
          onDiscard={() => {
            current.current = null;
            onReady?.(null);
            setChanges((count) => count + 1);
            setOpenId(null);
          }}
          onOpenCharacter={onOpenCharacter}
        />
      )}
    </div>
  );
}

/** Opens a sheet beside the notes: a button for a single character, or a list of them. */
function CharacterChoice({ characters, shown, onOpen }: { characters: RegisterEntry[]; shown: string | null; onOpen: (id: string) => void }) {
  const [only] = characters;
  if (!only) return null;
  if (characters.length === 1) {
    return shown === only.id ? null : <button type="button" onClick={() => onOpen(only.id)}>Show {only.name}</button>;
  }
  return (
    <select aria-label="Show a character" value={shown ?? ""} onChange={(event) => onOpen(event.target.value)}>
      <option value="" disabled>Show a character…</option>
      {characters.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>
  );
}

const byName = (files: Entry[]) => [...files].sort((a, b) => a.name.localeCompare(b.name));

interface EditorProps {
  kind: NotesKind;
  campaign: string;
  id: string;
  register: RegisterEntry[];
  sessions: Entry[];
  view: View;
  onView: (view: View) => void;
  onReady: (autosave: Autosave | null) => void;
  onSaved: () => void;
  onDiscard: () => void;
  onOpenCharacter: (id: string) => void;
}

/** Loads a file and keeps it saved while it is open. */
function SessionEditor(props: EditorProps) {
  const { kind, campaign, id } = props;
  const [autosave, setAutosave] = useState<Autosave | null>(null);
  const [error, setError] = useState("");
  const callbacks = useRef(props);
  callbacks.current = props;

  useEffect(() => {
    let active = true;
    let stop = () => {};
    api.readFile(campaign, kind, id).then(
      (file) => {
        if (!active) return;
        const created = new Autosave(file, {
          save: (request) => api.saveFile(campaign, kind, id, request),
          read: () =>
            api.readFile(campaign, kind, id).catch((problem) => {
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
  }, [campaign, kind, id]);

  if (error) return <p role="alert" className="error empty">{error}</p>;
  return autosave && <LoadedEditor {...props} autosave={autosave} />;
}

function LoadedEditor({ autosave, kind, campaign, id, register, sessions, view, onView, onDiscard, onOpenCharacter }: EditorProps & { autosave: Autosave }) {
  const state = useSyncExternalStore(autosave.subscribe, autosave.getState);
  const { fields, body } = state.draft;
  const text = useRef<HTMLTextAreaElement>(null);
  const [size, setSize] = useState<Size>("medium");
  const [uploading, setUploading] = useState(false);
  const [pictureError, setPictureError] = useState("");
  const setField = (change: Fields) => autosave.edit({ fields: { ...autosave.getState().draft.fields, ...change } });

  const linked = String(fields.session ?? "");
  const present = toList(fields.characters);
  // Someone may have listed a character that has no file.
  const known = new Map([...present.map((name) => [name, name] as const), ...register
    // An NPC joins this list only by hand, so that it stays short and gives nobody away.
    .filter(({ id: key, npc }) => !npc || present.includes(key))
    .map(({ id: key, name }) => [key, name] as const)]);
  const hidden = kind === "sessions" ? hiddenIn(body, register) : [];

  function format(kind: Format) {
    const area = text.current;
    if (!area) return;
    const { start, end, insert, select } = formatSelection(area.value, area.selectionStart, area.selectionEnd, kind);
    replace(area, start, end, insert);
    area.setSelectionRange(...select);
  }

  function replace(area: HTMLTextAreaElement, start: number, end: number, insert: string) {
    area.focus();
    area.setSelectionRange(start, end);
    // execCommand keeps the browser's undo working. The fallback does not.
    if (!document.execCommand("insertText", false, insert)) {
      area.setRangeText(insert, start, end, "end");
      autosave.edit({ body: area.value });
    }
  }

  /** Puts pictures where the cursor is, or at the end when only the preview is open. */
  async function addPictures(files: File[]) {
    setPictureError("");
    setUploading(true);
    const names: string[] = [];
    try {
      for (const file of files) names.push((await api.addPicture(campaign, kind, id, await shrink(file))).file);
    } catch (problem) {
      setPictureError(messageOf(problem));
    }
    setUploading(false);
    if (names.length === 0) return;
    const area = text.current;
    if (!area) {
      const { body: current } = autosave.getState().draft;
      return autosave.edit({ body: current + embedPictures(current, current.length, current.length, kind, id, names, size).insert });
    }
    const { selectionStart: start, selectionEnd: end } = area;
    const { insert, caption } = embedPictures(area.value, start, end, kind, id, names, size);
    replace(area, start, end, insert);
    area.setSelectionRange(caption, caption);
  }

  function paste(event: ClipboardEvent) {
    const files = [...event.clipboardData.files];
    // Text copied from a word processor can come with a picture of itself.
    if (files.length === 0 || event.clipboardData.types.includes("text/plain")) return;
    event.preventDefault();
    void addPictures(files);
  }

  function drop(event: DragEvent) {
    if (event.dataTransfer.files.length === 0) return;
    event.preventDefault();
    void addPictures([...event.dataTransfer.files]);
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
    <section className="editor" aria-label={kind === "sessions" ? "Session" : "DM note"} onKeyDown={shortcut}>
      <div className="row">
        <label className="title">
          {kind === "sessions" ? `Session ${sessionNumber({ id, fields }) || ""}` : "DM note, hidden from players"}
          <input value={String(fields.title ?? "")} maxLength={200} onChange={(event) => setField({ title: event.target.value })} />
        </label>
        {kind === "sessions" ? (
          <label>
            Played on
            <input type="date" value={String(fields.date ?? "")} onChange={(event) => setField({ date: event.target.value })} />
          </label>
        ) : (
          <label>
            Belongs to session
            <select value={linked} onChange={(event) => setField({ session: event.target.value || null })}>
              <option value="">None</option>
              {linked && !sessions.some((session) => session.id === linked) && <option value={linked}>{linked}</option>}
              {sessions.map((session) => <option key={session.id} value={session.id}>{session.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {kind === "sessions" && (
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
      )}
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
        <div role="group" aria-label="Pictures">
          <Upload multiple onPick={addPictures} onError={setPictureError}>Add picture</Upload>
          <select aria-label="Size of new pictures" value={size} onChange={({ target }) => setSize(target.value as Size)}>
            {Object.entries(SIZES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </div>
        <span role="status">{uploading ? "Uploading…" : STATUS[state.status]}</span>
      </div>
      {pictureError && <p role="alert" className="error">{pictureError}</p>}
      {state.status === "failed" && (
        <p role="alert" className="error">Your text is still here, but it could not be saved: {state.problem} The app keeps trying.</p>
      )}
      {hidden.length > 0 && (
        <p className="hint">
          Players can read these tags here, but the characters are still hidden from them: {hidden.map(({ name, id: key }) => `${name} (${key})`).join(", ")}. You can reveal them on the campaign page.
        </p>
      )}
      <div className="panes">
        {view !== "read" && (
          <NotesText
            area={text}
            register={register}
            onInsert={replace}
            aria-label="Notes in Markdown"
            value={body}
            onChange={(event) => autosave.edit({ body: event.target.value })}
            onPaste={paste}
            onDragOver={(event) => event.dataTransfer.types.includes("Files") && event.preventDefault()}
            onDrop={drop}
          />
        )}
        {view !== "write" && (
          <NotesPreview
            campaign={campaign}
            body={body}
            register={register}
            onToggleTask={(line) => autosave.edit({ body: toggleTask(autosave.getState().draft.body, line) })}
            onResize={(start, end, next) => autosave.edit({ body: resizePicture(autosave.getState().draft.body, start, end, next) })}
            onOpenCharacter={onOpenCharacter}
          />
        )}
      </div>
      <small className="quiet">Saved as {kind}/{id}.md</small>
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
        <p><strong>This file was deleted while you were writing.</strong> Your text is still here.</p>
        <button type="button" onClick={() => autosave.resolve("mine")}>Save mine again</button>
        <button type="button" onClick={onDiscard}>Discard mine</button>
      </div>
    );
  }
  return (
    <div role="alert" className="conflict">
      <p><strong>Someone else saved this file while you were writing.</strong> Your text is still here. Choose what to keep.</p>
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
