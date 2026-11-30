import espaceGuyBedos from '../assets/partenaires/espace-guy-bedos.png'
import it2s from '../assets/partenaires/it2s.png'
import uphf from '../assets/partenaires/uphf.png'
import styles from './Partenaires.module.css'

// Liste fixe : pour ajouter un partenaire, déposer son logo (PNG transparent, 240 px de haut au plus)
// dans `src/assets/partenaires/`, l'importer ici, puis redéployer le front.
// `lien` est facultatif : sans lien, le logo n'est pas cliquable.
type Partenaire = { nom: string; logo: string; lien?: string }

const PARTENAIRES: Partenaire[] = [
  { nom: 'Université Polytechnique Hauts-de-France', logo: uphf, lien: 'https://www.uphf.fr' },
  { nom: 'IT2S, Institut des transversalités des sports et de la santé', logo: it2s, lien: 'https://www.uphf.fr/it2s' },
  {
    nom: 'Espace Guy Bedos, EVaSion et épicerie solidaire',
    logo: espaceGuyBedos,
    lien: 'https://www.facebook.com/epiceriesolidaireanzin',
  },
]

export function Partenaires() {
  return (
    <section className={styles.section} aria-labelledby="titre-partenaires">
      <h2 id="titre-partenaires">Nos partenaires</h2>
      <ul className={styles.liste}>
        {PARTENAIRES.map((p) => {
          const image = <img src={p.logo} alt={p.nom} className={styles.logo} loading="lazy" />
          return (
            <li key={p.nom} className={styles.tuile}>
              {p.lien ? (
                <a href={p.lien} target="_blank" rel="noopener noreferrer" className={styles.lien}>
                  {image}
                </a>
              ) : (
                image
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
