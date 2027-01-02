const CACHE_NAME = 'cubing-stopwatch-cache-v2';
const CACHE_PREFIX = 'cubing-stopwatch-cache-';
const APP_SHELL = ['./', './index.html', './sw.js'];
const TAILWIND_URL = 'https://cdn.tailwindcss.com';
const FONT_STYLESHEET_URL =
    'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;500;700&display=swap';

async function fetchOptionalAsset(url, options = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timeoutId);
    }
}

async function cacheOptionalResponse(cache, url, options = {}) {
    try {
        const response = await fetchOptionalAsset(url, options);
        if (!response.ok && response.type !== 'opaque') {
            throw new Error(`Unexpected response status ${response.status}`);
        }
        await cache.put(url, response.clone());
        return response;
    } catch (error) {
        console.warn(`Optional offline asset could not be cached: ${url}`, error);
        return null;
    }
}

async function cacheOptionalAssets(cache) {
    const [, fontStylesheetResponse] = await Promise.all([
        cacheOptionalResponse(cache, TAILWIND_URL, { mode: 'no-cors' }),
        cacheOptionalResponse(cache, FONT_STYLESHEET_URL)
    ]);

    if (fontStylesheetResponse?.ok) {
        try {
            const stylesheet = await fontStylesheetResponse.text();
            const fontUrls = [...stylesheet.matchAll(/url\((['"]?)(https:\/\/[^'")]+)\1\)/g)]
                .map((match) => match[2]);
            await Promise.all(fontUrls.map((fontUrl) => cacheOptionalResponse(cache, fontUrl)));
        } catch (error) {
            console.warn('Optional font files could not be cached.', error);
        }
    }
}

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        await cache.addAll(APP_SHELL);
        await cacheOptionalAssets(cache);
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames
            .filter((cacheName) => cacheName.startsWith(CACHE_PREFIX) && cacheName !== CACHE_NAME)
            .map((cacheName) => caches.delete(cacheName)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    const requestUrl = new URL(request.url);
    if (request.mode === 'navigate' && requestUrl.origin === self.location.origin) {
        event.respondWith((async () => {
            const cache = await caches.open(CACHE_NAME);
            const cachedPage = await cache.match(request)
                || await cache.match(new URL('./index.html', self.registration.scope).href)
                || await cache.match(new URL('./', self.registration.scope).href);
            if (cachedPage) return cachedPage;
            return fetch(request);
        })());
        return;
    }

    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const cachedResponse = await cache.match(request);
        if (cachedResponse) return cachedResponse;

        const response = await fetch(request);
        if (response.ok || response.type === 'opaque') {
            try {
                await cache.put(request, response.clone());
            } catch (error) {
                console.warn(`Asset response could not be cached: ${request.url}`, error);
            }
        }
        return response;
    })());
});
