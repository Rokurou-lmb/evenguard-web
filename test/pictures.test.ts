import { mkdtemp, readdir, rm, symlink, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { addPicture, removePicture, setCaption } from "../src/web/character/pictures.js";
import { fit } from "../src/web/shrink.js";
import { type Client, startServer } from "./server.js";

let base: string;
let server: Awaited<ReturnType<typeof startServer>>;
let dana: Client; // the DM
let pip: Client; // a player
let quinn: Client; // another player

const demo = "/api/campaigns/demo";
const mira = `${demo}/characters/mira`;
const png = (text: string) => Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.from(text)]);
const send = (client: Client, url: string, payload: Buffer, type = "image/png") =>
  client.inject({ method: "POST", url: `${url}/pictures`, payload, headers: { "content-type": type } });
const status = async (client: Client, url: string) => (await client.inject(url)).statusCode;
const create = (client: Client, url: string, fields: object) =>
  client.inject({ method: "PUT", url, payload: { fields, body: "", version: null } });
async function change(client: Client, url: string, fields: object) {
  const file = (await client.inject(url)).json();
  return client.inject({ method: "PUT", url, payload: { ...file, fields: { ...file.fields, ...fields } } });
}

beforeEach(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), "evenguard-"));
  server = await startServer(base);
  dana = await server.setUp("dana");
  await dana.inject({ method: "POST", url: "/api/campaigns", payload: { id: "demo", name: "Demo" } });
  pip = await server.invite(dana, "demo", "pip");
  quinn = await server.invite(dana, "demo", "quinn");
  await create(pip, mira, { name: "Mira" });
});

afterEach(async () => {
  await server.close();
  await rm(base, { recursive: true, force: true });
});

test("everyone sees the main picture, and only the player and the DM see the gallery", async () => {
  const main = (await send(pip, mira, png("main"))).json().file;
  const other = (await send(pip, mira, png("other"))).json().file;
  await change(pip, mira, { portrait: main, pictures: [{ file: main }, { file: other }] });

  const answer = await quinn.inject(`${mira}/pictures/${main}`);
  expect(answer.rawPayload).toEqual(png("main"));
  expect(answer.headers).toMatchObject({ "content-type": "image/png", "x-content-type-options": "nosniff" });
  expect(await status(quinn, `${mira}/pictures/${other}`)).toBe(404);
  for (const client of [pip, dana]) expect(await status(client, `${mira}/pictures/${other}`)).toBe(200);
  expect((await quinn.inject(`${demo}/register`)).json()).toMatchObject([{ id: "mira", name: "Mira", portrait: main }]);
  expect(await status(quinn, mira)).toBe(404);

  expect(await status(server.browser(), `${mira}/pictures/${main}`)).toBe(401);
  expect(await status(server.browser(), `${demo}/register`)).toBe(401);
});

test("the main picture of the DM's own character stays hidden from players until the DM reveals it", async () => {
  await create(dana, `${demo}/characters/villain`, { name: "Villain", owner: "dana" });
  const file = (await send(dana, `${demo}/characters/villain`, png("mask"))).json().file;
  await change(dana, `${demo}/characters/villain`, { portrait: file });
  expect(await status(pip, `${demo}/characters/villain/pictures/${file}`)).toBe(404);
  await change(dana, `${demo}/characters/villain`, { revealed: true });
  expect(await status(pip, `${demo}/characters/villain/pictures/${file}`)).toBe(200);
});

test("other players cannot add or remove pictures", async () => {
  const { file } = (await send(pip, mira, png("main"))).json();
  await change(pip, mira, { portrait: file });
  expect((await send(quinn, mira, png("graffiti"))).statusCode).toBe(404);
  expect((await quinn.inject({ method: "DELETE", url: `${mira}/pictures/${file}` })).statusCode).toBe(404);
  expect(await status(pip, `${mira}/pictures/${file}`)).toBe(200);
  expect((await send(pip, `${demo}/dm-notes/x`, png("x"))).statusCode).toBe(403);

  expect((await pip.inject({ method: "DELETE", url: `${mira}/pictures/${file}` })).statusCode).toBe(200);
  expect(await status(pip, `${mira}/pictures/${file}`)).toBe(404);
});

test("everyone shares the pictures in session notes, and those in DM notes are only for the DM", async () => {
  await create(dana, `${demo}/sessions/001-start`, { title: "Start" });
  await create(dana, `${demo}/dm-notes/plan`, { title: "Plan" });
  const map = (await send(pip, `${demo}/sessions/001-start`, png("map"))).json().file;
  for (const client of [dana, quinn]) expect(await status(client, `${demo}/sessions/001-start/pictures/${map}`)).toBe(200);
  const secret = (await send(dana, `${demo}/dm-notes/plan`, png("secret"))).json().file;
  expect(await status(dana, `${demo}/dm-notes/plan/pictures/${secret}`)).toBe(200);
  expect(await status(pip, `${demo}/dm-notes/plan/pictures/${secret}`)).toBe(403);
});

test("only pictures within the size limit are saved, and only for an existing file", async () => {
  expect((await send(pip, mira, Buffer.from("<svg onload='x'/>"))).statusCode).toBe(415);
  expect((await send(pip, mira, Buffer.from("<svg/>"), "image/svg+xml")).statusCode).toBe(415);
  expect((await pip.inject({ method: "POST", url: `${mira}/pictures`, payload: { a: 1 } })).statusCode).toBe(415);
  expect((await send(pip, mira, png("x".repeat(10 * 1024 * 1024)))).statusCode).toBe(413);
  expect((await send(dana, `${demo}/characters/nobody`, png("x"))).statusCode).toBe(404);
  expect(await status(pip, `${mira}/pictures/${encodeURIComponent("../../../campaign.md")}`)).toBe(404);
  // The same picture is kept once.
  expect((await send(pip, mira, png("a"))).json()).toEqual((await send(pip, mira, png("a"))).json());
  expect(await readdir(path.join(base, "data/demo/pictures/characters/mira"))).toHaveLength(1);
});

test("pictures are not written through a link", async () => {
  const outside = path.join(base, "outside");
  await mkdir(outside);
  await symlink(outside, path.join(base, "data/demo/pictures"));
  expect((await send(pip, mira, png("x"))).statusCode).toBe(403);
  expect(await readdir(outside)).toEqual([]);
});

test("the gallery keeps what it does not know", () => {
  const before = { name: "Mira", pictures: [{ file: "a", artist: "Jo" }] };
  const added = addPicture(before, "b", true);
  expect(added).toEqual({ name: "Mira", portrait: "b", pictures: [{ file: "a", artist: "Jo" }, { file: "b" }] });
  expect(addPicture(added, "a", false)).toEqual(added);
  expect(setCaption(added, "a", "Young")).toMatchObject({ pictures: [{ file: "a", artist: "Jo", caption: "Young" }, { file: "b" }] });
  expect(removePicture(added, "b")).toEqual(before);
  expect(removePicture(added, "a")).toEqual({ name: "Mira", portrait: "b", pictures: [{ file: "b" }] });
});

test("large pictures shrink and small ones keep their size", () => {
  expect(fit(4096, 1024)).toEqual({ width: 2048, height: 512 });
  expect(fit(300, 200)).toEqual({ width: 300, height: 200 });
});
