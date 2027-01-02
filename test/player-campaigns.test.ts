import "fake-indexeddb/auto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { bring, campaignOf, connect, everywhere, fetchCharacter, greet, leave, listCampaigns, listThere, readAddress, sendPictures, Unreachable, useInvite } from "../src/player/campaigns.js";
import { files, listCharacters, newCharacter } from "../src/player/files.js";
import { type Client, PASSWORD, startServer } from "./server.js";

const ADDRESS = "https://table.example";
const PICTURE = new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 1, 2, 3])], { type: "image/jpeg" });

let base: string;
let server: Awaited<ReturnType<typeof startServer>>;
let dana: Client;

beforeEach(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), "evenguard-"));
  server = await startServer(base);
  dana = await server.setUp("dana");
  await dana.inject({ method: "POST", url: "/api/campaigns", payload: { id: "demo", name: "Demo" } });
  const app = server.browser();
  vi.stubGlobal("fetch", async (url: string, { method = "GET", headers, body }: RequestInit) => {
    const payload = body instanceof Blob ? Buffer.from(await body.arrayBuffer()) : (body as string | undefined);
    const answer = await app.inject({ method: method as "GET", url: url.slice(ADDRESS.length), headers: headers as Record<string, string>, payload });
    return new Response(answer.statusCode === 204 ? null : new Uint8Array(answer.rawPayload), { status: answer.statusCode, headers: { "content-type": String(answer.headers["content-type"]) } });
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await server.close();
  await rm(base, { recursive: true, force: true });
});

const read = async (url: string) => (await dana.inject({ url: `/api/campaigns/demo/${url}` })).json();
const only = async () => (await listCharacters())[0]!;

test("a character joins a campaign with its sheet and pictures, but not its notes, and leaves again", async () => {
  await dana.inject({ method: "PUT", url: "/api/campaigns/demo/characters/mira", payload: { fields: { name: "Another Mira" }, body: "", version: null } });
  const folder = await newCharacter("Mira");
  const { file: portrait } = await files.addPicture(folder, "characters", "mira", PICTURE);
  const before = await files.readFile(folder, "characters", "mira");
  await files.saveFile(folder, "characters", "mira", { ...before, fields: { ...before.fields, portrait, level: 3 } });
  await files.saveFile(folder, "sessions", "001-secret", { fields: { title: "Secret" }, body: "I stole the lamp", version: null });

  const { token: invite } = (await dana.inject({ method: "POST", url: "/api/campaigns/demo/invites" })).json();
  expect(await greet(ADDRESS, invite)).toMatchObject({ username: null, link: { campaign: "Demo" } });
  expect(await useInvite(ADDRESS, invite, { username: "pip", password: PASSWORD })).toBe("demo");
  const [campaign] = await listCampaigns(ADDRESS);
  const place = { address: ADDRESS, campaign: campaign! };

  await bring(await only(), place);
  await sendPictures(await only());
  const joined = await only();
  expect(joined).toMatchObject({ folder, id: "mira-2", link: { campaign: "demo", name: "Demo", complete: true } });
  expect((await read("characters/mira-2")).fields).toMatchObject({ name: "Mira", level: 3, owner: "pip", portrait });
  expect((await dana.inject({ url: `/api/campaigns/demo/characters/mira-2/pictures/${portrait}` })).statusCode).toBe(200);
  expect(await read("sessions")).toEqual([]);

  // What the DM changes arrives, also in the copy on the device.
  const there = await read("characters/mira-2");
  await dana.inject({ method: "PUT", url: "/api/campaigns/demo/characters/mira-2", payload: { ...there, fields: { ...there.fields, level: 4 } } });
  await connect(joined);
  expect((await everywhere.readFile(campaignOf(folder), "characters", "mira-2")).fields.level).toBe(4);
  expect((await files.readFile(folder, "characters", "mira-2")).fields.level).toBe(4);

  // The same character on a second device. Here it stands for both.
  expect(await listThere(ADDRESS, "demo", [joined])).toEqual([]);
  const [entry] = await listThere(ADDRESS, "demo", []);
  const second = await fetchCharacter(entry!, place);
  expect((await files.readFile(second, "characters", "mira-2")).fields.level).toBe(4);

  await leave(joined);
  expect((await listCharacters()).find((character) => character.folder === folder)!.link).toBeNull();
  const kept = await files.readFile(folder, "characters", "mira-2");
  expect(kept.fields).toMatchObject({ level: 4, portrait });
  expect(kept.fields.owner).toBeUndefined();
  expect((await files.readFile(folder, "sessions", "001-secret")).body).toBe("I stole the lamp");
  expect((await read("characters/mira-2")).fields.level).toBe(4);
});

test("says when a server does not answer", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  await expect(greet(ADDRESS, null)).rejects.toThrow(Unreachable);
});

test("reads an invite link or an address", () => {
  expect(readAddress(" https://table.example/#link=invite.abc ")).toEqual({ address: ADDRESS, invite: "invite.abc" });
  expect(readAddress("table.example")).toEqual({ address: ADDRESS, invite: null });
  expect(readAddress("http://localhost:3000")).toEqual({ address: "http://localhost:3000", invite: null });
  expect(() => readAddress("http://table.example")).toThrow("https");
  expect(() => readAddress("https://table.example/#link=reset.abc")).toThrow("password");
  expect(() => readAddress("not a link")).toThrow("not a link");
});
