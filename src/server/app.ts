import { existsSync } from "node:fs";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type { Campaign, Entry, Kind, LinkInfo, Me, Members, RegisterEntry, Role, SaveRequest, SignedIn, StoredFile } from "../shared/types.js";
import { API_VERSION, isPicture, isTheme, KINDS, MAX_PICTURE_MB } from "../shared/types.js";
import { type Accounts, SIGN_IN_DAYS } from "./accounts.js";
import { StorageError } from "./files.js";
import { nameIn, playersOf, roleIn, Storage } from "./storage.js";

interface Options {
  dataDir: string;
  accounts: Accounts;
  /** Folder with the built page. Left out in development, where Vite serves it. */
  webDir?: string;
  logger?: boolean;
  /** Websites with the player app, which may send requests from there. They get no cookies. */
  playerApps?: string[];
}

declare module "fastify" {
  interface FastifyRequest {
    /** Who is asking. Set for every route behind the access check. */
    username: string;
    /** What they are in the campaign of the address. Set for every route with a campaign. */
    role: Role;
  }
  interface FastifyContextConfig {
    dmOnly?: boolean;
  }
}

const fileParams = {
  type: "object",
  properties: { kind: { type: "string", enum: KINDS } },
};

const text = { type: "string", maxLength: 500 };
const bodyOf = (required: string[], optional: string[] = []) => ({
  body: {
    type: "object",
    required,
    properties: { ...Object.fromEntries([...required, ...optional].map((name) => [name, text])), wantsToken: { type: "boolean" } },
  },
});

const COOKIE = "evenguard";
const dmOnly = { config: { dmOnly: true } };

export async function buildApp({ dataDir, accounts, webDir, logger = false, playerApps = [] }: Options): Promise<FastifyInstance> {
  // Wrong types are refused instead of converted.
  const app = Fastify({ logger, ajv: { customOptions: { coerceTypes: false } } });
  const storage = new Storage(dataDir);
  app.decorateRequest("username", "");
  app.decorateRequest("role", "player");
  app.addHook("onSend", async (request, reply) => {
    if (request.url.startsWith("/api/") && !reply.hasHeader("Cache-Control")) reply.header("Cache-Control", "no-store");
  });

  app.addHook("onRequest", async (request, reply) => {
    const { origin } = request.headers;
    if (!request.url.startsWith("/api/")) return;
    reply.header("Vary", "Origin");
    if (origin && playerApps.includes(origin)) reply.header("Access-Control-Allow-Origin", origin);
  });
  // Browsers ask this before a request from another website.
  app.options("/api/*", async (_, reply) =>
    reply
      .header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE")
      .header("Access-Control-Allow-Headers", "Authorization, Content-Type")
      .header("Access-Control-Max-Age", "600")
      .code(204)
      .send(),
  );

  addSignIn(app, accounts, storage);

  // Everything in here needs a signed-in user, and a role in the campaign that the address names.
  await app.register(async (routes) => {
    routes.addHook("onRequest", async (request) => {
      const username = await accounts.whoIs(tokenOf(request));
      if (!username) {
        throw new StorageError(401, "You are signed out. Sign in again in another tab, and this page will go on.");
      }
      request.username = username;

      const { campaign, kind } = request.params as { campaign?: string; kind?: Kind };
      if (campaign === undefined) return;
      const role = roleIn((await storage.readCampaign(campaign)).fields, username);
      // Someone outside the campaign gets the same answer as when it does not exist.
      if (!role) throw new StorageError(404, `There is no campaign "${campaign}".`);
      if (role !== "dm" && (kind === "dm-notes" || request.routeOptions.config.dmOnly)) {
        throw new StorageError(403, "Only the DM can do that.");
      }
      request.role = role;
    });
    addTheme(routes, accounts);
    addCampaigns(routes, storage);
    addFiles(routes, storage);
    addPictures(routes, storage);
    addMembers(routes, storage, accounts);
  });

  if (webDir && existsSync(webDir)) await app.register(fastifyStatic, { root: webDir, redirect: true });

  return app;
}

function tokenOf(request: FastifyRequest): string | undefined {
  const { authorization } = request.headers;
  if (authorization?.startsWith("Bearer ")) return authorization.slice("Bearer ".length);
  const cookies = (request.headers.cookie ?? "").split(";").map((cookie) => cookie.trim());
  return cookies.find((cookie) => cookie.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
}

function setCookie(request: FastifyRequest, reply: FastifyReply, token: string | null): void {
  // Tailscale Serve and other proxies say in this header that the visitor uses HTTPS.
  const secure = request.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  const age = token === null ? 0 : SIGN_IN_DAYS * 24 * 60 * 60;
  reply.header("Set-Cookie", `${COOKIE}=${token ?? ""}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`);
}

/** The player app is on another website, where a cookie of this server does not work. */
function giveToken(request: FastifyRequest<{ Body: { wantsToken?: boolean } }>, reply: FastifyReply, token: string): SignedIn {
  if (request.body.wantsToken) return { token };
  setCookie(request, reply, token);
  return {};
}

/** The routes that work without being signed in. */
function addSignIn(app: FastifyInstance, accounts: Accounts, storage: Storage): void {
  app.get("/api/me", async (request): Promise<Me> => {
    const username = await accounts.whoIs(tokenOf(request));
    return {
      apiVersion: API_VERSION,
      username,
      theme: username === null ? null : await accounts.themeOf(username),
      needsSetup: await accounts.isEmpty(),
    };
  });

  app.post<{ Body: { username: string; password: string; wantsToken?: boolean } }>(
    "/api/sign-in",
    { schema: bodyOf(["username", "password"]) },
    async (request, reply) => giveToken(request, reply, await accounts.signIn(request.body.username, request.body.password)),
  );

  app.post("/api/sign-out", async (request, reply) => {
    const token = tokenOf(request);
    if (token) await accounts.signOut(token);
    setCookie(request, reply, null);
    return {};
  });

  app.post<{ Body: { token: string } }>("/api/links/check", { schema: bodyOf(["token"]) }, async ({ body }): Promise<LinkInfo> => {
    const link = await accounts.describe(body.token);
    if (link.kind !== "invite") return link;
    const { fields } = await storage.readCampaign(link.campaign);
    return { ...link, campaign: nameIn(fields.name) ?? link.campaign };
  });

  /** Without a password, the person who is signed in joins the campaign of an invite. */
  app.post<{ Body: { token: string; username?: string; password?: string; wantsToken?: boolean } }>(
    "/api/links/use",
    { schema: bodyOf(["token"], ["username", "password"]) },
    async (request, reply) => {
      const { token, password } = request.body;
      const link = await accounts.describe(token);
      if (link.kind === "reset") {
        return giveToken(request, reply, await accounts.useToReset(token, password ?? ""));
      }
      const isNew = password !== undefined || link.kind === "setup";
      const username = isNew ? (request.body.username ?? "").trim().toLowerCase() : await accounts.whoIs(tokenOf(request));
      if (username === null) throw new StorageError(401, "Sign in first, or choose a username and password.");
      const signIn = await accounts.useToJoin(token, username, isNew ? (password ?? "") : null, (used) =>
        used.kind === "invite" ? join(storage, used.campaign, username) : adoptCampaigns(storage, username),
      );
      return { ...(signIn && giveToken(request, reply, signIn)), ...(link.kind === "invite" && { campaign: link.campaign }) };
    },
  );
}

function addTheme(app: FastifyInstance, accounts: Accounts): void {
  const body = { type: "object", required: ["theme"], properties: { theme: { type: ["string", "null"] } } };
  app.put<{ Body: { theme: string | null } }>("/api/me/theme", { schema: { body } }, async ({ body: { theme }, username }) => {
    if (theme !== null && !isTheme(theme)) throw new StorageError(400, "There is no such theme.");
    await accounts.setTheme(username, theme);
    return {};
  });
}

async function join(storage: Storage, campaign: string, username: string): Promise<void> {
  await storage.changeCampaign(campaign, (fields) => {
    if (roleIn(fields, username)) throw new StorageError(400, "You are already in this campaign.");
    return { ...fields, players: [...playersOf(fields), username] };
  });
}

/** Campaigns from before there were accounts have no DM. They go to the first account. */
async function adoptCampaigns(storage: Storage, username: string): Promise<void> {
  for (const { id, fields, error } of await storage.listCampaigns()) {
    if (error || nameIn(fields.dm) !== null || Object.keys(fields).length === 0) continue;
    await storage.changeCampaign(id, (current) => ({ ...current, dm: username }));
  }
}

function addCampaigns(app: FastifyInstance, storage: Storage): void {
  app.get("/api/campaigns", async ({ username }): Promise<Campaign[]> =>
    (await storage.listCampaigns()).flatMap((campaign) => {
      const role = roleIn(campaign.fields, username);
      if (role === null) return [];
      // campaign.md can hold more than players may know, so they get only its name.
      return [role === "dm" ? { ...campaign, role } : { id: campaign.id, name: campaign.name, fields: {}, role }];
    }),
  );

  app.post<{ Body: { id: string; name: string } }>(
    "/api/campaigns",
    {
      schema: {
        body: {
          type: "object",
          required: ["id", "name"],
          properties: { id: { type: "string" }, name: { type: "string", minLength: 1, maxLength: 200 } },
        },
      },
    },
    async (request, reply) => {
      const campaign = await storage.createCampaign(request.body.id, request.body.name, request.username);
      return reply.code(201).send(campaign);
    },
  );
}

const owns = ({ fields }: Pick<Entry, "fields">, username: string) => nameIn(fields.owner) === username;

function addFiles(app: FastifyInstance, storage: Storage): void {
  app.get<{ Params: { campaign: string } }>("/api/campaigns/:campaign/register", (request) => readRegister(storage, request));

  /** Players see only their own characters. Everything else in here is already checked. */
  const isLimited = ({ role }: FastifyRequest, kind: Kind) => kind === "characters" && role !== "dm";

  app.get<{ Params: { campaign: string; kind: Kind }; Querystring: { q?: string } }>(
    "/api/campaigns/:campaign/:kind",
    { schema: { params: fileParams, querystring: { type: "object", properties: { q: { type: "string", maxLength: 200 } } } } },
    async (request) => {
      const { campaign, kind } = request.params;
      const files = await storage.listFiles(campaign, kind, request.query.q);
      return isLimited(request, kind) ? files.filter((file) => owns(file, request.username)) : files;
    },
  );

  app.get<{ Params: { campaign: string; kind: Kind; id: string } }>(
    "/api/campaigns/:campaign/:kind/:id",
    { schema: { params: fileParams } },
    async (request) => {
      const { campaign, kind, id } = request.params;
      if (isLimited(request, kind)) return readOwn(storage, campaign, id, request.username);
      return storage.readFile(campaign, kind, id);
    },
  );

  app.put<{ Params: { campaign: string; kind: Kind; id: string }; Body: SaveRequest }>(
    "/api/campaigns/:campaign/:kind/:id",
    {
      schema: {
        params: fileParams,
        body: {
          type: "object",
          required: ["fields", "body", "version"],
          properties: {
            fields: { type: "object" },
            body: { type: "string" },
            version: { type: ["string", "null"] },
          },
        },
      },
    },
    async (request) => {
      const { campaign, kind, id } = request.params;
      if (!isLimited(request, kind)) return storage.saveFile(campaign, kind, id, request.body);
      // A new file has no version, and saving refuses it when the name is taken.
      if (request.body.version !== null) {
        const current = await readOwn(storage, campaign, id, request.username);
        // Saving compares the version again, so the owner cannot change in between.
        if (current.version !== request.body.version) {
          throw new StorageError(409, `"${id}" was changed somewhere else. Reload it before saving.`);
        }
      }
      const fields = { ...request.body.fields, owner: request.username };
      return storage.saveFile(campaign, kind, id, { ...request.body, fields });
    },
  );
}

const PICTURE_MIME: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };

function addPictures(app: FastifyInstance, storage: Storage): void {
  type OfFile = { Params: { campaign: string; kind: Kind; id: string } };
  type OfPicture = { Params: { campaign: string; kind: Kind; id: string; picture: string } };
  const schema = { params: fileParams };

  app.addContentTypeParser(/^image\//, { parseAs: "buffer", bodyLimit: MAX_PICTURE_MB * 1024 * 1024 }, (_request, body, done) => done(null, body));

  /** The pictures of a file are for whoever may open the file. */
  async function checkAccess({ params, role, username }: FastifyRequest<OfFile>): Promise<void> {
    if (params.kind === "characters" && role !== "dm") await readOwn(storage, params.campaign, params.id, username);
  }

  app.post<OfFile & { Body: Buffer }>("/api/campaigns/:campaign/:kind/:id/pictures", { schema, bodyLimit: MAX_PICTURE_MB * 1024 * 1024 }, async (request) => {
    const { campaign, kind, id } = request.params;
    await checkAccess(request);
    if (!Buffer.isBuffer(request.body)) throw new StorageError(415, "Send a picture.");
    return { file: await storage.savePicture(campaign, kind, id, request.body) };
  });

  app.get<OfPicture>("/api/campaigns/:campaign/:kind/:id/pictures/:picture", { schema }, async (request, reply) => {
    const { campaign, kind, id, picture } = request.params;
    const isShared = kind === "characters" && (await readRegister(storage, request)).some((entry) => entry.id === id && entry.portrait === picture);
    if (!isShared) await checkAccess(request);
    const content = await storage.readPicture(campaign, kind, id, picture);
    return reply
      .header("Cache-Control", "private, max-age=3600")
      .header("X-Content-Type-Options", "nosniff")
      .type(PICTURE_MIME[picture.split(".")[1]!]!)
      .send(content);
  });

  app.delete<OfPicture>("/api/campaigns/:campaign/:kind/:id/pictures/:picture", { schema }, async (request) => {
    const { campaign, kind, id, picture } = request.params;
    await checkAccess(request);
    await storage.removePicture(campaign, kind, id, picture);
    return {};
  });
}

/** The characters of a campaign that the person asking may know about. NPCs stay secret until the DM reveals them. */
async function readRegister(
  storage: Storage,
  { params, role, username }: { params: { campaign: string }; role: Role; username: string },
): Promise<RegisterEntry[]> {
  const players = playersOf((await storage.readCampaign(params.campaign)).fields);
  const isDm = role === "dm";
  const entries = (await storage.listFiles(params.campaign, "characters")).map(({ id, name, fields, error }): RegisterEntry => {
    const owner = nameIn(fields.owner);
    const npc = owner === null || !players.includes(owner);
    return {
      id,
      name,
      portrait: isPicture(fields.portrait) ? fields.portrait : null,
      about: nameIn(fields.about) ?? "",
      npc,
      visible: !npc || fields.revealed === true,
      canOpen: isDm || owner === username,
      ...(isDm && { owner, error }),
    };
  });
  return isDm ? entries : entries.filter(({ visible }) => visible);
}

/** Answers as if other players' characters did not exist. */
async function readOwn(storage: Storage, campaign: string, id: string, username: string): Promise<StoredFile> {
  const missing = new StorageError(404, `There is no file "${id}".`);
  const file = await storage.readFile(campaign, "characters", id).catch((error) => {
    // A broken file cannot say whose it is.
    throw error instanceof StorageError && error.statusCode === 422 ? missing : error;
  });
  if (!owns(file, username)) throw missing;
  return file;
}

function addMembers(app: FastifyInstance, storage: Storage, accounts: Accounts): void {
  type OfPlayer = { Params: { campaign: string; username: string } };

  /** A new password opens every campaign of a player, so it takes the DM of all of them. */
  async function canReset(dm: string, player: string): Promise<boolean> {
    const campaigns = (await storage.listCampaigns()).filter(({ fields }) => roleIn(fields, player));
    return campaigns.every(({ fields }) => nameIn(fields.dm) === dm);
  }

  async function checkPlayer(campaign: string, username: string): Promise<void> {
    if (roleIn((await storage.readCampaign(campaign)).fields, username) !== "player") {
      throw new StorageError(404, `There is no player "${username}" in this campaign.`);
    }
  }

  app.get<{ Params: { campaign: string } }>("/api/campaigns/:campaign/members", dmOnly, async ({ params, username }): Promise<Members> => {
    const players = playersOf((await storage.readCampaign(params.campaign)).fields);
    return {
      dm: username,
      players: await Promise.all(players.map(async (player) => ({ username: player, canReset: await canReset(username, player) }))),
    };
  });

  app.post<{ Params: { campaign: string } }>("/api/campaigns/:campaign/invites", dmOnly, ({ params }) =>
    accounts.createInvite(params.campaign),
  );

  app.post<OfPlayer>("/api/campaigns/:campaign/members/:username/reset", dmOnly, async ({ params, username }) => {
    await checkPlayer(params.campaign, params.username);
    if (!(await canReset(username, params.username))) {
      throw new StorageError(403, "This player is also in another DM's campaign, so only the person who runs the server can reset the password.");
    }
    return accounts.createReset(params.username);
  });

  app.delete<OfPlayer>("/api/campaigns/:campaign/members/:username", dmOnly, async ({ params }) => {
    await checkPlayer(params.campaign, params.username);
    await storage.changeCampaign(params.campaign, (fields) => ({
      ...fields,
      players: playersOf(fields).filter((player) => player !== params.username),
    }));
    return {};
  });
}
