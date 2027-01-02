import "fake-indexeddb/auto";
import { expect, test } from "vitest";
import { pack, unpack } from "../src/player/copy.js";
import { addCharacter, files, listCharacters, newCharacter, readFolder, removeCharacter } from "../src/player/files.js";

const PICTURE = new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 1, 2, 3])], { type: "image/jpeg" });
const names = async () => (await listCharacters()).map(({ folder, name }) => [folder, name]);
const asFile = (content: BlobPart, name: string) => new File([content], name);

test("characters live on the device, each with its own notes", async () => {
  const mira = await newCharacter("Mira");
  const twin = await newCharacter("Mira");
  const other = await newCharacter("龍");
  expect(await names()).toEqual([["mira", "Mira"], ["mira-2", "Mira"], ["character", "龍"]]);

  await files.saveFile(mira, "sessions", "001-start", { fields: { title: "Start" }, body: "At the quay", version: null });
  expect(await files.listFiles(mira, "sessions")).toMatchObject([{ id: "001-start", name: "Start" }]);
  expect(await files.listFiles(mira, "sessions", "QUAY")).toHaveLength(1);
  expect(await files.listFiles(mira, "sessions", "castle")).toEqual([]);
  // "mira" is also the start of "mira-2".
  expect(await files.listFiles(twin, "sessions")).toEqual([]);

  await removeCharacter(mira);
  expect(await names()).toEqual([["mira-2", "Mira"], ["character", "龍"]]);
  await expect(files.readFile(mira, "sessions", "001-start")).rejects.toMatchObject({ status: 404 });
  await removeCharacter(twin);
  await removeCharacter(other);
});

test("a second tab cannot overwrite a newer version", async () => {
  const mira = await newCharacter("Mira");
  const file = await files.readFile(mira, "characters", "mira");
  await files.saveFile(mira, "characters", "mira", { ...file, body: "one" });
  await expect(files.saveFile(mira, "characters", "mira", { ...file, body: "two" })).rejects.toMatchObject({ status: 409 });
  await expect(files.saveFile(mira, "characters", "mira", { ...file, version: null })).rejects.toMatchObject({ status: 409 });
  expect((await files.readFile(mira, "characters", "mira")).body).toBe("one");
  await removeCharacter(mira);
});

test("a saved copy brings back the sheet, the notes and the pictures", async () => {
  const mira = await newCharacter("Mira");
  const { file } = await files.addPicture(mira, "characters", "mira", PICTURE);
  const sheet = await files.readFile(mira, "characters", "mira");
  await files.saveFile(mira, "characters", "mira", { ...sheet, fields: { name: "Mira", portrait: file }, body: "Grüße" });
  await files.saveFile(mira, "sessions", "001", { fields: {}, body: "one", version: null });
  const copy = await pack(await readFolder(mira));

  const { name, ...folder } = await unpack(asFile(copy, "mira.zip"));
  const again = await addCharacter(name, folder);
  expect(again).toBe("mira-2");
  expect((await listCharacters()).map(({ picture }) => picture)).toEqual([expect.stringMatching(/^blob:/), expect.stringMatching(/^blob:/)]);
  const [before, after] = [await readFolder(mira), await readFolder(again)];
  expect(after.texts).toEqual(before.texts);
  expect(await after.pictures.get(`characters/mira/${file}`)!.bytes()).toEqual(await PICTURE.bytes());
  await removeCharacter(mira);
  await removeCharacter(again);
});

test("opens a character from a server, and says why another file is not one", async () => {
  expect(await unpack(asFile("---\nname: Maelis\n---\n\nHi", "Maelis Thornwick.md"))).toMatchObject({ name: "Maelis", texts: new Map([["characters/maelis-thornwick", "---\nname: Maelis\n---\n\nHi"]]) });
  await expect(unpack(asFile("Dear aunt", "letter.md"))).rejects.toThrow('There is no character in "letter.md".');
  await expect(unpack(asFile("---\na: [\n---\n", "broken.md"))).rejects.toThrow("can't be read");
  await expect(unpack(asFile("PK nonsense", "broken.zip"))).rejects.toThrow("may be damaged");
  const two = await pack({ texts: new Map([["characters/a", "---\nname: A\n---\n"], ["characters/b", "---\nname: B\n---\n"]]), pictures: new Map() });
  await expect(unpack(asFile(two, "two.zip"))).rejects.toThrow("more than one");
});
