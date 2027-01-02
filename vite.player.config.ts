import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Writes the script that keeps all files of the app on the device, so that it starts without a connection. */
const offline: Plugin = {
  name: "offline",
  apply: "build",
  writeBundle({ dir }) {
    const files = readdirSync(dir!, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name !== "sw.js")
      .map((entry) => path.relative(dir!, path.join(entry.parentPath, entry.name)).replaceAll(path.sep, "/"))
      .sort();
    const source = readFileSync(path.join(import.meta.dirname, "src/player/sw.js"), "utf8");
    const hash = createHash("sha256").update(source);
    for (const file of files) hash.update(file).update(readFileSync(path.join(dir!, file)));
    const list = files.map((file) => (file === "index.html" ? "./" : `./${file}`));
    writeFileSync(
      path.join(dir!, "sw.js"),
      source.replace("VERSION", hash.digest("hex").slice(0, 16)).replace("FILES = []", `FILES = ${JSON.stringify(list)}`),
    );
  },
};

// The app for players, which needs no server. Its addresses are relative, so it works in any folder of a website.
export default defineConfig({
  root: "src/player",
  base: "./",
  plugins: [react(), offline],
  build: { outDir: "../../dist/web/player", emptyOutDir: true },
});
