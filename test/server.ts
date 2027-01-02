import path from "node:path";
import type { InjectOptions, LightMyRequestResponse } from "fastify";
import { Accounts } from "../src/server/accounts.js";
import { buildApp } from "../src/server/app.js";

export const PLAYER_APP = "https://player.example";
export const PASSWORD = "correct horse";

export interface Client {
  inject(request: string | InjectOptions): Promise<LightMyRequestResponse>;
  cookie(): string;
}

/** Starts the app in a folder, with a clock that tests can move. */
export async function startServer(base: string) {
  const clock = { now: Date.now() };
  const accounts = new Accounts(path.join(base, "accounts"), () => clock.now);
  const app = await buildApp({ dataDir: path.join(base, "data"), accounts, playerApps: [PLAYER_APP] });

  /** Sends requests like one browser, which keeps the cookie it was given. */
  function browser(): Client {
    let cookie = "";
    return {
      async inject(request) {
        const options = typeof request === "string" ? { url: request } : request;
        const response = await app.inject({ ...options, headers: { cookie, ...options.headers } });
        const set = response.headers["set-cookie"];
        if (typeof set === "string") cookie = set.split(";")[0]!;
        return response;
      },
      cookie: () => cookie,
    };
  }

  async function useLink(token: string, username?: string, password = PASSWORD) {
    const client = browser();
    const response = await client.inject({ method: "POST", url: "/api/links/use", payload: { token, username, password } });
    if (response.statusCode !== 200) throw new Error(response.body);
    return client;
  }

  return {
    accounts,
    clock,
    browser,
    /** Creates the first account. */
    setUp: (username: string) => useLink(accounts.createSetupToken(), username),
    /** Lets a DM invite someone with a new account. */
    async invite(dm: Client, campaign: string, username: string) {
      const invite = await dm.inject({ method: "POST", url: `/api/campaigns/${campaign}/invites` });
      return useLink(invite.json().token, username);
    },
    close: () => app.close(),
  };
}
