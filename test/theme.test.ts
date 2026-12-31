import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { THEMES } from "../src/shared/types.js";
import { PASSWORD, startServer } from "./server.js";

let base: string;
let server: Awaited<ReturnType<typeof startServer>>;

beforeEach(async () => {
  base = await mkdtemp(path.join(os.tmpdir(), "evenguard-"));
  server = await startServer(base);
});

afterEach(async () => {
  await server.close();
  await rm(base, { recursive: true, force: true });
});

const put = (client: { inject: ReturnType<typeof server.browser>["inject"] }, theme: unknown) =>
  client.inject({ method: "PUT", url: "/api/me/theme", payload: { theme } as object });

test("a theme belongs to the login and follows it to another device", async () => {
  const laptop = await server.setUp("dana");
  expect((await laptop.inject("/api/me")).json().theme).toBe(null);
  expect((await put(laptop, "nord")).statusCode).toBe(200);

  const phone = server.browser();
  expect((await phone.inject("/api/me")).json().theme).toBe(null);
  await phone.inject({ method: "POST", url: "/api/sign-in", payload: { username: "dana", password: PASSWORD } });
  expect((await phone.inject("/api/me")).json().theme).toBe("nord");

  await put(phone, null);
  expect((await laptop.inject("/api/me")).json().theme).toBe(null);
});

test("only known themes are saved, and only for someone signed in", async () => {
  const dana = await server.setUp("dana");
  expect((await put(dana, "pink")).statusCode).toBe(400);
  expect((await put(dana, 3)).statusCode).toBe(400);
  expect((await put(server.browser(), "nord")).statusCode).toBe(401);
});

test("the stylesheet has the colours of every theme", async () => {
  const css = await readFile("src/web/themes.css", "utf8");
  const blocks = [...css.matchAll(/data-theme="([\w-]+)"\] \{\n  --t-scheme: (\w+);/g)].map(([, id, scheme]) => ({ id, scheme }));
  expect(blocks).toEqual(THEMES.map(({ id, scheme }) => ({ id, scheme })));
});
