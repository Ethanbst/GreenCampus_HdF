import type { Bilan } from '../lib/api'
import styles from './Evolution.module.css'

const kg = (v: number) => `${Math.round(v).toLocaleString('fr-FR')} kg`
const date = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })

const L = 600
const H = 150
const MARGE = 12

// Courbe de l'empreinte totale au fil des bilans (un point par jour, voir lib/evolution.ts). Libellés
// et points sont en HTML : ils gardent leur taille quand le tracé s'étire sur un écran étroit.
export function Evolution({ points }: { points: Bilan[] }) {
  const premier = points[0]
  const dernier = points[points.length - 1]
  const valeurs = points.map((p) => p.totalKg)
  const min = Math.min(...valeurs)
  const max = Math.max(...valeurs)
  const etendue = Math.max(max - min, max * 0.1, 1)
  const bas = min - etendue * 0.15
  const haut = max + etendue * 0.15
  const x = (i: number) => MARGE + (i * (L - 2 * MARGE)) / (points.length - 1)
  const y = (v: number) => MARGE + ((haut - v) * (H - 2 * MARGE)) / (haut - bas)
  const trace = points.map((p, i) => `${x(i)},${y(p.totalKg)}`).join(' ')
  const ecart = dernier.totalKg - premier.totalKg

  return (
    <div className={styles.evolution}>
      <p className={styles.resume}>
        {Math.abs(ecart) < 1 ? (
          <>Ton empreinte n'a pas changé depuis ton premier bilan du {date(premier.createdAt)}.</>
        ) : (
          <>
            <strong className={ecart < 0 ? styles.baisse : undefined}>
              {ecart < 0 ? '−' : '+'} {kg(Math.abs(ecart))} / an
            </strong>{' '}
            depuis ton premier bilan du {date(premier.createdAt)}.
          </>
        )}
      </p>
      {/* Le tracé s'étire à la largeur disponible (hauteur fixe) ; les points sont en HTML pour garder
          leur taille ronde quel que soit l'écran. */}
      <div
        className={styles.dessin}
        role="img"
        aria-label={`Évolution de ton empreinte : de ${kg(premier.totalKg)} à ${kg(dernier.totalKg)} par an, sur ${points.length} bilans.`}
      >
        <svg viewBox={`0 0 ${L} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={0} x2={L} y1={H * f} y2={H * f} className={styles.grille} vectorEffect="non-scaling-stroke" />
          ))}
          <polyline points={trace} className={styles.ligne} vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map((p, i) => (
          <span
            key={p.id}
            className={`${styles.point}${i === points.length - 1 ? ` ${styles.pointDernier}` : ''}`}
            style={{ left: `${(100 * x(i)) / L}%`, top: `${(100 * y(p.totalKg)) / H}%` }}
          />
        ))}
      </div>
      <div className={styles.axe}>
        <span>{date(premier.createdAt)}</span>
        <span>{date(dernier.createdAt)}</span>
      </div>
      <details className={styles.detail}>
        <summary>Voir les valeurs</summary>
        <ul>
          {points.map((p) => (
            <li key={p.id}>
              <span>{date(p.createdAt)}</span>
              <span className={styles.valeur}>{kg(p.totalKg)} CO2e / an</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
