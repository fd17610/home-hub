// Chargé par le service worker : affiche les notifications et ouvre le fil.
self.addEventListener('push', e => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Application déjà sous les yeux : le message y apparaît de lui-même.
    if (d.tag !== 'essai' && open.some(c => c.visibilityState === 'visible' && c.focused)) return;
    await self.registration.showNotification(d.title || 'Home Hub', {
      body: d.body || '', tag: d.tag, lang: 'fr', icon: 'icon-192.png', badge: 'badge.png',
    });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = self.registration.scope + (e.notification.tag === 'frigo' ? '#frigo' : '#fil');
    const open = await self.clients.matchAll({ type: 'window' });
    if (open[0]) { await open[0].focus(); return open[0].navigate(url).catch(() => undefined); }
    return self.clients.openWindow(url);
  })());
});
