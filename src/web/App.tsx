import { type FormEvent, useEffect, useState } from "react";
import type { Entry } from "../shared/types.js";
import { api, toId } from "./api.js";
import { CharacterSheet } from "./character/CharacterSheet.js";
import { SessionNotes } from "./SessionNotes.js";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function App() {
  const [campaign, setCampaign] = useState<Entry | null>(null);
  const [open, setOpen] = useState<{ character: string } | "sessions" | null>(null);

  if (campaign !== null && open !== null && open !== "sessions") {
    return <CharacterSheet key={open.character} campaign={campaign.id} id={open.character} onClose={() => setOpen(null)} />;
  }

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
            onOpen={({ id }) => setOpen({ character: id })}
          />
          <h3>Sessions</h3>
          <button onClick={() => setOpen("sessions")}>Open session notes</button>
        </>
      ) : (
        <SessionNotes campaign={campaign} onClose={() => setOpen(null)} onOpenCharacter={(id) => setOpen({ character: id })} />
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
