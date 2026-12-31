import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Client, startServer } from "./server.js";

let base: string;
let dataDir: string;
let app: Client;
let close: () => Promise<void>;

beforeEach(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), "evenguard-"));
  dataDir = path.join(base, "data");
  const server = await startServer(base);
  close = server.close;
  app = await server.setUp("dana");
  await app.inject({ method: "POST", url: "/api/campaigns", payload: { id: "demo", name: "Demo" } });
});

afterEach(async () => {
  await close();
  await rm(base, { recursive: true, force: true });
});

const mira = "/api/campaigns/demo/characters/mira";
const put = (url: string, payload: object) => app.inject({ method: "PUT", url, payload });

test("a file is saved as Markdown and comes back unchanged", async () => {
  const content = { fields: { name: "Mira", level: 3, abilities: { dex: 16 } }, body: "# Story\n\nBorn at sea.\n" };
  const saved = await put(mira, { ...content, version: null });
  expect(saved.statusCode).toBe(200);

  expect(await readFile(path.join(dataDir, "demo/characters/mira.md"), "utf8")).toBe(
    "---\nname: Mira\nlevel: 3\nabilities:\n  dex: 16\n---\n\n# Story\n\nBorn at sea.\n",
  );
  expect((await app.inject(mira)).json()).toEqual({ id: "mira", ...content, version: saved.json().version });
  expect((await app.inject("/api/campaigns/demo/characters")).json()).toEqual([
    { id: "mira", name: "Mira", fields: content.fields },
  ]);
  expect((await app.inject("/api/campaigns")).json()).toEqual([
    { id: "demo", name: "Demo", role: "dm", fields: { type: "campaign", format: 1, name: "Demo", dm: "dana", players: [] } },
  ]);
});

test("a save based on an old version is refused", async () => {
  const { version } = (await put(mira, { fields: {}, body: "one", version: null })).json();
  expect((await put(mira, { fields: {}, body: "two", version })).statusCode).toBe(200);
  expect((await put(mira, { fields: {}, body: "three", version })).statusCode).toBe(409);
  expect((await put(mira, { fields: {}, body: "three", version: null })).statusCode).toBe(409);
  expect((await app.inject(mira)).json().body).toBe("two");
});

test("of many saves at once exactly one wins and no temporary file stays", async () => {
  const bodies = Array.from({ length: 20 }, (_, index) => String(index).repeat(50_000));
  const results = await Promise.all(bodies.map((body) => put(mira, { fields: {}, body, version: null })));
  expect(results.filter((result) => result.statusCode === 200)).toHaveLength(1);
  expect(bodies).toContain((await app.inject(mira)).json().body);
  expect(await readdir(path.join(dataDir, "demo/characters"))).toEqual(["mira.md"]);
});

test.each(["..%2F..%2Fsecret", "..", "%2Fetc%2Fpasswd", "..%5Csecret", "a%00b", "Mira", "mira.md"])(
  "the id %s cannot reach a file",
  async (id) => {
    await writeFile(path.join(base, "secret.md"), "secret");
    for (const url of [`/api/campaigns/demo/characters/${id}`, `/api/campaigns/${id}/characters/secret`]) {
      expect((await app.inject(url)).statusCode).toBeGreaterThanOrEqual(400);
      expect((await put(url, { fields: {}, body: "x", version: null })).statusCode).toBeGreaterThanOrEqual(400);
    }
    expect(await readFile(path.join(base, "secret.md"), "utf8")).toBe("secret");
    expect(await readdir(base)).toEqual(["accounts", "data", "secret.md"]);
  },
);

test("links that lead out of the data folder are not followed", async () => {
  const outside = path.join(base, "outside");
  await mkdir(path.join(outside, "characters"), { recursive: true });
  await writeFile(path.join(outside, "characters/mira.md"), "secret");
  await writeFile(path.join(outside, "campaign.md"), "---\ndm: dana\n---\n");
  await symlink(outside, path.join(dataDir, "linked"));
  await mkdir(path.join(dataDir, "demo/characters"));
  await symlink(path.join(outside, "characters/mira.md"), path.join(dataDir, "demo/characters/mira.md"));
  await symlink(path.join(outside, "characters"), path.join(dataDir, "demo/sessions"));

  for (const url of ["/api/campaigns/linked/characters/mira", mira, "/api/campaigns/demo/sessions/mira"]) {
    expect((await app.inject(url)).statusCode).toBe(403);
    expect((await put(url, { fields: {}, body: "x", version: null })).statusCode).toBe(403);
  }
  expect(await readFile(path.join(outside, "characters/mira.md"), "utf8")).toBe("secret");
});

test("a broken file is listed with its problem and does not hide the others", async () => {
  await put(mira, { fields: { name: "Mira" }, body: "", version: null });
  await writeFile(path.join(dataDir, "demo/characters/broken.md"), "---\nname: [\n---\n");
  const [broken, good] = (await app.inject("/api/campaigns/demo/characters")).json();
  expect(broken).toMatchObject({ id: "broken", error: expect.stringContaining("YAML") });
  expect(good).toMatchObject({ id: "mira", name: "Mira" });
});

test("wrong requests are refused", async () => {
  expect((await put(mira, { fields: [], body: "", version: null })).statusCode).toBe(400);
  expect((await put(mira, { fields: {}, body: 5, version: null })).statusCode).toBe(400);
  expect((await app.inject("/api/campaigns/demo/campaign")).statusCode).toBe(400);
  expect((await app.inject("/api/campaigns/nowhere/characters")).statusCode).toBe(404);
  const again = await app.inject({ method: "POST", url: "/api/campaigns", payload: { id: "demo", name: "Again" } });
  expect(again.statusCode).toBe(409);
});
