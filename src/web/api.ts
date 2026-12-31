import type { Entry, Kind, SaveRequest, StoredFile } from "../shared/types.js";

/** An answer from the server that is not a success. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/campaigns${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(response.status, problem?.message ?? `The server answered with ${response.status}.`);
  }
  return (await response.json()) as T;
}

const filePath = (campaign: string, kind: Kind, id: string) =>
  `/${encodeURIComponent(campaign)}/${kind}/${encodeURIComponent(id)}`;

export const api = {
  listCampaigns: () => call<Entry[]>(""),
  createCampaign: (id: string, name: string) => call<StoredFile>("", "POST", { id, name }),
  /** With a search, lists only the files whose fields or text contain it. */
  listFiles: (campaign: string, kind: Kind, search = "") =>
    call<Entry[]>(`/${encodeURIComponent(campaign)}/${kind}${search && `?q=${encodeURIComponent(search)}`}`),
  readFile: (campaign: string, kind: Kind, id: string) => call<StoredFile>(filePath(campaign, kind, id)),
  saveFile: (campaign: string, kind: Kind, id: string, request: SaveRequest) =>
    call<StoredFile>(filePath(campaign, kind, id), "PUT", request),
};

/** Turns a name such as "Éowyn of Rohan" into a file name such as "eowyn-of-rohan". */
export function toId(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ß/g, "ss")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 80)
    .replace(/^-+|-+$/g, "");
}
