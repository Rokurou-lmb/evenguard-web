import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Client, PASSWORD, startServer } from "./server.js";

let base: string;
let server: Awaited<ReturnType<typeof startServer>>;
let dana: Client; // the DM
let pip: Client; // a player
let quinn: Client; // another player

const demo = "/api/campaigns/demo";
const get = async (client: Client, url: string) => (await client.inject(url)).statusCode;
const post = (client: Client, url: string, payload?: object) => client.inject({ method: "POST", url, payload });
const put = (client: Client, url: string, payload: object) => client.inject({ method: "PUT", url, payload });
const create = (client: Client, url: string, fields: object = {}, body = "") => put(client, url, { fields, body, version: null });
const ids = async (client: Client, url: string) => (await client.inject(url)).json().map(({ id }: { id: string }) => id);
const signIn = (username: string, password: string, client = server.browser()) => post(client, "/api/sign-in", { username, password });

beforeEach(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), "evenguard-"));
  server = await startServer(base);
  dana = await server.setUp("dana");
  await post(dana, "/api/campaigns", { id: "demo", name: "Demo" });
  pip = await server.invite(dana, "demo", "pip");
  quinn = await server.invite(dana, "demo", "quinn");
});

afterEach(async () => {
  await server.close();
  await rm(base, { recursive: true, force: true });
});

test("without signing in, nothing can be read or changed", async () => {
  const stranger = server.browser();
  for (const url of ["/api/campaigns", `${demo}/characters`, `${demo}/sessions/001`, `${demo}/dm-notes`, `${demo}/members`]) {
    expect(await get(stranger, url)).toBe(401);
  }
  expect((await create(stranger, `${demo}/sessions/001`)).statusCode).toBe(401);
  expect((await post(stranger, "/api/campaigns", { id: "x", name: "x" })).statusCode).toBe(401);
  expect((await post(stranger, `${demo}/invites`)).statusCode).toBe(401);
});

test("a player sees and changes only their own characters", async () => {
  await create(pip, `${demo}/characters/mira`, { name: "Mira" }, "secret past");
  expect(await ids(pip, `${demo}/characters`)).toEqual(["mira"]);
  expect(await ids(quinn, `${demo}/characters`)).toEqual([]);
  expect(await ids(quinn, `${demo}/characters?q=secret`)).toEqual([]);
  expect(await ids(dana, `${demo}/characters?q=secret`)).toEqual(["mira"]);

  const { version, fields } = (await pip.inject(`${demo}/characters/mira`)).json();
  expect(fields.owner).toBe("pip");
  expect(await get(quinn, `${demo}/characters/mira`)).toBe(404);
  expect((await put(quinn, `${demo}/characters/mira`, { fields, body: "taken", version })).statusCode).toBe(404);
  expect((await create(quinn, `${demo}/characters/mira`)).statusCode).toBe(409);
  expect((await dana.inject(`${demo}/characters/mira`)).json().body).toBe("secret past");
});

test("a player cannot give a character away, and the DM can", async () => {
  await create(pip, `${demo}/characters/mira`, { name: "Mira", owner: "quinn" });
  let file = (await pip.inject(`${demo}/characters/mira`)).json();
  await put(pip, `${demo}/characters/mira`, { ...file, fields: { name: "Mira", owner: "quinn" } });
  expect(await ids(quinn, `${demo}/characters`)).toEqual([]);

  file = (await dana.inject(`${demo}/characters/mira`)).json();
  await put(dana, `${demo}/characters/mira`, { ...file, fields: { ...file.fields, owner: "quinn" } });
  expect(await ids(quinn, `${demo}/characters`)).toEqual(["mira"]);
  expect(await get(pip, `${demo}/characters/mira`)).toBe(404);
});

test("a broken character shows only for the DM", async () => {
  await create(pip, `${demo}/characters/mira`);
  await writeFile(path.join(base, "data/demo/characters/mira.md"), "---\nowner: pip\nsecret: [\n---\n");
  expect(await ids(dana, `${demo}/characters`)).toEqual(["mira"]);
  expect(await ids(quinn, `${demo}/characters`)).toEqual([]);
  expect(await get(quinn, `${demo}/characters/mira`)).toBe(404);
});

test("everyone writes the session notes, and only the DM has DM notes", async () => {
  expect((await create(pip, `${demo}/sessions/001`, {}, "one")).statusCode).toBe(200);
  const { version } = (await quinn.inject(`${demo}/sessions/001`)).json();
  expect((await put(quinn, `${demo}/sessions/001`, { fields: {}, body: "two", version })).statusCode).toBe(200);

  expect((await create(dana, `${demo}/dm-notes/traitor`, {}, "It is the ferryman.")).statusCode).toBe(200);
  for (const url of ["dm-notes", "dm-notes?q=ferryman", "dm-notes/traitor", "members"]) {
    expect(await get(dana, `${demo}/${url}`)).toBe(200);
    expect(await get(pip, `${demo}/${url}`)).toBe(403);
  }
  expect((await create(pip, `${demo}/dm-notes/mine`)).statusCode).toBe(403);
  expect((await post(pip, `${demo}/invites`)).statusCode).toBe(403);
  expect((await post(pip, `${demo}/members/quinn/reset`)).statusCode).toBe(403);
  expect((await pip.inject({ method: "DELETE", url: `${demo}/members/quinn` })).statusCode).toBe(403);
});

test("players get only the name of a campaign, not the rest of campaign.md", async () => {
  await writeFile(path.join(base, "data/demo/campaign.md"), "---\nname: Demo\ndm: dana\nplayers: [pip]\nvillain: the ferryman\n---\n");
  expect((await pip.inject("/api/campaigns")).json()).toEqual([{ id: "demo", name: "Demo", fields: {}, role: "player" }]);
  expect((await dana.inject("/api/campaigns")).json()[0].fields.villain).toBe("the ferryman");
});

test("a campaign stays hidden from people outside it", async () => {
  await post(pip, "/api/campaigns", { id: "other", name: "Other" });
  expect(await ids(dana, "/api/campaigns")).toEqual(["demo"]);
  expect(await ids(pip, "/api/campaigns")).toEqual(["demo", "other"]);
  expect((await dana.inject("/api/campaigns/other/sessions")).body).toBe(
    (await dana.inject("/api/campaigns/nowhere/sessions")).body.replaceAll("nowhere", "other"),
  );

  await dana.inject({ method: "DELETE", url: `${demo}/members/pip` });
  expect(await ids(pip, "/api/campaigns")).toEqual(["other"]);
  expect(await get(pip, `${demo}/sessions`)).toBe(404);
});

test("an invite works once, also when two people use it at the same time", async () => {
  const { token } = (await post(dana, `${demo}/invites`)).json();
  expect((await post(server.browser(), "/api/links/check", { token })).json()).toEqual({ kind: "invite", campaign: "Demo" });
  const use = (username: string) => post(server.browser(), "/api/links/use", { token, username, password: PASSWORD });

  // Neither a taken name nor a short password uses it up.
  expect((await use("pip")).statusCode).toBe(409);
  expect((await post(server.browser(), "/api/links/use", { token, username: "rob", password: "short" })).statusCode).toBe(400);
  const codes = (await Promise.all([use("rob"), use("sam")])).map(({ statusCode }) => statusCode);
  expect(codes.sort()).toEqual([200, 410]);
  expect((await dana.inject(`${demo}/members`)).json().players).toHaveLength(3);
});

test("someone with an account joins another campaign with it", async () => {
  await post(quinn, "/api/campaigns", { id: "other", name: "Other" });
  const { token } = (await post(quinn, "/api/campaigns/other/invites")).json();
  expect((await post(server.browser(), "/api/links/use", { token })).statusCode).toBe(401);
  expect((await post(quinn, "/api/links/use", { token })).statusCode).toBe(400); // is its DM
  expect((await post(pip, "/api/links/use", { token })).statusCode).toBe(200);
  expect(await ids(pip, "/api/campaigns")).toEqual(["demo", "other"]);
});

test("links and sign-ins run out", async () => {
  const { token } = (await post(dana, `${demo}/invites`)).json();
  server.clock.now += 8 * 24 * 60 * 60 * 1000;
  expect((await post(server.browser(), "/api/links/check", { token })).statusCode).toBe(410);
  expect(await get(pip, "/api/campaigns")).toBe(200);
  server.clock.now += 23 * 24 * 60 * 60 * 1000;
  expect(await get(pip, "/api/campaigns")).toBe(401);
});

test("a reset link sets a new password and signs out everywhere", async () => {
  const { token } = (await post(dana, `${demo}/members/pip/reset`)).json();
  const again = server.browser();
  expect((await post(again, "/api/links/use", { token, password: "a new password" })).statusCode).toBe(200);
  expect(await get(again, "/api/campaigns")).toBe(200);
  expect(await get(pip, "/api/campaigns")).toBe(401);
  expect((await signIn("pip", PASSWORD)).statusCode).toBe(401);
  expect((await signIn("Pip ", "a new password")).statusCode).toBe(200);
  expect((await post(server.browser(), "/api/links/use", { token, password: "once more now" })).statusCode).toBe(410);
});

test("a DM cannot reset the password of someone who is in another DM's campaign", async () => {
  await post(quinn, "/api/campaigns", { id: "other", name: "Other" });
  const { token } = (await post(quinn, "/api/campaigns/other/invites")).json();
  await post(dana, "/api/links/use", { token });
  // Quinn is now Dana's DM, but Dana's account also opens the campaign "demo".
  expect((await quinn.inject("/api/campaigns/other/members")).json().players).toEqual([{ username: "dana", canReset: false }]);
  expect((await post(quinn, "/api/campaigns/other/members/dana/reset")).statusCode).toBe(403);
});

test("signing out ends the sign-in on the server too", async () => {
  const cookie = pip.cookie();
  await post(pip, "/api/sign-out");
  expect((await server.browser().inject({ url: "/api/campaigns", headers: { cookie } })).statusCode).toBe(401);
});

test("guessing a password is stopped, also with many tries at once", async () => {
  const codes = (await Promise.all(Array.from({ length: 15 }, () => signIn("pip", "wrong password")))).map((r) => r.statusCode);
  expect(codes.filter((code) => code === 401)).toHaveLength(10);
  expect((await signIn("pip", PASSWORD)).statusCode).toBe(429);
  expect((await signIn("quinn", PASSWORD)).statusCode).toBe(200);
  server.clock.now += 16 * 60 * 1000;
  expect((await signIn("pip", PASSWORD)).statusCode).toBe(200);
});

test("no password or token is stored as text, and the cookie is protected", async () => {
  const { token } = (await post(dana, `${demo}/invites`)).json();
  const response = await post(server.browser(), "/api/sign-in", { username: "pip", password: PASSWORD });
  expect(response.headers["set-cookie"]).toMatch(/HttpOnly; SameSite=Strict/);
  expect(response.headers["set-cookie"]).not.toMatch(/Secure/);
  const proxied = await server.browser().inject({
    method: "POST", url: "/api/sign-in", payload: { username: "pip", password: PASSWORD }, headers: { "x-forwarded-proto": "https" },
  });
  expect(proxied.headers["set-cookie"]).toMatch(/; Secure$/);

  const folder = path.join(base, "accounts");
  const names = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  const all = (await Promise.all(names.map((entry) => readFile(path.join(entry.parentPath, entry.name), "utf8")))).join() + names.map((n) => n.name).join();
  for (const secret of [PASSWORD, token.split(".")[1], pip.cookie().split(".")[1]!]) expect(all).not.toContain(secret);
});

test("the first account takes over campaigns without a DM, and its link works once", async () => {
  const other = await mkdtemp(path.join(os.tmpdir(), "evenguard-"));
  await mkdir(path.join(other, "data/old"), { recursive: true });
  await writeFile(path.join(other, "data/old/campaign.md"), "---\nname: Old # mine\n---\n\nHello\n");
  const fresh = await startServer(other);
  expect((await fresh.browser().inject("/api/me")).json()).toEqual({ apiVersion: 1, username: null, theme: null, needsSetup: true });
  const token = fresh.accounts.createSetupToken();
  const first = await fresh.setUp("lee");
  expect(await ids(first, "/api/campaigns")).toEqual(["old"]);
  expect(await readFile(path.join(other, "data/old/campaign.md"), "utf8")).toBe("---\nname: Old # mine\ndm: lee\n---\n\nHello\n");
  expect((await post(fresh.browser(), "/api/links/use", { token, username: "eve", password: PASSWORD })).statusCode).toBe(410);
  await fresh.close();
  await rm(other, { recursive: true, force: true });
});
