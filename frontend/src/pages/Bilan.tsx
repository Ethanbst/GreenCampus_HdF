import { useEffect, useMemo, useState } from 'react'
import { Badge } from '../components/Badge'
import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { ApiError, dernierBilan, enregistrerBilan, questionsStand } from '../lib/api'
import type { Bilan as BilanData, BilanDetail, Categorie, Question } from '../lib/api'
import styles from './Bilan.module.css'

const LIBELLES_CATEGORIES: Record<string, string> = {
  transport: 'Transport',
  alimentation: 'Alimentation',
  logement: 'Logement',
  divers: 'Divers',
  servicesSocietaux: 'Services sociétaux',
}

const kg = (v: number) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: v < 100 ? 1 : 0 })} kg`

// Les valeurs « choix » reviennent au format interne de publicodes (une chaîne y est une
// constante entre quotes simples, ex. "'appartement'") : on les déquote pour matcher les <option>.
const dequoter = (v: number | string) => (typeof v === 'string' ? v.replace(/^'(.*)'$/, '$1') : String(v))

function grouper(questions: Question[]) {
  const groupes = new Map<string, Question[]>()
  for (const q of questions) {
    if (!groupes.has(q.categorie)) groupes.set(q.categorie, [])
    groupes.get(q.categorie)!.push(q)
  }
  return [...groupes.entries()]
}

export function Bilan() {
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [dernier, setDernier] = useState<BilanDetail | null>(null)
  const [vue, setVue] = useState<'chargement' | 'formulaire' | 'resultat'>('chargement')
  const [reponses, setReponses] = useState<Record<string, string>>({})
  const [resultat, setResultat] = useState<BilanData | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)

  useEffect(() => {
    Promise.all([questionsStand(), dernierBilan()])
      .then(([q, d]) => {
        setQuestions(q)
        setDernier(d)
        if (d) {
          setResultat(d)
          setReponses(Object.fromEntries(Object.entries(d.situation).map(([k, v]) => [k, dequoter(v)])))
          setVue('resultat')
        } else {
          setVue('formulaire')
        }
      })
      .catch((e) => setErreur(e instanceof ApiError ? e.message : 'Impossible de charger le bilan.'))
  }, [])

  const groupes = useMemo(() => (questions ? grouper(questions) : []), [questions])

  async function soumettre() {
    setErreur(null)
    setEnCours(true)
    const situation: Record<string, number | string> = {}
    for (const q of questions ?? []) {
      const valeur = reponses[q.dottedName]
      if (valeur === undefined || valeur === '') continue
      situation[q.dottedName] = q.type === 'nombre' ? Number(valeur) : valeur
    }
    try {
      const bilan = await enregistrerBilan(situation)
      setResultat(bilan)
      setVue('resultat')
    } catch (e) {
      setErreur(e instanceof ApiError ? e.message : 'Une erreur est survenue.')
    } finally {
      setEnCours(false)
    }
  }

  if (erreur && vue === 'chargement') return <main className="page">{erreur}</main>
  if (vue === 'chargement') return <main className="page">Chargement…</main>

  if (vue === 'resultat' && resultat) {
    return (
      <main className="page" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-5)' }}>
        <h1>Ton bilan</h1>
        <Card>
          <Badge variant="eco">{LIBELLES_CATEGORIES[resultat.categorieDominante]} en tête</Badge>
          <strong style={{ fontFamily: 'var(--font-display)', fontSize: '2.2rem' }}>{kg(resultat.totalKg)} CO2e / an</strong>
          <div className={styles.repartition}>
            {(Object.entries(resultat.parCategorie) as [Categorie, number][]).map(([cat, valeur]) => (
              <div key={cat} className={styles.ligneCategorie}>
                <span className={styles.nomCategorie}>{LIBELLES_CATEGORIES[cat] ?? cat}</span>
                <div className={styles.piste}>
                  <div
                    className={styles.remplissage}
                    style={{ width: `${Math.min(100, (100 * valeur) / resultat.totalKg)}%` }}
                  />
                </div>
                <span className={styles.valeurCategorie}>{kg(valeur)}</span>
              </div>
            ))}
          </div>
        </Card>
        {erreur && <p className={styles.erreur}>{erreur}</p>}
        <Button variant="secondary" onClick={() => setVue('formulaire')} style={{ width: 'fit-content' }}>
          Reprendre et compléter mes réponses
        </Button>
      </main>
    )
  }

  return (
    <main className="page" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-5)' }}>
      <div>
        <h1>Bilan carbone</h1>
        <p style={{ color: 'var(--muted)', marginTop: 'var(--sp-2)' }}>
          Réponds aux questions qui te concernent — les autres gardent la valeur moyenne française.
        </p>
      </div>

      {erreur && <p className={styles.erreur}>{erreur}</p>}

      {groupes.map(([categorie, qs]) => (
        <Card key={categorie}>
          <h2 style={{ fontSize: '1.1rem' }}>{LIBELLES_CATEGORIES[categorie] ?? categorie}</h2>
          <div className={styles.questions}>
            {qs.map((q) => (
              <div key={q.dottedName} className={styles.champ}>
                <label className={styles.label} htmlFor={q.dottedName}>
                  {q.question}
                </label>
                {q.type === 'nombre' ? (
                  <div className={styles.nombreAvecUnite}>
                    <input
                      id={q.dottedName}
                      type="number"
                      min={0}
                      className={styles.input}
                      value={reponses[q.dottedName] ?? ''}
                      onChange={(ev) => setReponses((r) => ({ ...r, [q.dottedName]: ev.target.value }))}
                    />
                    {q.unite && <span className={styles.unite}>{q.unite}</span>}
                  </div>
                ) : (
                  <select
                    id={q.dottedName}
                    className={styles.input}
                    value={reponses[q.dottedName] ?? ''}
                    onChange={(ev) => setReponses((r) => ({ ...r, [q.dottedName]: ev.target.value }))}
                  >
                    <option value="">Ne pas répondre</option>
                    {q.possibilites.map((p) => (
                      <option key={p.valeur} value={p.valeur}>
                        {p.titre}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ))}
          </div>
        </Card>
      ))}

      <div style={{ display: 'flex', gap: 'var(--sp-3)' }}>
        {dernier && (
          <Button variant="secondary" onClick={() => setVue('resultat')}>
            Annuler
          </Button>
        )}
        <Button onClick={soumettre} disabled={enCours || !questions}>
          {enCours ? 'Calcul en cours…' : 'Calculer mon bilan'}
        </Button>
      </div>
    </main>
  )
}
