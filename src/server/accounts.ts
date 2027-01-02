import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { type Fields, isId, isTheme, type Link, type LinkInfo, MIN_PASSWORD_LENGTH, type Theme } from "../shared/types.js";
import { hasCode, MarkdownFiles, StorageError } from "./files.js";
import { nameIn } from "./storage.js";

const DAY = 24 * 60 * 60 * 1000;
export const SIGN_IN_DAYS = 30;
const INVITE_DAYS = 7;
const RESET_DAYS = 1;
const MAX_SIGN_INS = 20;

const MAX_FAILURES = 10;
const FAILURE_WINDOW = 15 * 60 * 1000;

const MAX_USERNAME_LENGTH = 40;
const MAX_PASSWORD_LENGTH = 200;

interface Secret {
  hash: string;
  expires: string;
}

interface Account {
  username: string;
  passwordHash: string;
  signIns: Secret[];
  reset: Secret | null;
  theme: Theme | null;
}

/**
 * Keeps the accounts, away from the campaigns:
 *
 *   <root>/<username>.md
 *   <root>/invites/<hash of the token>.md
 *
 * Passwords and tokens are stored only as hashes.
 */
export class Accounts extends MarkdownFiles {
  private readonly root: string;
  private readonly invites: string;
  private setupToken: string | null = null;
  private readonly failures = new Map<string, { count: number; until: number }>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(
    root: string,
    private readonly now: () => number = Date.now,
  ) {
    super(0o600);
    this.root = path.resolve(root);
    this.invites = path.join(this.root, "invites");
  }

  async isEmpty(): Promise<boolean> {
    try {
      return !(await readdir(this.root)).some((name) => name.endsWith(".md") && isId(name.slice(0, -3)));
    } catch (error) {
      if (hasCode(error, "ENOENT")) return true;
      throw error;
    }
  }

  /** The token for creating the first account. It is only ever shown on the server's own screen. */
  createSetupToken(): string {
    return (this.setupToken ??= `setup.${newSecret()}`);
  }

  /** Answers with a new sign-in token. */
  async signIn(name: string, password: string): Promise<string> {
    const username = name.trim().toLowerCase();
    this.countAttempt(username);
    const account = await this.find(username);
    // An unknown name takes as long as a wrong password, so the time does not tell them apart.
    const matches = await checkPassword(password, account?.passwordHash ?? UNKNOWN_ACCOUNT);
    if (!account || !matches) throw new StorageError(401, "The username or password is wrong.");
    this.failures.delete(username);
    return this.exclusive(() => this.addSignIn(username));
  }

  /** Answers with the username that a sign-in token belongs to. */
  async whoIs(token: string | undefined): Promise<string | null> {
    const [username = "", secret = ""] = (token ?? "").split(".");
    const account = await this.find(username);
    return account?.signIns.some((signIn) => this.isValid(signIn, secret)) ? username : null;
  }

  async themeOf(username: string): Promise<Theme | null> {
    return (await this.find(username))?.theme ?? null;
  }

  setTheme(username: string, theme: Theme | null): Promise<void> {
    return this.exclusive(async () => {
      const account = await this.find(username);
      if (account) await this.save({ ...account, theme });
    });
  }

  signOut(token: string): Promise<void> {
    const [username = "", secret = ""] = token.split(".");
    return this.exclusive(async () => {
      const account = await this.find(username);
      if (!account) return;
      await this.save({ ...account, signIns: account.signIns.filter((signIn) => !this.isValid(signIn, secret)) });
    });
  }

  async createInvite(campaign: string): Promise<Link> {
    const secret = newSecret();
    const expires = this.inDays(INVITE_DAYS);
    await mkdir(this.invites, { recursive: true, mode: 0o700 });
    await this.removeOldInvites();
    const id = hashOf(secret);
    await this.write(id, this.inviteFile(id), { fields: { type: "invite", format: 1, campaign, expires }, body: "", version: null });
    return { token: `invite.${secret}`, expires };
  }

  /** Replaces an earlier reset link of the same account. */
  createReset(username: string): Promise<Link> {
    return this.exclusive(async () => {
      const account = await this.find(username);
      if (!account) throw new StorageError(404, `There is no account "${username}".`);
      const secret = newSecret();
      const expires = this.inDays(RESET_DAYS);
      await this.save({ ...account, reset: { hash: hashOf(secret), expires } });
      return { token: `reset.${username}.${secret}`, expires };
    });
  }

  /** Says what a link is for. In an invite, the campaign is its id. */
  async describe(token: string): Promise<LinkInfo> {
    const [kind, first = "", second = ""] = token.split(".");
    if (kind === "setup" && this.setupToken && sameHash(hashOf(token), hashOf(this.setupToken)) && (await this.isEmpty())) {
      return { kind };
    }
    if (kind === "invite") {
      const id = hashOf(first);
      const invite = await this.fieldsOf(id, this.inviteFile(id));
      const campaign = nameIn(invite?.campaign);
      if (invite && campaign && this.isValid({ hash: id, expires: String(invite.expires) }, first)) return { kind, campaign };
    }
    if (kind === "reset") {
      const account = await this.find(first);
      if (account?.reset && this.isValid(account.reset, second)) return { kind, username: first };
    }
    throw new StorageError(410, "This link has expired or was already used. Ask for a new one.");
  }

  /**
   * Uses a setup or invite link up. `username` is an existing account, or a new one when there is a password.
   * `then` runs before the link is spent, so a link still works when joining fails.
   */
  useToJoin(
    token: string,
    username: string,
    password: string | null,
    then: (link: LinkInfo) => Promise<void>,
  ): Promise<string | null> {
    return this.exclusive(async () => {
      const link = await this.describe(token);
      if (link.kind === "reset") throw new StorageError(400, "This link is for a new password.");
      if (password !== null) await this.create(username, password);
      try {
        await then(link);
      } catch (error) {
        if (password !== null) await rm(this.accountFile(username), { force: true });
        throw error;
      }
      if (link.kind === "setup") this.setupToken = null;
      else await rm(this.inviteFile(hashOf(token.split(".")[1] ?? "")), { force: true });
      return password === null ? null : this.addSignIn(username);
    });
  }

  /** Sets a new password with a reset link and signs the account out everywhere else. */
  useToReset(token: string, password: string): Promise<string> {
    return this.exclusive(async () => {
      const link = await this.describe(token);
      if (link.kind !== "reset") throw new StorageError(400, "This link is not for a new password.");
      const account = await this.find(link.username);
      if (!account) throw new StorageError(404, "There is no such account.");
      await this.save({ ...account, passwordHash: await hashPassword(password), signIns: [], reset: null });
      this.failures.delete(link.username);
      return this.addSignIn(link.username);
    });
  }

  private async create(username: string, password: string): Promise<void> {
    if (!isId(username) || username.length > MAX_USERNAME_LENGTH) {
      throw new StorageError(400, `Usernames may only use lowercase letters, numbers and single dashes, up to ${MAX_USERNAME_LENGTH} characters.`);
    }
    const passwordHash = await hashPassword(password);
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    if ((await this.readText(this.accountFile(username))) !== null) {
      throw new StorageError(409, `The username "${username}" is taken.`);
    }
    await this.write(username, this.accountFile(username), {
      fields: { type: "account", format: 1, passwordHash, signIns: [], reset: null },
      body: "",
      version: null,
    });
  }

  private async addSignIn(username: string): Promise<string> {
    const account = await this.find(username);
    if (!account) throw new StorageError(401, "The username or password is wrong.");
    const secret = newSecret();
    const valid = account.signIns.filter(({ expires }) => Date.parse(expires) > this.now());
    const signIns = [...valid, { hash: hashOf(secret), expires: this.inDays(SIGN_IN_DAYS) }].slice(-MAX_SIGN_INS);
    await this.save({ ...account, signIns });
    return `${username}.${secret}`;
  }

  private async find(username: string): Promise<Account | null> {
    if (!isId(username)) return null;
    const fields = await this.fieldsOf(username, this.accountFile(username));
    if (!fields || typeof fields.passwordHash !== "string") return null;
    return {
      username,
      passwordHash: fields.passwordHash,
      signIns: Array.isArray(fields.signIns) ? fields.signIns.filter(isSecret) : [],
      reset: isSecret(fields.reset) ? fields.reset : null,
      theme: isTheme(fields.theme) ? fields.theme : null,
    };
  }

  private async save({ username, ...changes }: Account): Promise<void> {
    const file = this.accountFile(username);
    const { fields, body, version } = await this.read(username, file);
    await this.write(username, file, { fields: { ...fields, ...changes }, body, version });
  }

  private async fieldsOf(id: string, file: string): Promise<Fields | null> {
    try {
      return (await this.read(id, file)).fields;
    } catch (error) {
      if (error instanceof StorageError && error.statusCode === 404) return null;
      throw error;
    }
  }

  private async removeOldInvites(): Promise<void> {
    for (const name of await readdir(this.invites)) {
      const id = name.slice(0, -3);
      if (!name.endsWith(".md") || !isId(id)) continue;
      const invite = await this.fieldsOf(id, this.inviteFile(id)).catch(() => null);
      if (invite && !(Date.parse(String(invite.expires)) > this.now())) await rm(this.inviteFile(id), { force: true });
    }
  }

  /** Slows down guessing. It counts before the password is checked, so many tries at once do not slip through. */
  private countAttempt(username: string): void {
    const now = this.now();
    for (const [name, { until }] of this.failures) if (until <= now) this.failures.delete(name);
    const failure = this.failures.get(username) ?? { count: 0, until: now + FAILURE_WINDOW };
    if (failure.count >= MAX_FAILURES) throw new StorageError(429, "Too many tries. Wait 15 minutes, then try again.");
    this.failures.set(username, { ...failure, count: failure.count + 1 });
  }

  private isValid({ hash, expires }: Secret, secret: string): boolean {
    return Date.parse(expires) > this.now() && sameHash(hash, hashOf(secret));
  }

  private inDays = (days: number) => new Date(this.now() + days * DAY).toISOString();
  private accountFile = (username: string) => path.join(this.root, `${username}.md`);
  private inviteFile = (id: string) => path.join(this.invites, `${id}.md`);

  /** Runs changes one after another, so a link can never be used twice at once. */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.last.then(task, task);
    this.last = result.catch(() => {});
    return result;
  }
}

const isSecret = (value: unknown): value is Secret =>
  typeof value === "object" && value !== null && "hash" in value && typeof value.hash === "string" &&
  "expires" in value && typeof value.expires === "string";

const newSecret = () => randomBytes(32).toString("base64url");
const hashOf = (secret: string) => createHash("sha256").update(secret).digest("hex");

function sameHash(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

// One of the settings that OWASP recommends for scrypt. It takes 32 MB of memory for each check.
const COST = { N: 2 ** 15, r: 8, p: 3 };

async function hashPassword(password: string): Promise<string> {
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new StorageError(400, `Use a password with ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
  }
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

const UNKNOWN_ACCOUNT = ["scrypt", COST.N, COST.r, COST.p, "", ""].join("$");

async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [, N, r, p, salt = "", key = ""] = stored.split("$");
  const wanted = Buffer.from(key, "base64url");
  const found = await derive(password.slice(0, MAX_PASSWORD_LENGTH + 1), Buffer.from(salt, "base64url"), { N: Number(N), r: Number(r), p: Number(p) });
  return wanted.length === found.length && timingSafeEqual(wanted, found);
}

function derive(password: string, salt: Buffer, cost: typeof COST): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 32, { ...cost, maxmem: 64 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key))),
  );
}
