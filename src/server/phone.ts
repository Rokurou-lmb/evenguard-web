import { writeFileSync } from "node:fs";
import path from "node:path";
import { Accounts } from "./accounts.js";
import { buildApp } from "./app.js";

/*
 * Runs the server inside the Android test app:
 *
 *   node server.js <folder with the built page> <folder to save in> <answer file>
 *
 * The answer file tells the app which address to open, or what went wrong.
 */
const [webDir, saveDir, answerFile] = process.argv.slice(2) as [string, string, string];
const answer = (result: { address: string } | { error: string }) => writeFileSync(answerFile, JSON.stringify(result));

// The page keeps some settings per address, so the port should stay the same.
const PORT = 38217;

try {
  const accounts = new Accounts(path.join(saveDir, "accounts"));
  const app = await buildApp({ dataDir: path.join(saveDir, "data"), accounts, webDir });
  // The first visit creates the account, because nobody sees what the server prints.
  app.get("/start", async (_, reply) => reply.redirect((await accounts.isEmpty()) ? `/#link=${accounts.createSetupToken()}` : "/"));
  const host = "127.0.0.1";
  const address = await app.listen({ host, port: PORT }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EADDRINUSE") throw error;
    return app.listen({ host, port: 0 });
  });
  answer({ address: `${address}/start` });
} catch (error) {
  console.error(error);
  answer({ error: String(error) });
}
