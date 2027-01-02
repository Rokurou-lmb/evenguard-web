import type { Campaign, Entry, Fields, Kind, Link, LinkInfo, Me, Members, RegisterEntry, SaveRequest, SignedIn, StoredFile, Theme } from "../shared/types.js";

/** An answer from the server that is not a success. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const campaignPath = (campaign: string) => `/campaigns/${encodeURIComponent(campaign)}`;
const filePath = (campaign: string, kind: Kind, id: string) =>
  `${campaignPath(campaign)}/${kind}/${encodeURIComponent(id)}`;
const memberPath = (campaign: string, username: string) =>
  `${campaignPath(campaign)}/members/${encodeURIComponent(username)}`;

/** The calls to a server. Without an address, it is the one that this page came from. */
export function serverApi(address = "", send: (url: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init)) {
  const call = async <T>(path: string, method = "GET", body?: unknown): Promise<T> => {
    const response = await send(`${address}/api${path}`, {
      method,
      ...(body instanceof Blob
        ? { headers: { "Content-Type": body.type }, body }
        : body === undefined
          ? {}
          : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const problem = (await response.json().catch(() => null)) as { message?: string } | null;
      throw new ApiError(response.status, problem?.message ?? `The server answered with ${response.status}.`);
    }
    return (await response.json()) as T;
  };

  return {
    me: () => call<Me>("/me"),
    setTheme: (theme: Theme | null) => call("/me/theme", "PUT", { theme }),
    signIn: (username: string, password: string, wantsToken?: boolean) => call<SignedIn>("/sign-in", "POST", { username, password, wantsToken }),
    signOut: () => call("/sign-out", "POST"),
    checkLink: (token: string) => call<LinkInfo>("/links/check", "POST", { token }),
    /** Without a password, the person who is signed in joins the campaign. */
    useLink: (token: string, account: { username?: string; password?: string; wantsToken?: boolean } = {}) =>
      call<SignedIn>("/links/use", "POST", { token, ...account }),
    listMembers: (campaign: string) => call<Members>(`${campaignPath(campaign)}/members`),
    createInvite: (campaign: string) => call<Link>(`${campaignPath(campaign)}/invites`, "POST"),
    createReset: (campaign: string, username: string) => call<Link>(`${memberPath(campaign, username)}/reset`, "POST"),
    removePlayer: (campaign: string, username: string) => call(memberPath(campaign, username), "DELETE"),
    listCampaigns: () => call<Campaign[]>("/campaigns"),
    createCampaign: (id: string, name: string) => call<StoredFile>("/campaigns", "POST", { id, name }),
    /** With a search, lists only the files whose fields or text contain it. */
    listFiles: (campaign: string, kind: Kind, search = "") =>
      call<Entry[]>(`${campaignPath(campaign)}/${kind}${search && `?q=${encodeURIComponent(search)}`}`),
    readFile: (campaign: string, kind: Kind, id: string) => call<StoredFile>(filePath(campaign, kind, id)),
    saveFile: (campaign: string, kind: Kind, id: string, request: SaveRequest) =>
      call<StoredFile>(filePath(campaign, kind, id), "PUT", request),
    listRegister: (campaign: string) => call<RegisterEntry[]>(`${campaignPath(campaign)}/register`),
    addPicture: (campaign: string, kind: Kind, id: string, picture: Blob) =>
      call<{ file: string }>(`${filePath(campaign, kind, id)}/pictures`, "POST", picture),
    removePicture: (campaign: string, kind: Kind, id: string, file: string) =>
      call(`${filePath(campaign, kind, id)}/pictures/${file}`, "DELETE"),
    readPicture: async (campaign: string, kind: Kind, id: string, file: string): Promise<Blob> => {
      const response = await send(`${address}/api${filePath(campaign, kind, id)}/pictures/${file}`, {});
      if (!response.ok) throw new ApiError(response.status, "This picture can't be loaded.");
      return response.blob();
    },
    /** The player app has to fetch some pictures first. */
    pictureUrl: (campaign: string, kind: Kind, id: string, file: string): string | Promise<string> => `${address}/api${filePath(campaign, kind, id)}/pictures/${file}`,
  };
}

const server = serverApi();
export type Api = typeof server;
/** What the sheet and the notes need. The player app keeps these files on the device instead. */
export type Files = Pick<Api, "listFiles" | "readFile" | "saveFile" | "listRegister" | "addPicture" | "removePicture" | "pictureUrl">;

export let api: Api = server;

/** Keeps files somewhere else than on the server. */
export function keepFilesIn(files: Files): void {
  api = { ...server, ...files };
}

/** Changes fields of a character and leaves the rest of its file as it is. */
export async function changeCharacter(campaign: string, id: string, change: (fields: Fields) => Fields): Promise<void> {
  const { fields, body, version } = await api.readFile(campaign, "characters", id);
  await api.saveFile(campaign, "characters", id, { fields: change(fields), body, version });
}

export const createCharacter = (campaign: string, id: string, name: string) =>
  api.saveFile(campaign, "characters", id, { fields: { name }, body: "", version: null });

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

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
