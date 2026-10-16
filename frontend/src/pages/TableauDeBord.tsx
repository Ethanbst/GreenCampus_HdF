import { useEffect, useState } from 'react'
import { Badge } from '../components/Badge'
import { Card } from '../components/Card'
import { ApiError, tableauDeBord } from '../lib/api'
import type { TableauDeBord as TableauDeBordData } from '../lib/api'
import styles from './TableauDeBord.module.css'

const kg = (v: number) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: v < 100 ? 1 : 0 })} kg`

export function TableauDeBord() {
  const [donnees, setDonnees] = useState<TableauDeBordData | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)

  useEffect(() => {
    tableauDeBord()
      .then(setDonnees)
      .catch((e) => setErreur(e instanceof ApiError ? e.message : 'Impossible de charger le tableau de bord.'))
  }, [])

  if (erreur) return <main className="page">{erreur}</main>
  if (!donnees) return <main className="page">Chargement…</main>

  return (
    <main className="page" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-6)' }}>
      <div>
        <h1>Tableau de bord</h1>
        <p style={{ color: 'var(--muted)', marginTop: 'var(--sp-2)' }}>
          Statistiques collectives et anonymes du campus. Une filière n'apparaît qu'à partir de{' '}
          {donnees.seuilAnonymat} participants.
        </p>
      </div>

      <div className={styles.tuiles}>
        <Card className={styles.tuile}>
          <strong>{donnees.participants}</strong>
          <span>participants</span>
        </Card>
        <Card className={styles.tuile}>
          <strong>{kg(donnees.co2EviteKg)}</strong>
          <span>CO2 évité</span>
        </Card>
        <Card className={styles.tuile}>
          <strong>{donnees.defisValides}</strong>
          <span>défis validés</span>
        </Card>
      </div>

      <section>
        <h2>Classement des filières</h2>
        {donnees.classementFilieres.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>
            Pas encore assez de participants par filière pour afficher un classement.
          </p>
        ) : (
          <div className={styles.classement}>
            {donnees.classementFilieres.map((f) => (
              <Card key={f.filiere.id} className={styles.ligne}>
                <span className={styles.rang}>#{f.rang}</span>
                <div className={styles.infos}>
                  <strong>{f.filiere.libelle}</strong>
                  <span style={{ color: 'var(--muted)', fontSize: '.85rem' }}>
                    {f.participants} participant{f.participants > 1 ? 's' : ''}
                  </span>
                </div>
                <Badge variant="eco">{kg(f.co2EviteKgParParticipant)} / participant</Badge>
              </Card>
            ))}
          </div>
        )}
        {donnees.filieresMasquees > 0 && (
          <p style={{ color: 'var(--muted)', fontSize: '.85rem', marginTop: 'var(--sp-2)' }}>
            {donnees.filieresMasquees} filière{donnees.filieresMasquees > 1 ? 's' : ''} encore masquée
            {donnees.filieresMasquees > 1 ? 's' : ''} (pas assez de participants).
          </p>
        )}
      </section>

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
