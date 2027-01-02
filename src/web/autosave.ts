import { isEqual } from "../shared/equal.js";
import type { Fields, SaveRequest, StoredFile } from "../shared/types.js";

export interface Draft {
  fields: Fields;
  body: string;
}

export interface SaveState {
  draft: Draft;
  status: "saved" | "waiting" | "saving" | "failed" | "conflict";
  /** Why the last save failed. */
  problem?: string;
  /** In a conflict, the file as it is on the server now, or null when it was deleted. */
  theirs?: StoredFile | null;
  /** Goes up when the draft is replaced by something the writer did not type. */
  revision: number;
}

interface Server {
  save: (request: SaveRequest) => Promise<StoredFile>;
  /** Returns null when the file does not exist. */
  read: () => Promise<StoredFile | null>;
  isConflict: (problem: unknown) => boolean;
}

/** Saves a draft in the background, one save at a time, and never drops what the writer typed. */
export class Autosave {
  private state: SaveState;
  private version: string | null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    file: StoredFile,
    private readonly server: Server,
    private readonly delay = 800,
    private readonly retryDelay = 5000,
  ) {
    this.version = file.version;
    this.state = { draft: { fields: file.fields, body: file.body }, status: "saved", revision: 0 };
  }

  readonly getState = () => this.state;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  edit(change: Partial<Draft>): void {
    const draft = { ...this.state.draft, ...change };
    if (this.state.status === "conflict") return this.set({ draft });
    this.set({ draft, status: this.running ? "saving" : "waiting", problem: undefined });
    this.schedule(this.delay);
  }

  /** Saves what is waiting now. Answers whether everything is on the server. */
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    while (this.state.status !== "saved" && this.state.status !== "conflict") {
      await (this.running ??= this.saveOnce().finally(() => (this.running = null)));
      if (this.getState().status === "failed") break;
    }
    return this.state.status === "saved";
  }

  /** Ends a conflict with the text to keep. */
  resolve(keep: "mine" | "theirs" | "both"): void {
    const { theirs, draft, status, revision } = this.state;
    if (status !== "conflict") return;
    this.version = theirs?.version ?? null;
    if (keep === "theirs" && theirs) {
      const { fields, body } = theirs;
      return this.set({ draft: { fields, body }, status: "saved", theirs: undefined, revision: revision + 1 });
    }
    const body = keep === "both" && theirs ? `${draft.body.trimEnd()}\n\n## Other version\n\n${theirs.body}` : draft.body;
    this.set({ draft: { ...draft, body }, status: "waiting", theirs: undefined, revision: revision + 1 });
    void this.flush();
  }

  private async saveOnce(): Promise<void> {
    const { draft } = this.state;
    this.set({ status: "saving", problem: undefined });
    try {
      this.accept(draft, await this.server.save({ ...draft, version: this.version }));
    } catch (problem) {
      if (!this.server.isConflict(problem)) return this.fail(problem);
      try {
        const theirs = await this.server.read();
        // An earlier save can have arrived although its answer was lost.
        if (theirs && theirs.body === draft.body && isEqual(theirs.fields, draft.fields)) return this.accept(draft, theirs);
        this.set({ status: "conflict", theirs });
      } catch (readProblem) {
        this.fail(readProblem);
      }
    }
  }

  private accept(sent: Draft, file: StoredFile): void {
    this.version = file.version;
    // The writer may have typed on while the save was running.
    const done = this.state.draft === sent;
    this.set({ status: done ? "saved" : "waiting" });
    if (!done) this.schedule(this.delay);
  }

  private fail(problem: unknown): void {
    this.set({ status: "failed", problem: problem instanceof Error ? problem.message : String(problem) });
    this.schedule(this.retryDelay);
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  private set(change: Partial<SaveState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}
