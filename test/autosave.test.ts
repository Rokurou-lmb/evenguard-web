import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { StorageError } from "../src/server/files.js";
import { Storage } from "../src/server/storage.js";
import { Autosave } from "../src/web/autosave.js";

// The autosave runs against the real storage, so its versions and conflicts are real too.
let dir: string;
let storage: Storage;
let autosave: Autosave;
let file: string;
let before: (() => Promise<void>) | null;
let after: (() => Promise<void>) | null;

const read = () => storage.readFile("demo", "sessions", "001");
const codeOf = (problem: unknown) => (problem instanceof StorageError ? problem.statusCode : 0);

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "evenguard-"));
  storage = new Storage(dir);
  file = path.join(dir, "demo/sessions/001.md");
  before = after = null;
  await storage.createCampaign("demo", "Demo", "dana");
  const created = await storage.saveFile("demo", "sessions", "001", { fields: { title: "One" }, body: "start", version: null });
  autosave = new Autosave(created, {
    save: async (request) => {
      await before?.();
      const saved = await storage.saveFile("demo", "sessions", "001", request);
      await after?.();
      return saved;
    },
    read: () => read().catch((problem) => { if (codeOf(problem) === 404) return null; throw problem; }),
    isConflict: (problem) => codeOf(problem) === 409,
  }, 5, 5);
});

afterEach(() => rm(dir, { recursive: true, force: true }));

test("edits are saved in the background and come back intact", async () => {
  const body = "  ünï 🐉\n\n---\ntitle: not a field\n---\n\n- [ ] x  \n";
  autosave.edit({ body });
  expect(autosave.getState().status).toBe("waiting");
  await expect.poll(() => autosave.getState().status).toBe("saved");
  expect(await read()).toMatchObject({ body, fields: { title: "One" } });
});

test("text typed while a save runs is saved as well", async () => {
  before = async () => {
    before = null;
    autosave.edit({ body: "second" });
  };
  autosave.edit({ body: "first" });
  expect(await autosave.flush()).toBe(true);
  expect((await read()).body).toBe("second");
});

test("a failed save keeps the text and is tried again", async () => {
  before = async () => {
    before = null;
    throw new Error("offline");
  };
  autosave.edit({ body: "kept" });
  expect(await autosave.flush()).toBe(false);
  expect(autosave.getState()).toMatchObject({ status: "failed", problem: "offline", draft: { body: "kept" } });
  await expect.poll(() => autosave.getState().status).toBe("saved");
  expect((await read()).body).toBe("kept");
});

test("a save whose answer was lost is not a conflict", async () => {
  after = async () => {
    after = null;
    throw new Error("connection lost");
  };
  autosave.edit({ body: "arrived" });
  expect(await autosave.flush()).toBe(false);
  expect(await autosave.flush()).toBe(true);
});

test.each([
  ["mine", "mine"],
  ["theirs", "theirs"],
  ["both", "mine\n\n## Other version\n\ntheirs"],
] as const)("in a conflict nothing is overwritten until the writer keeps %s", async (keep, expected) => {
  await storage.saveFile("demo", "sessions", "001", { fields: { title: "Theirs" }, body: "theirs", version: (await read()).version });
  autosave.edit({ body: "mine" });
  expect(await autosave.flush()).toBe(false);
  expect(autosave.getState()).toMatchObject({ status: "conflict", draft: { body: "mine" }, theirs: { body: "theirs" } });
  expect((await read()).body).toBe("theirs");

  autosave.resolve(keep);
  expect(await autosave.flush()).toBe(true);
  expect((await read()).body).toBe(expected);
  expect(autosave.getState().draft.body).toBe(expected);
});

test("a deleted file can be saved again", async () => {
  await rm(file);
  autosave.edit({ body: "mine" });
  expect(await autosave.flush()).toBe(false);
  expect(autosave.getState()).toMatchObject({ status: "conflict", theirs: null });
  autosave.resolve("mine");
  expect(await autosave.flush()).toBe(true);
  expect(await readFile(file, "utf8")).toContain("mine");
});

test("search looks in the text and the fields", async () => {
  await writeFile(path.join(dir, "demo/sessions/002.md"), "---\ntags: [ Oslen ]\n---\n\nThe harbour");
  const find = async (text: string) => (await storage.listFiles("demo", "sessions", text)).map(({ id }) => id);
  expect(await find("HARBOUR")).toEqual(["002"]);
  expect(await find("oslen")).toEqual(["002"]);
  expect(await find("dragon")).toEqual([]);
  expect(await find("")).toEqual(["001", "002"]);
});
