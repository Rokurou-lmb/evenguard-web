import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { RegisterEntry } from "../src/shared/types.js";
import { hiddenIn, matching, mentionAt, splitMentions } from "../src/web/mentions.js";
import { type Client, startServer } from "./server.js";

let base: string;
let server: Awaited<ReturnType<typeof startServer>>;
let dana: Client; // the DM
let pip: Client; // a player
let quinn: Client; // another player

const demo = "/api/campaigns/demo";
const create = (client: Client, id: string, fields: object) =>
  client.inject({ method: "PUT", url: `${demo}/characters/${id}`, payload: { fields, body: "secret", version: null } });
const register = async (client: Client): Promise<RegisterEntry[]> => (await client.inject(`${demo}/register`)).json();

beforeEach(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), "evenguard-"));
  server = await startServer(base);
  dana = await server.setUp("dana");
  await dana.inject({ method: "POST", url: "/api/campaigns", payload: { id: "demo", name: "Demo" } });
  pip = await server.invite(dana, "demo", "pip");
  quinn = await server.invite(dana, "demo", "quinn");
});

afterEach(async () => {
  await server.close();
  await rm(base, { recursive: true, force: true });
});

test("players see the party and revealed NPCs, and nothing of the others", async () => {
  await create(pip, "mira", { name: "Mira", about: "A bard", ac: 13 });
  await create(dana, "ferryman", { name: "Ferryman", about: "Rows at night", revealed: true, ac: 19 });
  await create(dana, "lich", { name: "Lich", owner: "dana" });
  await create(dana, "ghoul", { name: "Ghoul", revealed: "no" });
  await writeFile(path.join(base, "data/demo/characters/broken.md"), "---\nrevealed: true\nsecret: [\n---\n");

  // Exactly these fields, so nothing from the sheet leaks.
  const ferryman = { id: "ferryman", name: "Ferryman", portrait: null, about: "Rows at night", npc: true, visible: true, canOpen: false };
  const mira = { id: "mira", name: "Mira", portrait: null, about: "A bard", npc: false, visible: true, canOpen: false };
  expect(await register(quinn)).toEqual([ferryman, mira]);
  expect(await register(pip)).toEqual([ferryman, { ...mira, canOpen: true }]);
  expect((await pip.inject(`${demo}/characters/ferryman`)).statusCode).toBe(404);

  const all = await register(dana);
  expect(all.map(({ id, visible }) => [id, visible])).toEqual([["broken", false], ["ferryman", true], ["ghoul", false], ["lich", false], ["mira", true]]);
  expect(all.every(({ canOpen }) => canOpen)).toBe(true);
  expect(all.at(-1)!.owner).toBe("pip");
});

test("the register is only for the campaign", async () => {
  expect((await server.browser().inject(`${demo}/register`)).statusCode).toBe(401);
  await dana.inject({ method: "DELETE", url: `${demo}/members/pip` });
  expect((await pip.inject(`${demo}/register`)).statusCode).toBe(404);
});

test("an @ starts a tag, except inside a word", () => {
  expect(mentionAt("We met @mae", 11)).toEqual({ start: 7, query: "mae" });
  expect(mentionAt("one\n@", 5)).toEqual({ start: 4, query: "" });
  expect(mentionAt("**@Éow", 6)).toEqual({ start: 2, query: "Éow" });
  expect(mentionAt("We met @mae today", 10)).toEqual({ start: 7, query: "ma" });
  for (const text of ["dana@example", "@mae ", "mae", ""]) expect(mentionAt(text, text.length)).toBeNull();
});

test("the search finds any word of a name", () => {
  const all = [{ id: "old-tom", name: "Old Tom" }, { id: "tomas", name: "Tómas" }, { id: "eowyn", name: "Lady Éowyn" }, { id: "x1", name: "Борис" }];
  const names = (search: string) => matching(all, search).map(({ name }) => name);
  expect(names("tom")).toEqual(["Tómas", "Old Tom"]);
  expect(names("old_t")).toEqual(["Old Tom"]);
  expect(names("éow")).toEqual(["Lady Éowyn"]);
  expect(names("бор")).toEqual(["Борис"]);
  expect(names("om")).toEqual([]);
  expect(names("")).toHaveLength(4);
});

test("tags and links are found in text", () => {
  const ids = (text: string) => splitMentions(text).flatMap(({ id }) => id ?? []);
  expect(ids("@mira's hat, (@old-tom), [[lich]] and @Old_Tom.")).toEqual(["mira", "old-tom", "lich", "old-tom"]);
  expect(ids("mail dana@mira.example or @mirá")).toEqual([]);
  expect(splitMentions("Hi @mira!").map(({ text }) => text).join("")).toBe("Hi @mira!");
  const entry = (id: string, visible: boolean) => ({ id, visible }) as RegisterEntry;
  expect(hiddenIn("_@lich_ [[ghoul]] @mira", [entry("lich", false), entry("ghoul", false), entry("mira", true), entry("other", false)]).map(({ id }) => id)).toEqual(["lich", "ghoul"]);
});
