import { formatMarkdown } from "../shared/markdown.js";
import { API_VERSION, type Campaign, type Fields, isPicture, type LinkInfo, type RegisterEntry } from "../shared/types.js";
import { ApiError, type Files, serverApi, toId } from "../web/api.js";
import {
  addCharacter, addressOf, type Character, files, keepCopy, knownAddress, type Link, newCharacter, readFolder, readServers, removeCharacter, renameCharacter,
  saveLink, saveServer, type Server,
} from "./files.js";

/*
 * Connects characters on this device with campaigns on servers. The sheet and the notes name a campaign by the folder of
 * the character that is played in it, with a mark in front, and `everywhere` sends their requests to its server.
 */
const MARK = "~";
export const campaignOf = (folder: string) => MARK + folder;

interface Played {
  link: Link;
  /** The file name of the character, which is the same here and there. */
  id: string;
}

const played = new Map<string, Played>();
let servers: Map<string, Server> | undefined;

const loadServers = async () => (servers ??= await readServers());

/** Has to come before a character's campaign is shown. */
export async function connect({ folder, id, link }: Character): Promise<void> {
  await loadServers();
  if (link) played.set(folder, { link, id });
}

export const usernameAt = (address: string) => servers?.get(address)?.username ?? null;
export const knownServers = async () => [...(await loadServers()).keys()];

/** Runs when a server no longer accepts the sign-in of this device. */
const signedOut = new Set<(address: string) => void>();
export function onSignedOut(listener: (address: string) => void): () => void {
  signedOut.add(listener);
  return () => void signedOut.delete(listener);
}

export class Unreachable extends Error {}

/** Browsers that ask before a page may reach a private address know one of these names. */
async function localNetworkIs(wanted: PermissionState): Promise<boolean> {
  for (const name of ["local-network", "local-network-access"]) {
    const state = await navigator.permissions?.query({ name: name as PermissionName }).then(({ state }) => state, () => null);
    if (state === wanted) return true;
  }
  return false;
}

async function whyUnreachable(address: string): Promise<string> {
  if (await localNetworkIs("denied")) {
    return "The browser does not let the app connect. Allow it to reach your local network in the browser's settings for this app, then try again.";
  }
  return `${new URL(address).host} does not answer. Check that Tailscale is on and that the DM's computer is running, with the newest Evenguard.`;
}

const serverAt = (address: string) =>
  serverApi(address, async (url, init) => {
    const token = servers?.get(address)?.token;
    // The browser may ask the player first, and the request waits for the answer.
    const isSlow = init.body instanceof Blob || (await localNetworkIs("prompt"));
    const signal = AbortSignal.timeout(isSlow ? 90_000 : 15_000);
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal, credentials: "omit", headers: { ...(init.headers as Record<string, string>), ...(token && { Authorization: `Bearer ${token}` }) } });
    } catch {
      throw new Unreachable(await whyUnreachable(address));
    }
    if (response.status === 401 && token && !/\/api\/(sign-in|links\/)/.test(url)) {
      for (const listener of signedOut) listener(address);
      throw new ApiError(401, "You are signed out.");
    }
    return response;
  });

function campaign(name: string) {
  const folder = name.slice(MARK.length);
  const found = played.get(folder);
  if (!found) throw new ApiError(404, "This character is in no campaign.");
  return { folder, id: found.id, server: serverAt(found.link.address), at: found.link.campaign };
}

/** The pictures that a character shows. */
function picturesIn({ portrait, pictures }: Fields): string[] {
  const listed = Array.isArray(pictures) ? pictures.map((entry: unknown) => (entry as { file?: unknown } | null)?.file) : [];
  return [...new Set([portrait, ...listed].filter(isPicture))];
}

/** Fetches what the device's copy of a character lacks. */
async function copyPictures(name: string, fields: Fields): Promise<void> {
  const { folder, id, server, at } = campaign(name);
  for (const file of picturesIn(fields)) {
    if (!knownAddress(`${folder}/characters/${id}/${file}`)) await files.addPicture(folder, "characters", id, await server.readPicture(at, "characters", id, file));
  }
}

const fetching = new Map<string, Promise<string>>();

const remote: Files = {
  listFiles: async (name, kind, search) => {
    const { server, at } = campaign(name);
    return server.listFiles(at, kind, search);
  },

  async readFile(name, kind, id) {
    const { server, at, folder, id: own } = campaign(name);
    const file = await server.readFile(at, kind, id);
    if (kind === "characters" && id === own) {
      await keepCopy(folder, id, file);
      void copyPictures(name, file.fields).catch(() => {});
    }
    return file;
  },

  async saveFile(name, kind, id, request) {
    const { server, at, folder, id: own } = campaign(name);
    const file = await server.saveFile(at, kind, id, request);
    if (kind === "characters" && id === own) await keepCopy(folder, id, file);
    return file;
  },

  async listRegister(name) {
    const { server, at, id: own } = campaign(name);
    // The player's other characters have their own place in the app.
    return (await server.listRegister(at)).map((entry) => ({ ...entry, canOpen: entry.id === own }));
  },

  async addPicture(name, kind, id, picture) {
    const { server, at, folder, id: own } = campaign(name);
    const added = await server.addPicture(at, kind, id, picture);
    if (kind === "characters" && id === own) await files.addPicture(folder, kind, id, picture);
    else addressOf(`${name}/${kind}/${id}/${added.file}`, picture);
    return added;
  },

  async removePicture(name, kind, id, file) {
    const { server, at, folder, id: own } = campaign(name);
    await server.removePicture(at, kind, id, file);
    if (kind === "characters" && id === own) await files.removePicture(folder, kind, id, file);
  },

  // A picture's address cannot carry the sign-in, so the app fetches the picture itself.
  pictureUrl(name, kind, id, file) {
    const { server, at, folder } = campaign(name);
    const path = `${name}/${kind}/${id}/${file}`;
    const known = knownAddress(`${folder}/${kind}/${id}/${file}`) ?? knownAddress(path);
    if (known) return known;
    let running = fetching.get(path);
    if (!running) {
      running = server.readPicture(at, kind, id, file).then((picture) => addressOf(path, picture)).finally(() => fetching.delete(path));
      fetching.set(path, running);
    }
    return running;
  },
};

const placeOf = (name: string): Files => (name.startsWith(MARK) ? remote : files);

/** Sends each request to the device or to a server, depending on the campaign. */
export const everywhere: Files = {
  listFiles: (name, ...rest) => placeOf(name).listFiles(name, ...rest),
  readFile: (name, ...rest) => placeOf(name).readFile(name, ...rest),
  saveFile: (name, ...rest) => placeOf(name).saveFile(name, ...rest),
  listRegister: (name) => placeOf(name).listRegister(name),
  addPicture: (name, ...rest) => placeOf(name).addPicture(name, ...rest),
  removePicture: (name, ...rest) => placeOf(name).removePicture(name, ...rest),
  pictureUrl: (name, ...rest) => placeOf(name).pictureUrl(name, ...rest),
};

/** Reads an invite link, or only the address of a server. */
export function readAddress(text: string): { address: string; invite: string | null } {
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
  } catch {
    throw new Error("That is not a link. Paste the whole invite link from your DM.");
  }
  const isHere = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isHere)) throw new Error("The link has to start with https. Ask your DM for one with the server's private address.");
  const token = url.hash.startsWith("#link=") ? url.hash.slice("#link=".length) : null;
  if (token && !token.startsWith("invite.")) throw new Error("This link is for a password. Open it in the browser.");
  return { address: url.origin, invite: token };
}

/** Says who is signed in there, and what the invite is for. */
export async function greet(address: string, invite: string | null): Promise<{ username: string | null; link: LinkInfo | null }> {
  await loadServers();
  const server = serverAt(address);
  const { username, apiVersion } = await server.me();
  if (apiVersion !== API_VERSION) {
    throw new Error(apiVersion > API_VERSION ? "This app is older than the server. Close it and open it again while you are online to update it." : "The server is too old for this app. Ask your DM to update it.");
  }
  return { username, link: invite === null ? null : await server.checkLink(invite) };
}

async function remember(address: string, token: string | undefined): Promise<void> {
  if (!token) throw new Error("The server did not accept the sign-in.");
  const server = { address, token, username: token.split(".")[0]! };
  await saveServer(server);
  (await loadServers()).set(address, server);
}

export async function signIn(address: string, username: string, password: string): Promise<void> {
  await remember(address, (await serverAt(address).signIn(username, password, true)).token);
}

/** Uses an invite, with a new account or the one that is signed in. Answers with the id of the campaign. */
export async function useInvite(address: string, invite: string, account?: { username: string; password: string }): Promise<string> {
  const { token, campaign } = await serverAt(address).useLink(invite, { ...account, wantsToken: true });
  if (account) await remember(address, token);
  return campaign!;
}

export const listCampaigns = async (address: string): Promise<Campaign[]> => (await serverAt(address).listCampaigns()).filter(({ role }) => role === "player");

/** The player's characters in a campaign that are not on this device yet. */
export async function listThere(address: string, campaign: string, here: Character[]): Promise<RegisterEntry[]> {
  const known = new Set(here.filter(({ link }) => link?.address === address && link.campaign === campaign).map(({ id }) => id));
  return (await serverAt(address).listRegister(campaign)).filter(({ id, canOpen }) => canOpen && !known.has(id));
}

interface Place {
  address: string;
  campaign: Campaign;
}

const linkTo = ({ address, campaign }: Place, complete: boolean): Link => ({ address, campaign: campaign.id, name: campaign.name, complete });

/** Brings a character from this device into a campaign, and answers with its folder. */
export async function bring({ folder, id, name }: Pick<Character, "folder" | "id" | "name">, place: Place): Promise<string> {
  const server = serverAt(place.address);
  const { fields: all, body } = await files.readFile(folder, "characters", id);
  const { owner: _, revealed: __, ...fields } = all;
  const base = (toId(name) || "character").slice(0, 70).replace(/-+$/, "");
  for (let number = 1; ; number++) {
    const next = number === 1 ? base : `${base}-${number}`;
    try {
      const file = await server.saveFile(place.campaign.id, "characters", next, { fields, body, version: null });
      await renameCharacter(folder, id, next);
      await saveLink(folder, linkTo(place, false));
      await keepCopy(folder, next, file);
      break;
    } catch (problem) {
      // Someone else's character has that file name.
      if (!(problem instanceof ApiError && problem.status === 409) || number === 50) throw problem;
    }
  }
  return folder;
}

export async function bringNew(name: string, place: Place): Promise<string> {
  const folder = await newCharacter(name);
  try {
    return await bring({ folder, id: toId(name) || "character", name }, place);
  } catch (problem) {
    await removeCharacter(folder);
    throw problem;
  }
}

/** Puts a character that is already in the campaign on this device too. */
export async function fetchCharacter({ id, name }: RegisterEntry, place: Place): Promise<string> {
  const { fields, body } = await serverAt(place.address).readFile(place.campaign.id, "characters", id);
  const folder = await addCharacter(name, { texts: new Map([[`characters/${id}`, formatMarkdown(fields, body)]]), pictures: new Map() });
  await saveLink(folder, linkTo(place, true));
  return folder;
}

/** Sends the pictures that the server may still lack. Sending one twice does no harm. */
export async function sendPictures({ folder, id, link }: Character): Promise<void> {
  if (!link || link.complete) return;
  for (const [path, picture] of (await readFolder(folder)).pictures) {
    if (path.startsWith(`characters/${id}/`)) await serverAt(link.address).addPicture(link.campaign, "characters", id, picture);
  }
  await saveLink(folder, { ...link, complete: true });
}

/** Ends the connection. The character stays here as it is now, and the campaign keeps its copy. */
export async function leave({ folder, id }: Character): Promise<void> {
  try {
    const { fields } = await everywhere.readFile(campaignOf(folder), "characters", id);
    await copyPictures(campaignOf(folder), fields);
  } catch {
    // Then the copy from the last time it was open has to do.
  }
  const { fields, body } = await files.readFile(folder, "characters", id);
  const { owner: _, revealed: __, ...rest } = fields;
  await keepCopy(folder, id, { fields: rest, body });
  await saveLink(folder, null);
  played.delete(folder);
}
