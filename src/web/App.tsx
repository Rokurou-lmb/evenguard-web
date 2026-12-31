import { type FormEvent, useEffect, useState } from "react";
import { type Entry, type Kind, type StoredFile } from "../shared/types.js";
import { api, toId } from "./api.js";
import { SessionNotes } from "./SessionNotes.js";

/** The field that holds what people call the file. */
const NAME_FIELD: Record<Kind, string> = { characters: "name", sessions: "title" };

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function App() {
  const [campaign, setCampaign] = useState<Entry | null>(null);
  const [open, setOpen] = useState<{ kind: "characters"; id: string } | "sessions" | null>(null);

  return (
    <main>
      <h1>Evenguard</h1>
      {campaign === null ? (
        <EntryList
          title="Campaigns"
          add="New campaign"
          load={api.listCampaigns}
          create={(id, name) => api.createCampaign(id, name)}
          onOpen={setCampaign}
        />
      ) : open === null ? (
        <>
          <button onClick={() => setCampaign(null)}>Back to campaigns</button>
          <h2>{campaign.name}</h2>
          <EntryList
            title="Characters"
            add="New character"
            load={() => api.listFiles(campaign.id, "characters")}
            create={(id, name) => api.saveFile(campaign.id, "characters", id, { fields: { name }, body: "", version: null })}
            onOpen={({ id }) => setOpen({ kind: "characters", id })}
          />
          <h3>Sessions</h3>
          <button onClick={() => setOpen("sessions")}>Open session notes</button>
        </>
      ) : open === "sessions" ? (
        <SessionNotes campaign={campaign} onClose={() => setOpen(null)} onOpenCharacter={(id) => setOpen({ kind: "characters", id })} />
      ) : (
        <Editor campaign={campaign.id} {...open} onClose={() => setOpen(null)} />
      )}
    </main>
  );
}

interface EntryListProps {
  title: string;
  add: string;
  load: () => Promise<Entry[]>;
  create: (id: string, name: string) => Promise<unknown>;
  onOpen: (entry: Entry) => void;
}

function EntryList({ title, add, load, create, onOpen }: EntryListProps) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const refresh = () => load().then(setEntries, (problem) => setError(messageOf(problem)));
  useEffect(() => void refresh(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const id = toId(name);
    if (!id) return setError("Use at least one letter from a to z or a number in the name.");
    try {
      await create(id, name.trim());
      setName("");
      setError("");
      await refresh();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  return (
    <section>
      <h3>{title}</h3>
      {entries?.length === 0 && <p className="quiet">Nothing here yet.</p>}
      <ul>
        {entries?.map((entry) => (
          <li key={entry.id}>
            <button onClick={() => onOpen(entry)}>{entry.name}</button>
            {entry.error && <span className="error"> {entry.error}</span>}
          </li>
        ))}
      </ul>
      <form onSubmit={submit}>
        <input aria-label={add} placeholder={add} value={name} onChange={(event) => setName(event.target.value)} />
        <button>Add</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}

/** A plain text editor that proves saving works. The character sheet replaces it. */
function Editor({ campaign, kind, id, onClose }: { campaign: string; kind: Kind; id: string; onClose: () => void }) {
  const [file, setFile] = useState<StoredFile | null>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.readFile(campaign, kind, id).then(
      (loaded) => {
        setFile(loaded);
        setText(loaded.body);
      },
      (problem) => setStatus(messageOf(problem)),
    );
  }, [campaign, kind, id]);

  async function save() {
    if (!file) return;
    setSaving(true);
    try {
      setFile(await api.saveFile(campaign, kind, id, { fields: file.fields, body: text, version: file.version }));
      setStatus("Saved.");
    } catch (problem) {
      setStatus(messageOf(problem));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <button onClick={onClose}>Back</button>
      {file && (
        <>
          <h2>{String(file.fields[NAME_FIELD[kind]] ?? id)}</h2>
          <textarea
            aria-label="Text"
            rows={16}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setStatus("");
            }}
          />
          <button onClick={save} disabled={saving}>Save</button>
        </>
      )}
      <p role="status">{status}</p>
    </section>
  );
}
