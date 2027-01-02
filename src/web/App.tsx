import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Campaign, Entry, Theme } from "../shared/types.js";
import { api, messageOf } from "./api.js";
import { Players } from "./Members.js";
import { PlayerView } from "./PlayerView.js";
import { AddForm, Register } from "./Register.js";
import { LinkPage, SignInPage, useLinkToken } from "./SignIn.js";
import { showTheme, ThemePicker } from "./theme.js";
import { type Open, Workspace } from "./Workspace.js";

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
  const [open, setOpen] = useState<Open | null>(null);
  const [members, setMembers] = useState<string[]>([]);
  const started = useRef(false);

  /** Someone who only plays in one campaign starts right in it. */
  async function load() {
    const found = await api.listCampaigns();
    const [only] = found;
    if (!started.current && found.length === 1 && only?.role === "player") setCampaign(only);
    started.current = true;
    return found;
  }

  if (campaign?.role === "player") return <PlayerView key={campaign.id} campaign={campaign} onClose={() => setCampaign(null)} />;

  if (campaign !== null && open !== null) return <Workspace campaign={campaign} start={open} onClose={() => setOpen(null)} />;

  return (
    <main>
      <h1>Evenguard</h1>
      {account}
      {campaign === null ? (
        <EntryList
          key="campaigns"
          title="Campaigns"
          add="New campaign"
          load={load}
          create={(id, name) => api.createCampaign(id, name)}
          onOpen={setCampaign}
          extra={({ role }) => <span className="quiet"> {role === "dm" ? "You are the DM" : "You are a player"}</span>}
        />
      ) : (
        <>
          <button onClick={() => setCampaign(null)}>Back to campaigns</button>
          <h2>{campaign.name}</h2>
          <Register
            campaign={campaign.id}
            isDm
            usernames={[username, ...members]}
            onOpen={(id) => setOpen({ character: id, notes: null })}
          />
          <h3>Sessions</h3>
          <button onClick={() => setOpen({ character: null, notes: "sessions" })}>Open session notes</button>
          <h3>DM notes</h3>
          <p className="quiet">Only you can see these.</p>
          <button onClick={() => setOpen({ character: null, notes: "dm-notes" })}>Open DM notes</button>
          <Players campaign={campaign.id} onChange={setMembers} />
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
  const [error, setError] = useState("");

  const refresh = () => load().then(setEntries, (problem) => setError(messageOf(problem)));
  useEffect(() => void refresh(), []);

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
      <AddForm label={add} create={create} onAdded={refresh} />
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}
