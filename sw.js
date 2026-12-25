// Pi PAO Practice — Service Worker for offline PWA support
const CACHE_NAME = "pi-pao-v1";
const APP_SHELL = [
    "./",
    "./index.html",
    "./style.css",
    "./app.js",
    "./manifest.webmanifest",
    "./icons/icon-192.svg",
    "./icons/icon-512.svg",
    "./js/pi-digits.js",
    "./js/storage.js",
    "./js/dom-utils.js",
    "./js/pao.js",
    "./js/srs-logic.js",
    "./js/sync-merge.js",
    "./js/audio.js",
    "./js/output-renderer.js",
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches
            .open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting()),
    );
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter((key) => key !== CACHE_NAME)
                        .map((key) => caches.delete(key)),
                ),
            )
            .then(() => self.clients.claim()),
    );
});

self.addEventListener("fetch", (event) => {
    const req = event.request;
    if (req.method !== "GET") return;

    const url = new URL(req.url);

    // Never intercept Firebase / Firestore API calls — Cloud Sync must talk directly to the network
    if (
        url.hostname.includes("firestore.googleapis.com") ||
        url.hostname.includes("firebase") ||
        url.hostname.includes("googleapis.com") && url.pathname.includes("google.firestore")
    ) {
        return;
    }

    // Same-origin requests: network-first for code/HTML so updates land immediately when online,
    // falling back to cache when offline.
    if (url.origin === self.location.origin) {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    if (res && res.status === 200 && res.type === "basic") {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                    }
                    return res;
                })
                .catch(() => caches.match(req).then((cached) => cached || caches.match("./index.html"))),
        );
    }
});
