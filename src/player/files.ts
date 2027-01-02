import { formatMarkdown, parseMarkdown } from "../shared/markdown.js";
import { type Entry, type Fields, isPicture, type Kind, pictureType, type SaveRequest, type StoredFile } from "../shared/types.js";
import { ApiError, type Files, messageOf, toId } from "../web/api.js";

/*
 * Keeps everything on this device, in the browser's database. Each character has a folder of its own, laid out like a
 * campaign on the server, so the sheet and the notes work in the same way:
 *
 *   <folder>/characters/<id>      the text of the Markdown file
 *   <folder>/sessions/<id>
 *   <folder>/<kind>/<id>/<file>   a picture
 */
interface Text {
  text: string;
  version: string;
}

/** A character in the list. */
export interface Character {
  folder: string;
  id: string;
  name: string;
  /** The address of the main picture, or null. */
  picture: string | null;
  /** The campaign that it is in, or null. */
  link: Link | null;
}

/** A server that this device is signed in to. */
export interface Server {
  address: string;
  username: string;
  token: string;
}

/** Where a character is played. The server then has its main copy, and this device a copy of that. */
export interface Link {
  address: string;
  campaign: string;
  name: string;
  /** False until the server has all pictures of the character. */
  complete: boolean;
}

/** The files of one character, by their path in the folder. */
export interface Folder {
  texts: Map<string, string>;
  pictures: Map<string, Blob>;
}

/** Links are kept by the folder of their character, and servers by their address. */
const STORES = ["texts", "pictures", "links", "servers"] as const;

let opened: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  return (opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("evenguard-player", 2);
    request.onupgradeneeded = () => {
      for (const name of STORES) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
    };
    request.onsuccess = () => {
      // Another tab with a newer version of the app must not wait for this one.
      request.result.onversionchange = () => {
        request.result.close();
        opened = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      opened = undefined;
      reject(new Error("This browser does not let the app save anything. A private window can be the reason."));
    };
  }));
}

type Stores = Record<(typeof STORES)[number], IDBObjectStore>;

/** Runs one change completely or not at all. */
async function run<T>(mode: IDBTransactionMode, task: (stores: Stores, done: (value: T) => void, fail: (problem: Error) => void) => void): Promise<T> {
  const database = await open();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(STORES, mode);
    let result: T;
    let problem: Error | undefined;
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => {
      const full = transaction.error?.name === "QuotaExceededError";
      reject(problem ?? new Error(full ? "There is no space left on this device." : `This could not be saved: ${messageOf(transaction.error)}`));
    };
    task(
      Object.fromEntries(STORES.map((name) => [name, transaction.objectStore(name)])) as Stores,
      (value) => (result = value),
      (reason) => {
        problem = reason;
        transaction.abort();
      },
    );
  });
}

const inside = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}\uffff`);

/** Everything whose path starts with the prefix, in the order of the paths. */
function readAll<T>(store: keyof Stores, prefix = ""): Promise<[string, T][]> {
  return run("readonly", (stores, done) => {
    const found: [string, T][] = [];
    done(found);
    const request = stores[store].openCursor(inside(prefix));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      found.push([String(cursor.key), cursor.value as T]);
      cursor.continue();
    };
  });
}

const newVersion = () => `${Date.now()}-${Math.random()}`;
const nameOf = (fields: Fields, id: string) => [fields.name, fields.title].find((value): value is string => typeof value === "string" && value !== "") ?? id;

function entryOf(id: string, text: string): Entry {
  try {
    const { fields } = parseMarkdown(text);
    return { id, name: nameOf(fields, id), fields };
  } catch (problem) {
    return { id, name: id, fields: {}, error: messageOf(problem) };
  }
}

/** Addresses of pictures, because the page cannot show a picture straight from the database. */
const addresses = new Map<string, string>();

export function addressOf(path: string, picture: Blob): string {
  let address = addresses.get(path);
  if (!address) addresses.set(path, (address = URL.createObjectURL(picture)));
  return address;
}

/** Has to come before a sheet or notes with pictures are shown. */
export async function loadPictures(folder: string): Promise<void> {
  for (const [path, picture] of await readAll<Blob>("pictures", `${folder}/`)) addressOf(path, picture);
}

async function fileName(picture: Blob): Promise<string> {
  const content = new Uint8Array(await picture.arrayBuffer());
  const type = pictureType(content);
  if (!type) throw new ApiError(415, "Use a JPEG, PNG, WebP or GIF picture.");
  if (!crypto.subtle) throw new Error("Pictures need an address that starts with https.");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", content));
  return `${[...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 32)}.${type}`;
}

export const knownAddress = (path: string) => addresses.get(path);

/** The same calls as to the server, answered from this device. */
export const files = {
  async listFiles(folder, kind, search = "") {
    const prefix = `${folder}/${kind}/`;
    return (await readAll<Text>("texts", prefix))
      .filter(([, { text }]) => text.toLowerCase().includes(search.toLowerCase()))
      .map(([path, { text }]) => entryOf(path.slice(prefix.length), text));
  },

  async readFile(folder, kind, id): Promise<StoredFile> {
    const path = `${folder}/${kind}/${id}`;
    const found = await run<Text | undefined>("readonly", ({ texts }, done) => {
      const request = texts.get(path);
      request.onsuccess = () => done(request.result);
    });
    if (!found) throw new ApiError(404, `There is no file "${id}".`);
    return { id, ...parseMarkdown(found.text), version: found.version };
  },

  saveFile(folder, kind, id, { fields, body, version }: SaveRequest) {
    const path = `${folder}/${kind}/${id}`;
    return run<StoredFile>("readwrite", ({ texts }, done, fail) => {
      const request = texts.get(path);
      request.onsuccess = () => {
        const current = request.result as Text | undefined;
        // The app can be open in two tabs.
        if ((current?.version ?? null) !== version) return fail(new ApiError(409, `"${id}" was changed or created somewhere else.`));
        const next = { text: formatMarkdown(fields, body, current?.text), version: newVersion() };
        texts.put(next, path);
        done({ id, fields, body, version: next.version });
      };
    });
  },

  // There is nobody else to tag.
  listRegister: async () => [],

  async addPicture(folder, kind, id, picture) {
    const file = await fileName(picture);
    const path = `${folder}/${kind}/${id}/${file}`;
    await run("readwrite", ({ pictures }) => void pictures.put(picture, path));
    addressOf(path, picture);
    return { file };
  },

  removePicture: (folder, kind, id, file) => run("readwrite", ({ pictures }) => void pictures.delete(`${folder}/${kind}/${id}/${file}`)),

  pictureUrl: (folder, kind, id, file) => addresses.get(`${folder}/${kind}/${id}/${file}`) ?? "",
} satisfies Files;

export async function listCharacters(): Promise<Character[]> {
  const found = await readAll<Text>("texts");
  const links = new Map(await readAll<Link>("links"));
  const characters: Character[] = [];
  for (const [path, { text }] of found) {
    const [folder = "", kind, id = ""] = path.split("/");
    if (kind !== "characters") continue;
    const { name, fields } = entryOf(id, text);
    await loadPictures(folder);
    const picture = isPicture(fields.portrait) ? files.pictureUrl(folder, "characters", id, fields.portrait) : "";
    characters.push({ folder, id, name, picture: picture || null, link: links.get(folder) ?? null });
  }
  return characters.sort((a, b) => a.name.localeCompare(b.name) || a.folder.localeCompare(b.folder));
}

/** Saves a new character with all its files, and answers with its folder. */
export function addCharacter(name: string, { texts, pictures }: Folder): Promise<string> {
  const base = (toId(name) || "character").slice(0, 70).replace(/-+$/, "");
  return run<string>("readwrite", (stores, done) => {
    const request = stores.texts.getAllKeys();
    request.onsuccess = () => {
      const taken = new Set(request.result.map((key) => String(key).split("/")[0]));
      let folder = base;
      for (let number = 2; taken.has(folder); number++) folder = `${base}-${number}`;
      for (const [path, text] of texts) stores.texts.put({ text, version: newVersion() } satisfies Text, `${folder}/${path}`);
      for (const [path, picture] of pictures) stores.pictures.put(picture, `${folder}/${path}`);
      done(folder);
    };
  });
}

export const newCharacter = (name: string) =>
  addCharacter(name, {
    texts: new Map([[`characters/${toId(name) || "character"}` satisfies `${Kind}/${string}`, formatMarkdown({ name }, "")]]),
    pictures: new Map(),
  });

export async function readFolder(folder: string): Promise<Folder> {
  const within = <T>(found: [string, T][]) => found.map(([path, value]) => [path.slice(folder.length + 1), value] as const);
  return {
    texts: new Map(within(await readAll<Text>("texts", `${folder}/`)).map(([path, { text }]) => [path, text])),
    pictures: new Map(within(await readAll<Blob>("pictures", `${folder}/`))),
  };
}

export async function removeCharacter(folder: string): Promise<void> {
  await run("readwrite", ({ texts, pictures, links }) => {
    links.delete(folder);
    texts.delete(inside(`${folder}/`));
    pictures.delete(inside(`${folder}/`));
  });
  for (const [path, address] of addresses) {
    if (!path.startsWith(`${folder}/`)) continue;
    URL.revokeObjectURL(address);
    addresses.delete(path);
  }
}

export const saveLink = (folder: string, link: Link | null) =>
  run<void>("readwrite", ({ links }) => void (link ? links.put(link, folder) : links.delete(folder)));

export const readServers = async () => new Map(await readAll<Server>("servers"));
export const saveServer = (server: Server) => run<void>("readwrite", ({ servers }) => void servers.put(server, server.address));

/** Replaces the copy of a character with what its server has. */
export function keepCopy(folder: string, id: string, { fields, body }: Pick<StoredFile, "fields" | "body">): Promise<void> {
  const path = `${folder}/characters/${id}`;
  return run<void>("readwrite", ({ texts }) => {
    const request = texts.get(path);
    request.onsuccess = () => void texts.put({ text: formatMarkdown(fields, body, (request.result as Text | undefined)?.text), version: newVersion() }, path);
  });
}

/** Gives a character the file name that it has on the server. */
export async function renameCharacter(folder: string, from: string, to: string): Promise<void> {
  if (from === to) return;
  const [texts, pictures] = [await readAll<Text>("texts", `${folder}/characters/${from}`), await readAll<Blob>("pictures", `${folder}/characters/${from}/`)];
  const start = `${folder}/characters/`;
  const move = (path: string) => start + to + path.slice(start.length + from.length);
  await run<void>("readwrite", (stores) => {
    for (const [path, text] of texts) void (stores.texts.delete(path), stores.texts.put(text, move(path)));
    for (const [path, picture] of pictures) void (stores.pictures.delete(path), stores.pictures.put(picture, move(path)));
  });
  await loadPictures(folder);
}
