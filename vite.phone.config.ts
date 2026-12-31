import { defineConfig, type Plugin } from "vite";

/** Node.js for phones comes without Unicode data, so it refuses a whole file that has such a pattern in it. */
const withoutUnicodePatterns: Plugin = {
  name: "without-unicode-patterns",
  renderChunk(code) {
    const result = code.replaceAll("/\\P{ASCII}/u", "/[^\\x00-\\x7F]/");
    const left = /.*\/[^/\n]*\\p\{\w+\}[^/\n]*\/[a-z]*[uv].*/i.exec(result);
    if (left) this.error(`Node.js for phones cannot read this pattern: ${left[0].trim().slice(0, 200)}`);
    return { code: result, map: null };
  },
};

// Puts the server and its packages into one file for the Android app, which has an older Node.js.
export default defineConfig({
  publicDir: false,
  plugins: [withoutUnicodePatterns],
  ssr: { noExternal: true },
  build: {
    ssr: "src/server/phone.ts",
    target: "node18",
    outDir: "dist/phone",
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: "server.mjs", codeSplitting: false } },
  },
});
