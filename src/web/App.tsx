import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import type { Campaign, Entry, Theme } from "../shared/types.js";
import { api, messageOf, toId } from "./api.js";
import { CharacterSheet } from "./character/CharacterSheet.js";
import { Owner, Players } from "./Members.js";
import { SessionNotes } from "./SessionNotes.js";
import { LinkPage, SignInPage, useLinkToken } from "./SignIn.js";
import { showTheme, ThemePicker } from "./theme.js";

export function App() {
  /** Undefined while loading, null when nobody is signed in. */
  const [username, setUsername] = useState<string | null>();
  const [theme, setTheme] = useState<Theme | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [error, setError] = useState("");
  const [link, closeLink] = useLinkToken();

  const refresh = () =>
    api.me().then(
      (me) => {
        setUsername(me.username);
        setTheme(me.theme);
        // The sign-in page keeps the theme that was last used on this device.
        if (me.username !== null) showTheme(me.theme);
        setNeedsSetup(me.needsSetup);
        setError("");
      },
      (problem) => setError(messageOf(problem)),
    );
  useEffect(() => void refresh(), []);

  async function chooseTheme(next: Theme | null) {
    setTheme(next);
    showTheme(next);
    try {
      await api.setTheme(next);
      setError("");
    } catch (problem) {
      setTheme(theme);
      showTheme(theme);
      setError(messageOf(problem));
    }
  }

  async function signOut() {
    try {
      await api.signOut();
      await refresh();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  if (username === undefined) {
    return <main>{error ? <p role="alert" className="error">{error}</p> : <p role="status">Loading…</p>}</main>;
  }
  if (link) {
    return <LinkPage key={link} token={link} username={username} onSignedIn={refresh} onDone={() => refresh().then(closeLink)} />;
  }
  if (username === null) return <SignInPage needsSetup={needsSetup} onSignedIn={refresh} />;
  return (
    <Campaigns
      key={username}
      username={username}
      account={
        <p className="account">
          <ThemePicker theme={theme} onChange={chooseTheme} />
          Signed in as {username} <button onClick={signOut}>Sign out</button>
          {error && <span role="alert" className="error"> {error}</span>}
        </p>
      }
    />
  );
}

function Campaigns({ username, account }: { username: string; account: ReactNode }) {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [open, setOpen] = useState<{ character: string } | "sessions" | "dm-notes" | null>(null);
  const [members, setMembers] = useState<string[]>([]);

  if (campaign !== null && open !== null && typeof open === "object") {
    return <CharacterSheet key={open.character} campaign={campaign.id} id={open.character} onClose={() => setOpen(null)} />;
  }
  if (campaign !== null && (open === "sessions" || open === "dm-notes")) {
    return (
      <main>
        <h1>Evenguard</h1>
        <SessionNotes
          kind={open}
          campaign={campaign}
          onClose={() => setOpen(null)}
          onOpenCharacter={(id) => setOpen({ character: id })}
        />
      </main>
    );
  }

  const isDm = campaign?.role === "dm";
  return (
    <main>
      <h1>Evenguard</h1>
      {account}
      {campaign === null ? (
        <EntryList
          key="campaigns"
          title="Campaigns"
          add="New campaign"
          load={api.listCampaigns}
          create={(id, name) => api.createCampaign(id, name)}
          onOpen={setCampaign}
          extra={({ role }) => <span className="quiet"> {role === "dm" ? "You are the DM" : "You are a player"}</span>}
        />
      ) : (
        <>
          <button onClick={() => setCampaign(null)}>Back to campaigns</button>
          <h2>{campaign.name}</h2>
          <EntryList
            key="characters"
            title={isDm ? "Characters" : "Your characters"}
            add="New character"
            load={() => api.listFiles(campaign.id, "characters")}
            create={(id, name) => api.saveFile(campaign.id, "characters", id, { fields: { name }, body: "", version: null })}
            onOpen={({ id }) => setOpen({ character: id })}
            extra={isDm ? (character) => <Owner campaign={campaign.id} character={character} usernames={[username, ...members]} /> : undefined}
          />
          <h3>Sessions</h3>
          <button onClick={() => setOpen("sessions")}>Open session notes</button>
          {isDm && (
            <>
              <h3>DM notes</h3>
              <p className="quiet">Only you can see these.</p>
              <button onClick={() => setOpen("dm-notes")}>Open DM notes</button>
              <Players campaign={campaign.id} onChange={setMembers} />
            </>
          )}
        </>
      )}
    </main>
  );
}

interface EntryListProps<T extends Entry> {
  title: string;
  add: string;
  load: () => Promise<T[]>;
  create: (id: string, name: string) => Promise<unknown>;
  onOpen: (entry: T) => void;
  extra?: (entry: T) => ReactNode;
}

function EntryList<T extends Entry>({ title, add, load, create, onOpen, extra }: EntryListProps<T>) {
  const [entries, setEntries] = useState<T[] | null>(null);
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
            {extra?.(entry)}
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
