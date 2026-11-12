// Service worker : affiche les rappels de suivi (J+7, J+14) envoyés par l'API.
// Pas de cache hors ligne : il ne sert qu'aux notifications push.
self.addEventListener('push', (event) => {
  let data = { titre: 'GreenCampus', corps: '', url: '/suivi' }
  try {
    if (event.data) data = { ...data, ...event.data.json() }
  } catch {
    // message non JSON : on garde le texte par défaut
  }
  event.waitUntil(
    self.registration.showNotification(data.titre, {
      body: data.corps,
      icon: '/favicon.svg',
      data: { url: data.url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url ?? '/suivi', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((fenetres) => {
      const ouverte = fenetres.find((f) => new URL(f.url).origin === self.location.origin)
      if (ouverte) return ouverte.navigate(url).then((f) => (f ?? ouverte).focus())
      return self.clients.openWindow(url)
    }),
  )
})
