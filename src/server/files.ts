import { createHash, randomUUID } from "node:crypto";
import { lstat, open, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { SaveRequest, StoredFile } from "../shared/types.js";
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

/** Reads and writes single Markdown files safely. The caller decides which path is allowed. */
export class MarkdownFiles {
  private readonly queues = new Map<string, Promise<unknown>>();

  /** The mode is the permission of new files. */
  constructor(private readonly mode = 0o666) {}

  protected async read(id: string, file: string): Promise<StoredFile> {
    const text = await this.readText(file);
    if (text === null) throw new StorageError(404, `There is no file "${id}".`);
    try {
      return { id, ...parseMarkdown(text), version: versionOf(text) };
    } catch (error) {
      if (error instanceof MarkdownFormatError) throw new StorageError(422, error.message);
      throw error;
    }
  }

  protected async readText(file: string): Promise<string | null> {
    try {
      if (!(await lstat(file)).isFile()) throw new StorageError(403, "Only regular files can be opened.");
      return await readFile(file, "utf8");
    } catch (error) {
      if (hasCode(error, "ENOENT")) return null;
      throw error;
    }
  }

  protected write(id: string, file: string, request: SaveRequest): Promise<StoredFile> {
    return this.inOrder(file, async () => {
      const current = await this.readText(file);
      const currentVersion = current === null ? null : versionOf(current);
      if (currentVersion !== request.version) {
        throw new StorageError(409, `"${id}" was changed or created somewhere else. Reload it before saving.`);
      }
      const text = formatMarkdown(request.fields, request.body, current);
      await replaceFile(file, text, this.mode);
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

/** Writes a complete temporary file, then swaps it in, so readers see the old or the new content. */
export async function replaceFile(file: string, content: string | Uint8Array, mode: number): Promise<void> {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, "wx", mode);
    try {
      await handle.writeFile(content);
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

export function isId(id: string): boolean {
  return id.length <= MAX_ID_LENGTH && ID.test(id);
}

export function checkId(id: string): void {
  if (!isId(id)) {
    throw new StorageError(400, "Ids may only use lowercase letters, numbers and single dashes.");
  }
}

function versionOf(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export function hasCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === code;
}
