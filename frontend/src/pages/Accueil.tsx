import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge } from '../components/Badge'
import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { ApiError, listerEvenements } from '../lib/api'
import type { Evenement } from '../lib/api'
import { useAuth } from '../lib/AuthContext'
import styles from './Accueil.module.css'

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

export function Accueil() {
  const { participant } = useAuth()
  const navigate = useNavigate()
  const [evenements, setEvenements] = useState<Evenement[] | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)

  useEffect(() => {
    listerEvenements()
      .then(setEvenements)
      .catch((e) => setErreur(e instanceof ApiError ? e.message : 'Impossible de charger les évènements.'))
  }, [])

  return (
    <main className="page">
      <h1>
        Green<span style={{ color: 'var(--brand)' }}>Campus</span>
      </h1>
      <p style={{ color: 'var(--muted)', marginTop: 'var(--sp-2)' }}>
        Ton bilan carbone étudiant, tes défis de la semaine, en totale anonymité.
      </p>

      <div className={styles.cta}>
        {participant ? (
          <Button onClick={() => navigate('/bilan')}>Accéder à mon espace</Button>
        ) : (
          <Button onClick={() => navigate('/connexion')}>Créer un compte / se connecter</Button>
        )}
        <Button variant="secondary" onClick={() => navigate('/tableau-de-bord')}>
          Voir le tableau de bord
        </Button>
      </div>

      <section className={styles.evenements}>
        <h2>Prochains évènements</h2>

        {erreur && <p className={styles.erreur}>{erreur}</p>}

        {!erreur && !evenements && <p style={{ color: 'var(--muted)' }}>Chargement…</p>}

        {evenements && evenements.length === 0 && (
          <p style={{ color: 'var(--muted)' }}>Aucun évènement programmé pour le moment.</p>
        )}

        {evenements && evenements.length > 0 && (
          <div className={styles.liste}>
            {evenements.map((e) => (
              <Card key={e.id} className={styles.carte}>
                <Badge variant="pop">{formatDate(e.dateDebut)}</Badge>
                <h3>{e.titre}</h3>
                {e.lieu && <p className={styles.lieu}>{e.lieu}</p>}
                {e.description && <p>{e.description}</p>}
              </Card>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}
