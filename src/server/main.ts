import path from "node:path";
import { buildApp } from "./app.js";

const projectDir = path.resolve(import.meta.dirname, "../..");
const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(projectDir, "data"));
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3000);

const app = await buildApp({ dataDir, webDir: path.join(projectDir, "dist/web"), logger: true });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}

await app.listen({ host, port });
app.log.info(`Saving Markdown files in ${dataDir}`);
