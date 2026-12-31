// The root app is retired. Browsers that installed its worker fetch this one, which removes
// only the old app's offline copy and then itself. The current app has its own worker and cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  const old = (await caches.keys()).filter(name => name.startsWith('fitnesspilot-shell-'));
  await Promise.all(old.map(name => caches.delete(name)));
  await self.registration.unregister();
})()));
