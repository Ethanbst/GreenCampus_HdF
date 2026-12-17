// Page de fermeture : fait le ménage de ce que le site avait laissé dans le navigateur.
// (Fichier séparé et non script en ligne : la CSP interdit les scripts en ligne.)

// 1. Service worker des rappels : plus aucune notification ne peut arriver, on le désinscrit.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((inscriptions) => inscriptions.forEach((i) => i.unregister()))
    .catch(() => {})
}

// 2. Stockage local (indicateur de session ouverte, message masqué) : plus utile.
try {
  localStorage.clear()
  sessionStorage.clear()
} catch {
  // stockage bloqué (navigation privée) : rien à effacer
}
