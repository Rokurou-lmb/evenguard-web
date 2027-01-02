import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Client, PASSWORD, PLAYER_APP, startServer } from "./server.js";

let base: string;
let server: Awaited<ReturnType<typeof startServer>>;
let dana: Client;

beforeEach(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), "evenguard-"));
  server = await startServer(base);
  dana = await server.setUp("dana");
  await dana.inject({ method: "POST", url: "/api/campaigns", payload: { id: "demo", name: "Demo" } });
});

afterEach(async () => {
  await server.close();
  await rm(base, { recursive: true, force: true });
});

test("the player app joins and signs in with a token instead of a cookie", async () => {
  const { token: invite } = (await dana.inject({ method: "POST", url: "/api/campaigns/demo/invites" })).json();
  const app = server.browser();
  const account = { username: "pip", password: PASSWORD, wantsToken: true };
  const joined = await app.inject({ method: "POST", url: "/api/links/use", payload: { token: invite, ...account } });
  expect(joined.json()).toEqual({ campaign: "demo", token: expect.stringMatching(/^pip\./) });
  const signedIn = await app.inject({ method: "POST", url: "/api/sign-in", payload: account });
  expect([joined.headers["set-cookie"], signedIn.headers["set-cookie"]]).toEqual([undefined, undefined]);

  for (const { token } of [joined.json(), signedIn.json()]) {
    const headers = { authorization: `Bearer ${token}` };
    expect((await app.inject({ url: "/api/campaigns", headers })).json()).toMatchObject([{ id: "demo", role: "player" }]);
    expect((await app.inject({ url: "/api/campaigns/demo/dm-notes", headers })).statusCode).toBe(403);
  }
  expect((await app.inject({ url: "/api/campaigns", headers: { authorization: "Bearer pip.wrong" } })).statusCode).toBe(401);
});

test("only the website of the player app may send requests from a browser", async () => {
  const ask = (origin: string, method: "GET" | "OPTIONS", url = "/api/campaigns") => dana.inject({ method, url, headers: { origin } });
  const allowed = await ask(PLAYER_APP, "OPTIONS", "/api/campaigns/demo/characters/mira");
  expect(allowed.statusCode).toBe(204);
  expect(allowed.headers).toMatchObject({ "access-control-allow-origin": PLAYER_APP, "access-control-allow-headers": "Authorization, Content-Type" });
  // An error has to be readable for the app too.
  expect((await ask(PLAYER_APP, "GET", "/api/campaigns/nowhere/sessions")).headers["access-control-allow-origin"]).toBe(PLAYER_APP);
  for (const method of ["GET", "OPTIONS"] as const) {
    expect((await ask("https://elsewhere.example", method)).headers["access-control-allow-origin"]).toBeUndefined();
  }
  // Without this header, no website can use the cookie of the server's own page.
  expect((await ask(PLAYER_APP, "GET")).headers["access-control-allow-credentials"]).toBeUndefined();
});
