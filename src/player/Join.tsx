import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import type { Campaign, RegisterEntry } from "../shared/types.js";
import { messageOf } from "../web/api.js";
import { AccountForm } from "../web/SignIn.js";
import { bring, bringNew, fetchCharacter, greet, knownServers, listCampaigns, listThere, readAddress, signIn, useInvite } from "./campaigns.js";
import type { Character } from "./files.js";

type Step =
  | { kind: "address" }
  | { kind: "account"; address: string; invite: string | null; title: string }
  | { kind: "confirm"; address: string; invite: string; title: string; username: string }
  | { kind: "campaigns"; address: string; campaigns: Campaign[] }
  | { kind: "character"; address: string; campaign: Campaign; there: RegisterEntry[] };

interface Props {
  characters: Character[];
  /** Gets the folder of the character that is in the campaign now. */
  onJoined: (folder: string) => void;
  onCancel: () => void;
}

/** From an invite link, or the address of a server, to a character in a campaign. */
export function Join({ characters, onJoined, onCancel }: Props) {
  const [step, setStep] = useState<Step>({ kind: "address" });
  const [servers, setServers] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hasAccount, setHasAccount] = useState(false);
  useEffect(() => void knownServers().then(setServers, () => {}), []);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (problem) {
      setError(messageOf(problem));
    }
    setBusy(false);
  }

  const chooseCharacter = async (address: string, campaign: Campaign) =>
    setStep({ kind: "character", address, campaign, there: await listThere(address, campaign.id, characters) });

  async function chooseCampaign(address: string, wanted?: string) {
    const campaigns = await listCampaigns(address);
    const found = campaigns.find(({ id }) => id === wanted);
    if (found) return chooseCharacter(address, found);
    if (campaigns.length === 0) throw new Error("You are a player in no campaign there. Ask your DM for an invite link.");
    setStep({ kind: "campaigns", address, campaigns });
  }

  const start = (input: string) =>
    run(async () => {
      const { address, invite } = readAddress(input);
      const { username, link } = await greet(address, invite);
      const title = link?.kind === "invite" ? link.campaign : new URL(address).host;
      if (username === null) setStep({ kind: "account", address, invite, title });
      else if (invite) setStep({ kind: "confirm", address, invite, title, username });
      else await chooseCampaign(address);
    });

  let content: ReactNode;
  if (step.kind === "address") {
    content = (
      <>
        <form className="account-form" onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void start(text);
        }}>
          <label>
            Invite link from your DM
            <input required autoCapitalize="none" autoComplete="off" spellCheck={false} inputMode="url" value={text} onChange={(event) => setText(event.target.value)} />
            <small>Already in a campaign? The address of the server is enough.</small>
          </label>
          <button disabled={busy}>{busy ? "Connecting…" : "Continue"}</button>
        </form>
        {servers.length > 0 && (
          <>
            <h3>Servers you know</h3>
            <ul>
              {servers.map((address) => <li key={address}><button type="button" disabled={busy} onClick={() => start(address)}>{new URL(address).host}</button></li>)}
            </ul>
          </>
        )}
        <p className="quiet">Turn on Tailscale first if your DM's server uses it. Your browser may ask whether the app may reach devices on your local network. That is the server, so allow it.</p>
      </>
    );
  } else if (step.kind === "account") {
    const { address, invite, title } = step;
    const isNew = invite !== null && !hasAccount;
    content = (
      <>
        <AccountForm
          key={String(isNew)}
          title={invite ? `Join ${title}` : `Sign in to ${title}`}
          button={isNew ? "Create account and join" : invite ? "Sign in and join" : "Sign in"}
          askName
          isNew={isNew}
          onSubmit={async (username, password) => {
            if (!isNew) await signIn(address, username, password);
            await chooseCampaign(address, invite ? await useInvite(address, invite, isNew ? { username, password } : undefined) : undefined);
          }}
        />
        {invite && <p><button type="button" onClick={() => setHasAccount(!hasAccount)}>{hasAccount ? "Create a new account" : "I already have an account there"}</button></p>}
      </>
    );
  } else if (step.kind === "confirm") {
    const { address, invite, title, username } = step;
    content = (
      <>
        <h2>Join {title}</h2>
        <button type="button" disabled={busy} onClick={() => run(async () => chooseCampaign(address, await useInvite(address, invite)))}>Join as {username}</button>
      </>
    );
  } else if (step.kind === "campaigns") {
    const { address, campaigns } = step;
    content = (
      <>
        <h2>Which campaign?</h2>
        <ul>
          {campaigns.map((campaign) => <li key={campaign.id}><button type="button" disabled={busy} onClick={() => run(() => chooseCharacter(address, campaign))}>{campaign.name}</button></li>)}
        </ul>
      </>
    );
  } else {
    const { address, campaign, there } = step;
    const free = characters.filter(({ link }) => link === null);
    const enter = (task: () => Promise<string>) => run(async () => onJoined(await task()));
    content = (
      <>
        <h2>Who do you play in {campaign.name}?</h2>
        <p>Your DM can read and change the whole sheet. The other players see the name, the main picture and the text under “Character register”. Your own notes stay on this device.</p>
        {there.length > 0 && (
          <>
            <h3>Already in the campaign</h3>
            <ul>{there.map((entry) => <li key={entry.id}><button type="button" disabled={busy} onClick={() => enter(() => fetchCharacter(entry, { address, campaign }))}>{entry.name}</button></li>)}</ul>
          </>
        )}
        {free.length > 0 && (
          <>
            <h3>From this device</h3>
            <ul>{free.map((character) => <li key={character.folder}><button type="button" disabled={busy} onClick={() => enter(() => bring(character, { address, campaign }))}>{character.name}</button></li>)}</ul>
          </>
        )}
        <h3>Someone new</h3>
        <form onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (text.trim()) void enter(() => bringNew(text.trim(), { address, campaign }));
        }}>
          <NameField value={text} onChange={setText} />
          <button disabled={busy}>Create</button>
        </form>
      </>
    );
  }

  return (
    <main>
      <h1>Join a campaign</h1>
      {error && <p role="alert" className="error">{error}</p>}
      {content}
      <p><button type="button" onClick={onCancel}>All characters</button></p>
    </main>
  );
}

/** Starts empty, because the same text held the link before. */
function NameField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  useEffect(() => onChange(""), []);
  return <input aria-label="Name of the new character" placeholder="Name" value={value} onChange={(event) => onChange(event.target.value)} />;
}
