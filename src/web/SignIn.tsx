import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { type LinkInfo, MIN_PASSWORD_LENGTH } from "../shared/types.js";
import { api, messageOf } from "./api.js";

const PREFIX = "#link=";

/** A one-time link carries its token after the #, which browsers never send to a server. */
export const addressOf = (token: string) => `${location.origin}${location.pathname}${PREFIX}${token}`;

/** Takes the token out of the address, so it does not stay in the browser's history. */
export function useLinkToken(): [token: string | null, close: () => void] {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    const take = () => {
      if (!location.hash.startsWith(PREFIX)) return;
      setToken(location.hash.slice(PREFIX.length));
      history.replaceState(null, "", location.pathname);
    };
    take();
    window.addEventListener("hashchange", take);
    return () => window.removeEventListener("hashchange", take);
  }, []);
  return [token, () => setToken(null)];
}

export function SignInPage({ needsSetup, onSignedIn }: { needsSetup: boolean; onSignedIn: () => void }) {
  if (needsSetup) {
    return (
      <main>
        <h1>Evenguard</h1>
        <h2>Create the first account</h2>
        <p>Nobody has an account here yet. Open the link that the server showed when it started.</p>
      </main>
    );
  }
  return (
    <main>
      <h1>Evenguard</h1>
      <SignInForm onSignedIn={onSignedIn} />
      <p className="quiet">No account, or a forgotten password? Ask your DM for a link.</p>
    </main>
  );
}

function SignInForm({ onSignedIn }: { onSignedIn: () => void }) {
  return (
    <AccountForm title="Sign in" button="Sign in" askName onSubmit={(username, password) => api.signIn(username, password).then(onSignedIn)} />
  );
}

interface LinkProps {
  token: string;
  username: string | null;
  onSignedIn: () => void;
  onDone: () => void;
}

/** The page behind a one-time link: a first account, an invite or a new password. */
export function LinkPage({ token, username, onSignedIn, onDone }: LinkProps) {
  const [link, setLink] = useState<LinkInfo | null>(null);
  const [error, setError] = useState("");
  const [hasAccount, setHasAccount] = useState(false);

  useEffect(() => {
    api.checkLink(token).then(setLink, (problem) => setError(messageOf(problem)));
  }, [token]);

  const createAccount = (name: string, password: string) => api.useLink(token, { username: name, password }).then(onDone);

  let content: ReactNode = <p role="status">Checking the link…</p>;
  if (link?.kind === "setup") {
    content = <AccountForm title="Create the first account" button="Create account" askName isNew onSubmit={createAccount} />;
  } else if (link?.kind === "reset") {
    content = (
      <AccountForm
        title={`New password for ${link.username}`}
        button="Save password"
        isNew
        username={link.username}
        onSubmit={(_, password) => api.useLink(token, { password }).then(onDone)}
      />
    );
  } else if (link?.kind === "invite" && username !== null) {
    content = (
      <>
        <h2>Join {link.campaign}</h2>
        <p>You are signed in as {username}.</p>
        <button onClick={() => api.useLink(token).then(onDone, (problem) => setError(messageOf(problem)))}>Join as {username}</button>
      </>
    );
  } else if (link?.kind === "invite") {
    content = (
      <>
        <h2>You are invited to {link.campaign}</h2>
        {hasAccount ? (
          <SignInForm onSignedIn={onSignedIn} />
        ) : (
          <AccountForm title="Create your account" button="Create account and join" askName isNew onSubmit={createAccount} />
        )}
        <p>
          <button onClick={() => setHasAccount(!hasAccount)}>{hasAccount ? "Create a new account" : "I already have an account"}</button>
        </p>
      </>
    );
  }

  return (
    <main>
      <h1>Evenguard</h1>
      {error && <p role="alert" className="error">{error}</p>}
      {(link || !error) && content}
      <p><button onClick={onDone}>Go to the start page</button></p>
    </main>
  );
}

interface FormProps {
  title: string;
  button: string;
  askName?: boolean;
  /** A password that is being chosen, not entered again. */
  isNew?: boolean;
  /** Tells password managers whose password this is when the name is not asked. */
  username?: string;
  onSubmit: (username: string, password: string) => Promise<unknown>;
}

export function AccountForm({ title, button, askName, isNew, username = "", onSubmit }: FormProps) {
  const [name, setName] = useState(username);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit(name, password);
    } catch (problem) {
      setError(messageOf(problem));
    }
    setBusy(false);
  }

  return (
    <form className="account-form" onSubmit={submit}>
      <h2>{title}</h2>
      <label hidden={!askName}>
        Username
        <input autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
        {isNew && askName && <small>Lowercase letters, numbers and dashes.</small>}
      </label>
      <label>
        Password
        <input
          type="password"
          autoComplete={isNew ? "new-password" : "current-password"}
          required
          minLength={isNew ? MIN_PASSWORD_LENGTH : undefined}
          maxLength={200}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {isNew && <small>At least {MIN_PASSWORD_LENGTH} characters.</small>}
      </label>
      <button disabled={busy}>{button}</button>
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  );
}
