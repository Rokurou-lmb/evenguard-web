// The build fills these in: a name that changes with every version, and all files of the app.
const CACHE = "evenguard-player-VERSION";
const FILES = [];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("evenguard-player-") && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.registration.scope)) return;
  const options = { ignoreSearch: event.request.mode === "navigate" };
  event.respondWith(caches.open(CACHE).then((cache) => cache.match(event.request, options)).then((found) => found ?? fetch(event.request)));
});
