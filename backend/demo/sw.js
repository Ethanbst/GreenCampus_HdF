// Service worker de l'interface de test : affiche les notifications de relance.
self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : { titre: 'GreenCampus', corps: '' };
  event.waitUntil(
    self.registration.showNotification(data.titre, { body: data.corps, data: { url: '/demo/#suivi' } }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data.url));
});
