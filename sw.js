/* Vivero Pro - Service Worker
 * Mantiene disponible la interfaz después de una primera carga con conexión.
 * Firebase, Gemini y otros servicios externos siguen necesitando Internet.
 */
"use strict";

const CACHE_NAME = "vivero-pro-shell-v4";
const APP_BASE = new URL("./", self.registration.scope);
const APP_SHELL = [
  new URL("./", APP_BASE).href,
  new URL("./index.html", APP_BASE).href,
  new URL("./manifest.json", APP_BASE).href,
  new URL("./icons/icon.png", APP_BASE).href
];
const INDEX_URL = new URL("./index.html", APP_BASE).href;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Cachea por separado para que un recurso faltante no cancele toda la instalación.
    await Promise.all(APP_SHELL.map(async url => {
      try {
        const response = await fetch(url, { cache: "reload" });
        if (response.ok && (response.type === "basic" || response.type === "default")) {
          await cache.put(url, response);
        }
      } catch (error) {
        // La primera instalación necesita conexión para descargar el shell.
        console.warn("Vivero Pro: no se pudo precargar", url, error);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith("vivero-pro-shell-") && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(INDEX_URL, response.clone());
        }
        return response;
      } catch (_) {
        const cachedPage = await caches.match(request) || await caches.match(INDEX_URL);
        return cachedPage || new Response(
          "Vivero Pro no está disponible sin conexión. Abre la aplicación al menos una vez con Internet.",
          { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
        );
      }
    })());
    return;
  }

  // Recursos del mismo sitio: primero caché y luego actualización en segundo plano.
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) {
      event.waitUntil(fetch(request).then(async response => {
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
      }).catch(() => {}));
      return cached;
    }

    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (_) {
      return new Response("", { status: 504, statusText: "Offline" });
    }
  })());
});
