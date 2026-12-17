/* TEAM RER PWA service worker with Firebase background push support.
   Release marker: 2026-12-17-peegee-hd-onboarding-preload-01 */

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
  // FCM webpush.notification payloads are displayed by Firebase/browser handling.
  // Do not call showNotification() for those payloads; that creates a duplicate.
  // Only manually display data-only payloads (which have no notification object).
  if (payload && payload.notification) return;

  const data = (payload && payload.data) || {};
  const title = data.title || 'TEAM RER';
  const options = {
    body: data.body || 'You have a new notification.',
    icon: './icons/team-rer-192.png',
    badge: './icons/team-rer-192.png',
    data: data
  };
  return self.registration.showNotification(title, options);
});

/* TEAM RER service worker cache/activation behavior */
const APP_RELEASE = '2026-12-17-peegee-user-activity-routing-01';
const CACHE_NAME = 'team-rer-static-v13';
const APP_SCOPE = new URL('./', self.location).pathname;
const STATIC_FILES = [
  './manifest.webmanifest',
  './icons/team-rer-192.png',
  './icons/team-rer-512.png',
  './icons/team-rer-512-maskable.png'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_FILES)));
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
  if (url.origin !== self.location.origin || !url.pathname.startsWith(APP_SCOPE)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request));
    return;
  }
  const relativePath = url.pathname.slice(APP_SCOPE.length);
  if (!CACHEABLE_ASSETS.has(relativePath)) return;
  event.respondWith((async()=>{
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) await cache.put(request,response.clone());
    return response;
  })());
});
