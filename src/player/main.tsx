import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { keepFilesIn } from "../web/api.js";
import "../web/style.css";
import "../web/pictures.css";
import "../web/themes.css";
import { showLastTheme } from "../web/theme.js";
import { everywhere } from "./campaigns.js";
import { PlayerApp } from "./PlayerApp.js";

keepFilesIn(everywhere);
showLastTheme();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PlayerApp />
  </StrictMode>,
);

// Lets the app start without a connection. It needs https, or this computer's own address.
if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("./sw.js").catch(() => {});
