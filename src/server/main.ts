import path from "node:path";
import { Accounts } from "./accounts.js";
import { buildApp } from "./app.js";
import { StorageError } from "./files.js";

const projectDir = path.resolve(import.meta.dirname, "../..");
const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(projectDir, "data"));
const accountsDir = path.resolve(process.env.ACCOUNTS_DIR ?? path.join(projectDir, "accounts"));
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3000);

// The player app on GitHub Pages can reach this server unless the setting names other websites, or none.
const playerApps = (process.env.PLAYER_APPS ?? "https://rokurou-lmb.github.io").split(",").map((origin) => origin.trim()).filter(Boolean);

const contains = (outer: string, inner: string) => !path.relative(outer, inner).startsWith("..") && !path.isAbsolute(path.relative(outer, inner));
if (contains(dataDir, accountsDir) || contains(accountsDir, dataDir)) {
  console.error("DATA_DIR and ACCOUNTS_DIR must be separate folders, and neither may be inside the other.");
  process.exit(1);
}

const accounts = new Accounts(accountsDir);
const linkTo = (token: string) => `http://localhost:${port}/#link=${token}`;

const [command, username] = process.argv.slice(2);
if (command === "reset-password") {
  try {
    const { token } = await accounts.createReset((username ?? "").toLowerCase());
    console.log(`Open this link within one day to choose a new password:\n\n  ${linkTo(token)}\n`);
    process.exit(0);
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}

const app = await buildApp({ dataDir, accounts, webDir: path.join(projectDir, "dist/web"), logger: true, playerApps });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}

await app.listen({ host, port });
app.log.info(`Saving Markdown files in ${dataDir}`);
if (await accounts.isEmpty()) {
  console.log(`\nCreate your account with this link. It works once, until the server restarts:\n\n  ${linkTo(accounts.createSetupToken())}\n`);
}
