import { useEffect, useState } from "react";
import type { Entry, Link, Members } from "../shared/types.js";
import { api, messageOf } from "./api.js";
import { addressOf } from "./SignIn.js";

/** The DM's list of players, with invites and new passwords. */
export function Players({ campaign, onChange }: { campaign: string; onChange: (usernames: string[]) => void }) {
  const [members, setMembers] = useState<Members | null>(null);
  const [link, setLink] = useState<(Link & { title: string }) | null>(null);
  const [error, setError] = useState("");

  async function run(task: () => Promise<unknown>) {
    setError("");
    try {
      await task();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }
  const refresh = () =>
    run(async () => {
      const found = await api.listMembers(campaign);
      setMembers(found);
      onChange(found.players.map(({ username }) => username));
    });
  useEffect(() => void refresh(), [campaign]);

  return (
    <section>
      <h3>Players</h3>
      {members?.players.length === 0 && <p className="quiet">Nobody has joined yet.</p>}
      <ul>
        {members?.players.map((player) => (
          <Player
            key={player.username}
            {...player}
            onReset={() => run(async () => setLink({ ...(await api.createReset(campaign, player.username)), title: `New password for ${player.username}` }))}
            onRemove={() => run(async () => {
              await api.removePlayer(campaign, player.username);
              await refresh();
            })}
          />
        ))}
      </ul>
      <button onClick={() => run(async () => setLink({ ...(await api.createInvite(campaign)), title: "Invite for one player" }))}>
        Create invite link
      </button>
      {link && <LinkBox key={link.token} {...link} />}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
  );
}

interface PlayerProps {
  username: string;
  canReset: boolean;
  onReset: () => void;
  onRemove: () => void;
}

function Player({ username, canReset, onReset, onRemove }: PlayerProps) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <li>
        Remove {username} from this campaign? Their characters stay.{" "}
        <button onClick={onRemove}>Remove {username}</button> <button onClick={() => setAsking(false)}>Cancel</button>
      </li>
    );
  }
  return (
    <li>
      {username} {canReset && <button onClick={onReset}>New password link</button>}{" "}
      <button onClick={() => setAsking(true)}>Remove</button>
    </li>
  );
}

function LinkBox({ title, token, expires }: Link & { title: string }) {
  const [copied, setCopied] = useState(false);
  const address = addressOf(token);
  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return (
    <div className="link-box">
      <label>
        {title}
        <input readOnly value={address} onFocus={(event) => event.target.select()} />
      </label>
      <button onClick={() => navigator.clipboard?.writeText(address).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button>
      <p className="quiet">
        It works once, until {new Date(expires).toLocaleString()}. Send it only to the person it is for.
        {isLocal && " It starts with this computer's own address. Open the app at the address your players use before you make a link for them."}
      </p>
    </div>
  );
}

/** Lets the DM choose who plays a character. */
export function Owner({ campaign, character, usernames }: { campaign: string; character: Entry; usernames: string[] }) {
  const [owner, setOwner] = useState(String(character.fields.owner ?? ""));
  const [error, setError] = useState("");

  async function change(next: string) {
    setError("");
    try {
      const { fields, body, version } = await api.readFile(campaign, "characters", character.id);
      const { owner: _, ...rest } = fields;
      await api.saveFile(campaign, "characters", character.id, { fields: next ? { ...fields, owner: next } : rest, body, version });
      setOwner(next);
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  if (character.error) return null;
  return (
    <label className="owner">
      {" "}Played by{" "}
      <select value={owner} onChange={(event) => void change(event.target.value)}>
        <option value="">Nobody</option>
        {[...new Set([...usernames, ...(owner ? [owner] : [])])].map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
      {error && <span role="alert" className="error"> {error}</span>}
    </label>
  );
}
