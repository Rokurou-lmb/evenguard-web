import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rm } from "node:fs/promises";
import path from "node:path";
import type { Entry, Fields, Kind, Role, SaveRequest, StoredFile } from "../shared/types.js";
import { isPicture, KINDS } from "../shared/types.js";
import { checkId, hasCode, isId, MarkdownFiles, replaceFile, StorageError } from "./files.js";

/**
 * Reads and writes the Markdown files:
 *
 *   <root>/<campaign>/campaign.md
 *   <root>/<campaign>/characters/<id>.md
 *   <root>/<campaign>/sessions/<id>.md
 *   <root>/<campaign>/dm-notes/<id>.md
 *   <root>/<campaign>/pictures/<kind>/<id>/<hash of the content>.<jpg, png, webp or gif>
 */
export class Storage extends MarkdownFiles {
  private readonly root: string;

  constructor(root: string) {
    super();
    this.root = path.resolve(root);
  }

  async listCampaigns(): Promise<Entry[]> {
    const names = await this.list(this.root, (entry) => (entry.isDirectory() ? entry.name : null));
    return Promise.all(names.map((id) => this.entry(id, path.join(this.root, id, "campaign.md"))));
  }

  async createCampaign(id: string, name: string, dm: string): Promise<StoredFile> {
    checkId(id);
    const folder = path.join(this.root, id);
    await mkdir(this.root, { recursive: true });
    try {
      await mkdir(folder);
    } catch (error) {
      if (hasCode(error, "EEXIST")) throw new StorageError(409, `The campaign "${id}" already exists.`);
      throw error;
    }
    return this.write(id, path.join(folder, "campaign.md"), {
      fields: { type: "campaign", format: 1, name, dm, players: [] },
      body: "",
      version: null,
    });
  }

  async readCampaign(id: string): Promise<StoredFile> {
    checkId(id);
    const folder = path.join(this.root, id);
    try {
      await this.checkInside(folder);
    } catch (error) {
      if (hasCode(error, "ENOENT")) throw new StorageError(404, `There is no campaign "${id}".`);
      throw error;
    }
    return this.read(id, path.join(folder, "campaign.md"));
  }

  /** Changes fields of campaign.md. Starts again when someone else saved the file in between. */
  async changeCampaign(id: string, change: (fields: Fields) => Fields): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      const { fields, body, version } = await this.readCampaign(id);
      try {
        await this.write(id, path.join(this.root, id, "campaign.md"), { fields: change(fields), body, version });
        return;
      } catch (error) {
        if (!(error instanceof StorageError && error.statusCode === 409) || attempt === 5) throw error;
      }
    }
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

  /** Saves a picture that belongs to a file and answers with its name. The same picture is kept only once. */
  async savePicture(campaign: string, kind: Kind, id: string, content: Buffer): Promise<string> {
    const extension = pictureType(content);
    if (!extension) throw new StorageError(415, "Use a JPEG, PNG, WebP or GIF picture.");
    await this.readFile(campaign, kind, id);
    const folder = await this.pictureFolder(campaign, kind, id);
    await mkdir(folder, { recursive: true });
    const name = `${createHash("sha256").update(content).digest("hex").slice(0, 32)}.${extension}`;
    await replaceFile(path.join(folder, name), content, 0o666);
    return name;
  }

  async readPicture(campaign: string, kind: Kind, id: string, name: string): Promise<Buffer> {
    const missing = new StorageError(404, "There is no such picture.");
    if (!isPicture(name)) throw missing;
    const file = path.join(await this.pictureFolder(campaign, kind, id), name);
    try {
      if (!(await lstat(file)).isFile()) throw missing;
      return await readFile(file);
    } catch (error) {
      throw hasCode(error, "ENOENT") ? missing : error;
    }
  }

  async removePicture(campaign: string, kind: Kind, id: string, name: string): Promise<void> {
    if (isPicture(name)) await rm(path.join(await this.pictureFolder(campaign, kind, id), name), { force: true });
  }

  private async pictureFolder(campaign: string, kind: Kind, id: string): Promise<string> {
    checkId(id);
    let folder = path.dirname(await this.kindFolder(campaign, kind));
    for (const part of ["pictures", kind, id]) {
      folder = path.join(folder, part);
      try {
        await this.checkInside(folder);
      } catch (error) {
        if (!hasCode(error, "ENOENT")) throw error; // Created with the first picture.
      }
    }
    return folder;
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
}

/** Goes by the content, because a browser only guesses the type from the file name. */
function pictureType(content: Buffer): string | null {
  const starts = (text: string, at = 0) => content.toString("latin1", at, at + text.length) === text;
  if (starts("\xff\xd8\xff")) return "jpg";
  if (starts("\x89PNG\r\n\x1a\n")) return "png";
  if (starts("GIF87a") || starts("GIF89a")) return "gif";
  return starts("RIFF") && starts("WEBP", 8) ? "webp" : null;
}

/** What someone is in a campaign, going by its campaign.md, or null for someone who is not in it. */
export function roleIn(campaign: Fields, username: string): Role | null {
  if (nameIn(campaign.dm) === username) return "dm";
  return playersOf(campaign).includes(username) ? "player" : null;
}

export function playersOf(campaign: Fields): string[] {
  const { players } = campaign;
  return (Array.isArray(players) ? players : [players]).map(nameIn).filter((name) => name !== null);
}

/** Someone may have written a name such as 1234 by hand, which YAML reads as a number. */
export function nameIn(value: unknown): string | null {
  return (typeof value === "string" && value !== "") || typeof value === "number" ? String(value) : null;
}
