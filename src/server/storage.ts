import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { Entry, Kind, SaveRequest, StoredFile } from "../shared/types.js";
import { KINDS } from "../shared/types.js";
import { formatMarkdown, MarkdownFormatError, parseMarkdown } from "./markdown.js";

export class StorageError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_ID_LENGTH = 80;

/**
 * Reads and writes the Markdown files:
 *
 *   <root>/<campaign>/campaign.md
 *   <root>/<campaign>/characters/<id>.md
 *   <root>/<campaign>/sessions/<id>.md
 */
export class Storage {
  private readonly root: string;
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  async listCampaigns(): Promise<Entry[]> {
    const names = await this.list(this.root, (entry) => (entry.isDirectory() ? entry.name : null));
    return Promise.all(names.map((id) => this.entry(id, path.join(this.root, id, "campaign.md"))));
  }

  async createCampaign(id: string, name: string): Promise<StoredFile> {
    checkId(id);
    const folder = path.join(this.root, id);
    await mkdir(this.root, { recursive: true });
    try {
      await mkdir(folder);
    } catch (error) {
      if (hasCode(error, "EEXIST")) throw new StorageError(409, `The campaign "${id}" already exists.`);
      throw error;
    }
    return this.write(id, path.join(folder, "campaign.md"), { fields: { name }, body: "", version: null });
  }

  /** With a search, lists only the files whose text or fields contain it, in upper or lower case. */
  async listFiles(campaign: string, kind: Kind, search = ""): Promise<Entry[]> {
    const folder = await this.kindFolder(campaign, kind);
    const ids = await this.list(folder, (entry) =>
      entry.isFile() && entry.name.endsWith(".md") ? entry.name.slice(0, -3) : null,
    );
    const fileOf = (id: string) => path.join(folder, `${id}.md`);
    const wanted = search.toLowerCase();
    const matches = await Promise.all(ids.map(async (id) => !wanted || (await this.contains(fileOf(id), wanted))));
    return Promise.all(ids.filter((_, index) => matches[index]).map((id) => this.entry(id, fileOf(id))));
  }

  private async contains(file: string, wanted: string): Promise<boolean> {
    try {
      return ((await this.readText(file)) ?? "").toLowerCase().includes(wanted);
    } catch (error) {
      if (error instanceof StorageError) return false;
      throw error;
    }
  }

  async readFile(campaign: string, kind: Kind, id: string): Promise<StoredFile> {
    checkId(id);
    const file = path.join(await this.kindFolder(campaign, kind), `${id}.md`);
    return this.read(id, file);
  }

  async saveFile(campaign: string, kind: Kind, id: string, request: SaveRequest): Promise<StoredFile> {
    checkId(id);
    const folder = await this.kindFolder(campaign, kind);
    await mkdir(folder, { recursive: true });
    return this.write(id, path.join(folder, `${id}.md`), request);
  }

  /** Checks every part of the path, so a request can never leave the data folder. */
  private async kindFolder(campaign: string, kind: Kind): Promise<string> {
    checkId(campaign);
    if (!KINDS.includes(kind)) throw new StorageError(404, "Unknown kind of file.");
    const campaignFolder = path.join(this.root, campaign);
    try {
      await this.checkInside(campaignFolder);
    } catch (error) {
      if (hasCode(error, "ENOENT")) throw new StorageError(404, `There is no campaign "${campaign}".`);
      throw error;
    }
    const folder = path.join(campaignFolder, kind);
    try {
      await this.checkInside(folder);
    } catch (error) {
      if (!hasCode(error, "ENOENT")) throw error; // Created on the first save.
    }
    return folder;
  }

  /** The names are already checked, so only a symbolic link could lead outside. */
  private async checkInside(folder: string): Promise<void> {
    const expected = path.join(await realpath(this.root), path.relative(this.root, folder));
    if ((await realpath(folder)) !== expected) {
      throw new StorageError(403, "That folder is a link, and links are not followed.");
    }
  }

  private async list(
    folder: string,
    pick: (entry: { name: string; isFile(): boolean; isDirectory(): boolean }) => string | null,
  ): Promise<string[]> {
    try {
      const entries = await readdir(folder, { withFileTypes: true });
      return entries
        .map(pick)
        .filter((id): id is string => id !== null && isId(id))
        .sort();
    } catch (error) {
      if (hasCode(error, "ENOENT")) return [];
      throw error;
    }
  }

  private async entry(id: string, file: string): Promise<Entry> {
    try {
      const { fields } = await this.read(id, file);
      const name = [fields.name, fields.title].find((value) => typeof value === "string" && value !== "");
      return { id, name: (name as string | undefined) ?? id, fields };
    } catch (error) {
      if (error instanceof StorageError && error.statusCode === 404) return { id, name: id, fields: {} };
      if (error instanceof StorageError) return { id, name: id, fields: {}, error: error.message };
      throw error;
    }
  }

  private async read(id: string, file: string): Promise<StoredFile> {
    const text = await this.readText(file);
    if (text === null) throw new StorageError(404, `There is no file "${id}".`);
    try {
      return { id, ...parseMarkdown(text), version: versionOf(text) };
    } catch (error) {
      if (error instanceof MarkdownFormatError) throw new StorageError(422, error.message);
      throw error;
    }
  }

  private async readText(file: string): Promise<string | null> {
    try {
      if (!(await lstat(file)).isFile()) throw new StorageError(403, "Only regular files can be opened.");
      return await readFile(file, "utf8");
    } catch (error) {
      if (hasCode(error, "ENOENT")) return null;
      throw error;
    }
  }

  private write(id: string, file: string, request: SaveRequest): Promise<StoredFile> {
    return this.inOrder(file, async () => {
      const current = await this.readText(file);
      const currentVersion = current === null ? null : versionOf(current);
      if (currentVersion !== request.version) {
        throw new StorageError(409, `"${id}" was changed or created somewhere else. Reload it before saving.`);
      }
      const text = formatMarkdown(request.fields, request.body, current);
      await replaceFile(file, text);
      return { id, fields: request.fields, body: request.body, version: versionOf(text) };
    });
  }

  /** Runs the writes to one file one after another. */
  private async inOrder<T>(file: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(file) ?? Promise.resolve();
    const result = previous.then(task, task);
    this.queues.set(file, result);
    try {
      return await result;
    } finally {
      if (this.queues.get(file) === result) this.queues.delete(file);
    }
  }
}

/** Writes a complete temporary file, then swaps it in, so readers see the old or the new text. */
async function replaceFile(file: string, text: string): Promise<void> {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, "wx");
    try {
      await handle.writeFile(text, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

function isId(id: string): boolean {
  return id.length <= MAX_ID_LENGTH && ID.test(id);
}

function checkId(id: string): void {
  if (!isId(id)) {
    throw new StorageError(400, "Ids may only use lowercase letters, numbers and single dashes.");
  }
}

function versionOf(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

function hasCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === code;
}
