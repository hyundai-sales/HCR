/* TEAM RER PWA service worker with Firebase background push support.
   Release marker: 2026-12-19-push-route-queue-focus-05 */

// Firebase compat SDK is used here because service workers cannot use ES module imports
// in this classic worker file.
importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-messaging-compat.js');

const firebaseConfig = {
  apiKey: "AIzaSyACEuFMX0Ly0p4RpkqJCThL6TTfIrsrEiA",
  authDomain: "team-rer-hyundai.firebaseapp.com",
  projectId: "team-rer-hyundai",
  storageBucket: "team-rer-hyundai.firebasestorage.app",
  messagingSenderId: "419126543512",
  appId: "1:419126543512:web:3b5e11657efa4cc7417ced",
  measurementId: "G-EB98RG1VYH"
};

firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

messaging.onBackgroundMessage(payload => {
  const data = (payload && payload.data) || {};
  const notification = (payload && payload.notification) || {};
  const title = data.title || notification.title || 'TEAM RER';
  const options = {
    body: data.body || notification.body || 'You have a new notification.',
    icon: './icons/team-rer-192.png',
    badge: './icons/team-rer-192.png',
    data: {
      destination: data.destination || '',
      tab: data.tab || '',
      recordId: data.recordId || '',
      link: data.link || (payload && payload.fcmOptions && payload.fcmOptions.link) || ''
    },
    tag: data.eventId || undefined,
    renotify: false
  };
  return self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data || {};
  const route = {
    destination: String(data.destination || ''),
    tab: String(data.tab || ''),
    recordId: String(data.recordId || '')
  };
  event.waitUntil((async () => {
    // Always return to the exact app installation scope. APP_URL in the
    // Push Sender may be stale or point to an unserved GitHub Pages path.
    const target = new URL(self.registration.scope);
    target.searchParams.set('teamrerPush', JSON.stringify(route));

    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const appClient = windows.find(client => {
      try {
        const url = new URL(client.url);
        return url.origin === self.location.origin && url.pathname.startsWith(new URL('./', self.location).pathname);
      } catch (_) { return false; }
    });
    if (appClient) {
      try {
        const channel = new MessageChannel();
        appClient.postMessage({
          type: 'TEAM_RER_NOTIFICATION_NAVIGATE',
          route
        }, [channel.port2]);
      } catch (error) {
        console.warn('TEAM RER notification route message failed:', error);
      }
      // Keep the authenticated app instance alive. Opening the scope URL again
      // can restart authorization and discard the active module view.
      await appClient.focus();
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});

/* TEAM RER service worker cache/activation behavior */
const APP_RELEASE = '2026-12-28-offline-shell-v1';
const CACHE_NAME = 'team-rer-static-v15';
const APP_ROOT = new URL('./', self.location).href;
const APP_SCOPE = new URL('./', self.location).pathname;
const STATIC_FILES = [
  new URL('manifest.webmanifest', APP_ROOT).href,
  new URL('icons/team-rer-192.png', APP_ROOT).href,
  new URL('icons/team-rer-512.png', APP_ROOT).href,
  new URL('icons/team-rer-512-maskable.png', APP_ROOT).href
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.add(APP_ROOT);
    await Promise.allSettled(STATIC_FILES.map(file => cache.add(file)));
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'TEAM_RER_SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('team-rer-static-') && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

const CACHEABLE_ASSETS = new Set([
  'HyundaiSansHeadOffice-Medium.ttf',
  'HyundaiSansHeadOffice-Regular.ttf',
  'HyundaiSansTextOffice-Bold.ttf',
  'hyundai-cainta-cover.jpg',
  'assets/peegee_focused.gif',
  'assets/peegee_excited.gif',
  'assets/peegee_thinking.gif',
  'assets/peegee_concerned.gif',
  'assets/peegee_confused.gif',
  'assets/peegee_happy.gif',
  'assets/peegee_celebrating.gif',
  'assets/peegee_full_body.gif',
  'assets/peegee_sleeping.gif',
  'assets/peegee_surprised.gif',
  'assets/alex_jauk-printer-sound-197880.mp3',
  'assets/universfield-new-notification-036-485897.mp3',
  'assets/hyundai_sound.mp3',
  'icons/team-rer-192.png',
  'icons/team-rer-512.png'
]);
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const isFirebaseModule = url.origin === 'https://www.gstatic.com'
    && request.destination === 'script'
    && url.pathname.startsWith('/firebasejs/11.6.0/');
  if (isFirebaseModule) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch (_) {
        return cached || Response.error();
      }
    })());
    return;
  }
  if (url.origin !== self.location.origin || !url.pathname.startsWith(APP_SCOPE)) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(APP_ROOT, response.clone());
        return response;
      } catch (_) {
        return await cache.match(APP_ROOT) || Response.error();
      }
    })());
    return;
  }
  const relativePath = url.pathname.slice(APP_SCOPE.length);
  const cacheableDestination = ['script','style','image','font','audio','video','manifest'].includes(request.destination);
  if (!CACHEABLE_ASSETS.has(relativePath) && !cacheableDestination) return;
  event.respondWith((async()=>{
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request,response.clone());
      return response;
    } catch (_) {
      return cached || Response.error();
    }
  })());
});
