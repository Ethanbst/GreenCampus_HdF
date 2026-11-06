import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Badge } from '../components/Badge'
import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { Field } from '../components/Field'
import { ApiError, listerFilieres } from '../lib/api'
import type { Annee, Filiere } from '../lib/api'
import { useAuth } from '../lib/AuthContext'
import styles from './Connexion.module.css'

const ANNEES: { valeur: Annee; libelle: string }[] = [
  { valeur: 'L1', libelle: 'Licence 1' },
  { valeur: 'L2', libelle: 'Licence 2' },
  { valeur: 'L3', libelle: 'Licence 3' },
  { valeur: 'BUT1', libelle: 'BUT 1' },
  { valeur: 'BUT2', libelle: 'BUT 2' },
  { valeur: 'BUT3', libelle: 'BUT 3' },
  { valeur: 'M1', libelle: 'Master 1' },
  { valeur: 'M2', libelle: 'Master 2' },
  { valeur: 'INGE1', libelle: 'Ingénieur 1' },
  { valeur: 'INGE2', libelle: 'Ingénieur 2' },
  { valeur: 'INGE3', libelle: 'Ingénieur 3' },
  { valeur: 'INGE4', libelle: 'Ingénieur 4' },
  { valeur: 'INGE5', libelle: 'Ingénieur 5' },
  { valeur: 'DOCTORAT', libelle: 'Doctorat' },
  { valeur: 'AUTRE', libelle: 'Autre' },
]

export function Connexion() {
  const { participant, inscrire, connecter } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'inscription' | 'connexion'>('inscription')
  const [filieres, setFilieres] = useState<Filiere[]>([])
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  const [codeAMemoriser, setCodeAMemoriser] = useState<string | null>(null)
  const [copie, setCopie] = useState(false)

  useEffect(() => {
    listerFilieres().then(setFilieres).catch(() => setErreur('Impossible de charger les filières.'))
  }, [])

  if (participant && !codeAMemoriser) return <Navigate to="/bilan" replace />

  async function soumettreInscription(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    setErreur(null)
    setEnCours(true)
    const donnees = new FormData(ev.currentTarget)
    try {
      const { codeRecuperation } = await inscrire({
        filiereId: Number(donnees.get('filiereId')),
        annee: donnees.get('annee') as Annee,
      })
      setCodeAMemoriser(codeRecuperation)
    } catch (e) {
      setErreur(e instanceof ApiError ? e.message : 'Une erreur est survenue.')
    } finally {
      setEnCours(false)
    }
  }

  async function soumettreConnexion(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    setErreur(null)
    setEnCours(true)
    const donnees = new FormData(ev.currentTarget)
    try {
      await connecter(String(donnees.get('codeRecuperation')))
      navigate('/bilan')
    } catch (e) {
      setErreur(e instanceof ApiError ? e.message : 'Une erreur est survenue.')
    } finally {
      setEnCours(false)
    }
  }

  async function copierCode() {
    if (!codeAMemoriser) return
    try {
      await navigator.clipboard.writeText(codeAMemoriser)
      setCopie(true)
    } catch {
      // copie indisponible : le code reste affiché et sélectionnable à la main.
    }
  }

  if (codeAMemoriser) {
    return (
      <main className="page">
        <Card>
          <Badge variant="pop">À conserver précieusement</Badge>
          <h1>Ton code de récupération</h1>
          <p style={{ color: 'var(--muted)' }}>
            Ce code ne sera plus jamais affiché. Note-le ou copie-le : il te permettra de retrouver ton
            compte si tu changes d'appareil ou effaces tes données de navigation.
          </p>
          <p className={styles.code}>{codeAMemoriser}</p>
          <div style={{ display: 'flex', gap: 'var(--sp-3)', flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={copierCode}>
              {copie ? 'Copié ✓' : 'Copier le code'}
            </Button>
            <Button variant="primary" onClick={() => navigate('/bilan')}>
              C'est noté, continuer
            </Button>
          </div>
        </Card>
      </main>
    )
  }

  return (
    <main className="page">
      <Link to="/" className={styles.retour}>
        ← Retour à l'accueil
      </Link>

      <div className={styles.centre}>
        <h1>
          Green<span style={{ color: 'var(--brand)' }}>Campus</span>
        </h1>
        <p style={{ color: 'var(--muted)', marginTop: 'var(--sp-2)' }}>
          Ton bilan carbone étudiant, tes défis de la semaine, en totale anonymité.
        </p>

        <div className={styles.onglets}>
          <button
            type="button"
            className={mode === 'inscription' ? styles.actif : undefined}
            onClick={() => setMode('inscription')}
          >
            Créer un compte
          </button>
          <button
            type="button"
            className={mode === 'connexion' ? styles.actif : undefined}
            onClick={() => setMode('connexion')}
          >
            J'ai déjà un code
          </button>
        </div>

        {erreur && (
          <p role="alert" className={styles.erreur}>
            {erreur}
          </p>
        )}

        {mode === 'inscription' ? (
          <form onSubmit={soumettreInscription} className={styles.form}>
            <label className={styles.label} htmlFor="filiereId">
              Filière
            </label>
            <select id="filiereId" name="filiereId" required className={styles.select}>
              <option value="">Choisis ta filière</option>
              {filieres.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.libelle}
                </option>
              ))}
            </select>

            <label className={styles.label} htmlFor="annee">
              Année
            </label>
            <select id="annee" name="annee" required className={styles.select}>
              <option value="">Choisis ton année</option>
              {ANNEES.map((a) => (
                <option key={a.valeur} value={a.valeur}>
                  {a.libelle}
                </option>
              ))}
            </select>

            <label className={styles.consentement}>
              <input type="checkbox" name="consentement" required />
              J'accepte que mes réponses anonymes servent aux statistiques collectives du campus.
            </label>

            <Button type="submit" disabled={enCours}>
              {enCours ? 'Création...' : 'Créer mon compte'}
            </Button>
          </form>
        ) : (
          <form onSubmit={soumettreConnexion} className={styles.form}>
            <Field label="Code de récupération" name="codeRecuperation" placeholder="XXXX-XXXX-XXXX-XXXX" required />
            <Button type="submit" disabled={enCours}>
              {enCours ? 'Connexion...' : 'Me reconnecter'}
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}
