/**
 * Service Worker for GastosLog PWA
 * Caches app shell for offline use
 */

const CACHE_NAME = 'gastoslog-v6';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/css/style.css',
  '/js/app.js',
  '/js/auth.js',
  '/js/db.js',
  '/js/categories.js',
  '/js/charts.js',
  '/js/firebase-config.js',
  '/js/constants.js',
  '/manifest.json',
  // CDN resources (cached on first load; failures are non-fatal)
  'https://cdn.tailwindcss.com/3.4.17',
  'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js',
  'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js',
  'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js',
  'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js'
];

// Install event - cache static assets individually so one failure doesn't block the rest
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('Caching static assets');
        return Promise.all(
          STATIC_ASSETS.map(async (url) => {
            try {
              const isRemote = url.startsWith('http');
              const request = new Request(url, {
                credentials: 'omit',
                mode: isRemote ? 'cors' : 'same-origin'
              });
              await cache.add(request);
            } catch (err) {
              console.warn('Failed to cache asset:', url, err);
            }
          })
        );
      })
      .then(() => self.skipWaiting())
  );
});

// Activate event - clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        );
      })
      .then(() => self.clients.claim())
  );
});

// Fetch event - serve from cache, fallback to network
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests
  if (request.method !== 'GET') return;

  // Skip Firebase API calls (always go to network for auth/db)
  if (url.hostname.includes('firebaseio.com') ||
      url.hostname.includes('firestore.googleapis.com') ||
      url.hostname.includes('identitytoolkit.googleapis.com') ||
      url.hostname.includes('securetoken.googleapis.com') ||
      url.hostname.includes('www.gstatic.com/firebasejs')) {
    return;
  }

  // Skip Chrome extension requests
  if (url.protocol === 'chrome-extension:') return;

  // Network-first for navigations so new deployments are picked up immediately
  if (request.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, responseToCache));
          }
          return networkResponse;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(request)
      .then((cachedResponse) => {
        // Same-origin app files: serve cached instantly, then refresh in background
        // so code fixes propagate without a hard reload.
        if (url.origin === self.location.origin) {
          const networkUpdate = fetch(request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
                caches.open(CACHE_NAME)
                  .then((cache) => cache.put(request, networkResponse.clone()))
                  .catch(() => {});
              }
              return networkResponse;
            })
            .catch(() => null);

          if (cachedResponse) return cachedResponse;
          return networkUpdate.then((networkResponse) => {
            if (networkResponse) return networkResponse;
            return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
          });
        }

        if (cachedResponse) {
          // Return cached version immediately
          return cachedResponse;
        }

        // Fetch from network
        return fetch(request)
          .then((networkResponse) => {
            // Don't cache non-success responses
            if (!networkResponse || !networkResponse.ok) {
              return networkResponse;
            }
            if (networkResponse.type !== 'basic' && networkResponse.type !== 'cors') {
              return networkResponse;
            }

            // Clone and cache the response
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME)
              .then((cache) => {
                cache.put(request, responseToCache);
              });

            return networkResponse;
          })
          .catch(() => {
            // Offline fallback for navigation requests
            if (request.mode === 'navigate') {
              return caches.match('/index.html');
            }
            // Return a generic offline response for other requests
            return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
          });
      })
  );
});

// Handle messages from clients
self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
  }
});

// Background sync for offline expense logging (optional enhancement)
self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-expenses') {
    event.waitUntil(syncExpenses());
  }
});

async function syncExpenses() {
  // This would sync any pending offline expenses when back online
  // Implementation depends on your offline storage strategy
  console.log('Background sync triggered for expenses');
}
