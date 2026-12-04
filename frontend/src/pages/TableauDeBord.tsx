import { useEffect, useState } from 'react'
import { Badge } from '../components/Badge'
import { Card } from '../components/Card'
import { MentionSource } from '../components/MentionSource'
import { ApiError, collecteVetements, tableauDeBord } from '../lib/api'
import type { CollecteVetements, TableauDeBord as TableauDeBordData } from '../lib/api'
import { useAuth } from '../lib/AuthContext'
import styles from './TableauDeBord.module.css'

// Espace insécable avant « kg » : « 9 688 kg » ne se coupe jamais en fin de ligne.
const kg = (v: number) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: v < 100 ? 1 : 0 })} kg`

const LIBELLES_CATEGORIES: Record<string, string> = {
  transport: 'Transport',
  alimentation: 'Alimentation',
  logement: 'Logement',
  divers: 'Divers',
  servicesSocietaux: 'Services sociétaux',
}

// Podium du classement : or, argent, bronze sur l'indicateur de place des trois premières filières.
const MEDAILLES = ['or', 'argent', 'bronze'] as const

// Chiffre d'une tuile avec son unité en plus petit (« 528 kg », « 89 % ») : tient dans une tuile étroite.
function Valeur({ nombre, unite }: { nombre: string; unite: string }) {
  return (
    <strong>
      {nombre}
      <small className={styles.unite}>{unite}</small>
    </strong>
  )
}
const nombreKg = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: v < 100 ? 1 : 0 })

// « il y a 12 s », « il y a 3 min » : fraîcheur des chiffres (rafraîchis toutes les 20 s).
function depuis(iso: string, maintenant: number) {
  const s = Math.max(0, Math.round((maintenant - new Date(iso).getTime()) / 1000))
  return s < 60 ? `il y a ${s} s` : `il y a ${Math.round(s / 60)} min`
}

// Empreinte moyenne du campus, catégorie par catégorie (barres à la même échelle).
function EmpreinteCampus({ moyenneKg, parCategorie, bilans }: { moyenneKg: number; parCategorie: Record<string, number>; bilans: number }) {
  const lignes = Object.entries(parCategorie).sort((a, b) => b[1] - a[1])
  const max = Math.max(...lignes.map(([, v]) => v), 1)
  return (
    <section>
      <h2>Empreinte moyenne du campus</h2>
      <Card className={styles.carteEmpreinte}>
        <strong className={styles.totalEmpreinte}>{kg(moyenneKg)} CO2e / an</strong>
        <span className={styles.discret}>par étudiant, d'après le dernier bilan de {bilans} participants</span>
        <div className={styles.barres}>
          {lignes.map(([cat, valeur]) => (
            <div key={cat} className={styles.ligneBarre}>
              <span className={styles.nomBarre}>{LIBELLES_CATEGORIES[cat] ?? cat}</span>
              <div className={styles.piste}>
                <div className={styles.remplissage} style={{ width: `${(100 * valeur) / max}%` }} />
              </div>
              <span className={styles.valeurBarre}>{kg(valeur)}</span>
            </div>
          ))}
        </div>
      </Card>
      <MentionSource ancre="tableau">Moyenne des derniers bilans, modèle Nos Gestes Climat de l'ADEME.</MentionSource>
    </section>
  )
}

function Collecte({ c }: { c: CollecteVetements }) {
  // Avant la journée de don, on montre ce que la collecte permettra d'éviter une fois donnée.
  const dejaDonne = c.nombreDonnes > 0
  return (
    <section>
      <h2>Collecte de vêtements</h2>
      <div className={styles.tuiles} style={{ marginTop: 'var(--sp-3)' }}>
        <Card className={styles.tuile}>
          <strong>{c.nombreRecuperes.toLocaleString('fr-FR')}</strong>
          <span>
            {c.nombreRecuperes > 1 ? "vêtements récupérés" : "vêtement récupéré"}
            {c.poidsRecupereKg > 0 && <> ({kg(c.poidsRecupereKg)})</>}
          </span>
        </Card>
        <Card className={styles.tuile}>
          <strong>{c.nombreDonnes.toLocaleString('fr-FR')}</strong>
          <span>
            {c.nombreDonnes > 1 ? "vêtements donnés" : "vêtement donné"}
            {c.poidsDonneKg > 0 && <> ({kg(c.poidsDonneKg)})</>}
          </span>
        </Card>
        <Card className={styles.tuile}>
          <Valeur nombre={nombreKg(dejaDonne ? c.co2EviteDonneKg : c.co2EviteRecupereKg)} unite="kg" />
          <span>{dejaDonne ? 'CO2e évité grâce aux dons' : 'CO2e évitable une fois donnés'}</span>
        </Card>
      </div>
      <div style={{ marginTop: 'var(--sp-2)', display: 'flex', flexDirection: 'column', gap: 'var(--sp-1)' }}>
        {c.donneesIncompletes && (
          <p style={{ color: 'var(--muted)', fontSize: '.85rem' }}>
            Certains vêtements n'ont pas encore de poids ou de matière chiffrés : les kilos et le CO2
            sont sous-estimés.
          </p>
        )}
        <MentionSource ancre="vetements">
          Estimation à partir des poids moyens et facteurs d'émission d'Ecobalyse (outil public).
        </MentionSource>
      </div>
    </section>
  )
}

export function TableauDeBord() {
  const [donnees, setDonnees] = useState<TableauDeBordData | null>(null)
  const [collecte, setCollecte] = useState<CollecteVetements | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  // Pour mettre ta filière en avant : connue du navigateur, rien n'est envoyé au serveur.
  const { participant } = useAuth()
  const [maintenant, setMaintenant] = useState(() => Date.now())
  useEffect(() => {
    const minuteur = setInterval(() => setMaintenant(Date.now()), 5_000)
    return () => clearInterval(minuteur)
  }, [])

  // Rafraîchi toutes les 20 s (le serveur garde le résultat en cache quelques secondes), seulement
  // quand l'onglet est visible. Après un premier affichage réussi, une erreur ponctuelle est ignorée.
  useEffect(() => {
    let dejaCharge = false
    const charger = () => {
      if (document.hidden) return
      tableauDeBord()
        .then((d) => {
          dejaCharge = true
          setDonnees(d)
        })
        .catch((e) => {
          if (!dejaCharge) setErreur(e instanceof ApiError ? e.message : 'Impossible de charger le tableau de bord.')
        })
      // Encart secondaire : en cas d'échec, on garde le dernier affichage (ou rien).
      collecteVetements()
        .then(setCollecte)
        .catch(() => {})
    }
    charger()
    const intervalle = setInterval(charger, 20_000)
    document.addEventListener('visibilitychange', charger)
    return () => {
      clearInterval(intervalle)
      document.removeEventListener('visibilitychange', charger)
    }
  }, [])

  if (erreur) return <main className="page">{erreur}</main>
  if (!donnees) return <main className="page">Chargement…</main>

  // Part des défis tenus parmi ceux qui ont reçu une réponse (les défis en cours ne comptent pas).
  const repondus = donnees.defisValides + donnees.defisNonTenus
  const partTenus = repondus > 0 ? Math.round((100 * donnees.defisValides) / repondus) : null
  const maxParParticipant = Math.max(...donnees.classementFilieres.map((f) => f.co2EviteKgParParticipant), 0)

  return (
    <main className="page" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-6)' }}>
      <div>
        <h1>Tableau de bord</h1>
        <p style={{ color: 'var(--muted)', marginTop: 'var(--sp-2)' }}>
          Statistiques collectives et anonymes du campus. Une filière n'apparaît qu'à partir de{' '}
          {donnees.seuilAnonymat} participants.
        </p>
        <p className={styles.fraicheur}>Mis à jour {depuis(donnees.misAJourA, maintenant)}</p>
      </div>

      <div className={styles.tuiles}>
        <Card className={styles.tuile}>
          <strong>{donnees.participants}</strong>
          <span>participants</span>
        </Card>
        <Card className={styles.tuile}>
          <Valeur nombre={nombreKg(donnees.co2EviteKg)} unite="kg" />
          <span>CO2 évité</span>
        </Card>
        <Card className={styles.tuile}>
          <strong>{donnees.defisValides}</strong>
          <span>défis validés</span>
        </Card>
        {partTenus !== null && (
          <Card className={styles.tuile}>
            <Valeur nombre={String(partTenus)} unite="%" />
            <span>des défis tenus</span>
          </Card>
        )}
      </div>
      <MentionSource ancre="tableau">
        CO2 évité : somme des défis validés par les participants (déclaratif), calculée avec le modèle
        Nos Gestes Climat de l'ADEME.
      </MentionSource>

      {donnees.empreinteMoyenneKg !== null && donnees.parCategorieMoyenne && (
        <EmpreinteCampus
          moyenneKg={donnees.empreinteMoyenneKg}
          parCategorie={donnees.parCategorieMoyenne}
          bilans={donnees.participantsAvecBilan}
        />
      )}

      <section>
        <h2>Classement des filières</h2>
        <p className={styles.discret} style={{ marginTop: 'var(--sp-1)' }}>
          Au CO2 évité par participant grâce aux défis validés.
        </p>
        {donnees.classementFilieres.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>
            Pas encore assez de participants par filière pour afficher un classement.
          </p>
        ) : (
          <div className={styles.classement}>
            {donnees.classementFilieres.map((f) => {
              const tienne = participant?.filiere.id === f.filiere.id
              return (
                <Card key={f.filiere.id} className={`${styles.ligne}${tienne ? ` ${styles.tienne}` : ''}`}>
                  <span
                    className={`${styles.rang}${f.rang <= 3 ? ` ${styles.medaille} ${styles[MEDAILLES[f.rang - 1]]}` : ''}`}
                    aria-label={`${f.rang === 1 ? '1re' : `${f.rang}e`} place`}
                  >
                    #{f.rang}
                  </span>
                  <div className={styles.infos}>
                    <strong>
                      {f.filiere.libelle}
                      {tienne && <span className={styles.marqueTienne}> · ta filière</span>}
                    </strong>
                    <span className={styles.discret}>
                      {f.participants} participant{f.participants > 1 ? 's' : ''}
                      {f.empreinteMoyenneKg !== null && <> · empreinte moyenne {kg(f.empreinteMoyenneKg)}&nbsp;/&nbsp;an</>}
                    </span>
                  </div>
                  <Badge variant="eco" className={styles.badge}>
                    {kg(f.co2EviteKgParParticipant)} / participant
                  </Badge>
                  <div className={`${styles.piste} ${styles.pisteClassement}`} aria-hidden="true">
                    <div
                      className={styles.remplissage}
                      style={{ width: maxParParticipant > 0 ? `${(100 * f.co2EviteKgParParticipant) / maxParParticipant}%` : '0%' }}
                    />
                  </div>
                </Card>
              )
            })}
          </div>
        )}
        {donnees.filieresMasquees > 0 && (
          <p style={{ color: 'var(--muted)', fontSize: '.85rem', marginTop: 'var(--sp-2)' }}>
            {donnees.filieresMasquees} filière{donnees.filieresMasquees > 1 ? 's' : ''} encore masquée
            {donnees.filieresMasquees > 1 ? 's' : ''} (pas assez de participants).
          </p>
        )}
      </section>

      {collecte && collecte.nombreRecuperes + collecte.nombreDonnes > 0 && <Collecte c={collecte} />}

      {donnees.defisPopulaires.length > 0 && (
        <section>
          <h2>Défis les plus choisis</h2>
          <ul style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-2)', marginTop: 'var(--sp-3)' }}>
            {donnees.defisPopulaires.map((d) => (
              <li key={d.titre} style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{d.titre}</span>
                <Badge variant="neutral">{d.engagements}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
