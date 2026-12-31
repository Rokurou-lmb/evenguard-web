import { existsSync } from "node:fs";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import type { Kind, SaveRequest } from "../shared/types.js";
import { KINDS } from "../shared/types.js";
import { Storage } from "./storage.js";

interface Options {
  dataDir: string;
  /** Folder with the built page. Left out in development, where Vite serves it. */
  webDir?: string;
  logger?: boolean;
}

const fileParams = {
  type: "object",
  properties: { kind: { type: "string", enum: KINDS } },
};

export async function buildApp({ dataDir, webDir, logger = false }: Options): Promise<FastifyInstance> {
  // Wrong types are refused instead of converted.
  const app = Fastify({ logger, ajv: { customOptions: { coerceTypes: false } } });
  const storage = new Storage(dataDir);

  app.get("/api/campaigns", () => storage.listCampaigns());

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
      const campaign = await storage.createCampaign(request.body.id, request.body.name);
      return reply.code(201).send(campaign);
    },
  );

  app.get<{ Params: { campaign: string; kind: Kind }; Querystring: { q?: string } }>(
    "/api/campaigns/:campaign/:kind",
    { schema: { params: fileParams, querystring: { type: "object", properties: { q: { type: "string", maxLength: 200 } } } } },
    ({ params, query }) => storage.listFiles(params.campaign, params.kind, query.q),
  );

  app.get<{ Params: { campaign: string; kind: Kind; id: string } }>(
    "/api/campaigns/:campaign/:kind/:id",
    { schema: { params: fileParams } },
    ({ params }) => storage.readFile(params.campaign, params.kind, params.id),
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
    ({ params, body }) => storage.saveFile(params.campaign, params.kind, params.id, body),
  );

  if (webDir && existsSync(webDir)) await app.register(fastifyStatic, { root: webDir });

  return app;
}
