import { defineConfig } from "vite";

// Puts the server and its packages into one file for the Android app, which has an older Node.js.
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: "src/server/phone.ts",
    target: "node18",
    outDir: "dist/phone",
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: "server.mjs", codeSplitting: false } },
  },
});
