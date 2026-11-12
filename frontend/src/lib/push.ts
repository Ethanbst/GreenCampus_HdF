import { clePubliquePush, enregistrerAbonnementPush, supprimerAbonnementPush } from './api'

export type EtatRappels =
  | 'indisponible' // navigateur sans service worker / Web Push
  | 'desactive-serveur' // l'API n'a pas de clés VAPID
  | 'refuse' // l'utilisateur a bloqué les notifications pour ce site
  | 'inactif'
  | 'actif'

export const pushSupporte = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function enregistrement() {
  return navigator.serviceWorker.register('/sw.js')
}

export async function etatRappels(): Promise<{ etat: EtatRappels; clePublique: string | null }> {
  if (!pushSupporte()) return { etat: 'indisponible', clePublique: null }
  const { clePublique } = await clePubliquePush()
  if (!clePublique) return { etat: 'desactive-serveur', clePublique: null }
  if (Notification.permission === 'denied') return { etat: 'refuse', clePublique }
  const sw = await navigator.serviceWorker.getRegistration('/')
  const abonnement = await sw?.pushManager.getSubscription()
  if (!abonnement) return { etat: 'inactif', clePublique }
  // Réassocie l'abonnement au compte connecté (l'API l'enregistre par appareil, sans doublon).
  await enregistrerAbonnementPush(abonnement)
  return { etat: 'actif', clePublique }
}

export async function activerRappels(clePublique: string): Promise<EtatRappels> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'refuse' : 'inactif'
  const sw = await enregistrement()
  await navigator.serviceWorker.ready
  const abonnement =
    (await sw.pushManager.getSubscription()) ??
    (await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clePublique }))
  await enregistrerAbonnementPush(abonnement)
  return 'actif'
}

// Sans lever d'erreur : appelé aussi à la déconnexion, qui ne doit jamais échouer pour ça.
export async function desactiverRappels(): Promise<void> {
  if (!pushSupporte()) return
  try {
    const sw = await navigator.serviceWorker.getRegistration('/')
    const abonnement = await sw?.pushManager.getSubscription()
    if (!abonnement) return
    await supprimerAbonnementPush(abonnement.endpoint).catch(() => undefined)
    await abonnement.unsubscribe()
  } catch {
    // rien à faire : au pire, l'abonnement expirera côté navigateur
  }
}
