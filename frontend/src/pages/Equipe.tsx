import { Card } from '../components/Card'
import styles from './Equipe.module.css'

interface Developpeur {
  prenom: string
  nom: string
}

const DEVELOPPEURS: Developpeur[] = [
  { prenom: 'Ethan', nom: 'Bastien' },
  { prenom: 'Ethan', nom: 'Joets' },
  { prenom: 'Mahdi', nom: 'Fahs' },
]

const AUTRES_MEMBRES: string[] = [
  'Gyhane',
  'Yanis',
  'Conscience Fredlain',
  'Evan',
  'Romain',
  'Thea',
  'Theo',
  'Nathan',
  'Lilou',
  'Léo',
  'Vicky',
  'Kessy',
  'Noa',
  'Glodie',
  'Samia',
  'Mélissande',
  'Ayoub',
  'Oceane',
  'Florian',
  'Pierre',
  'Pauline',
  'Valentin',
  'Victor',
  'Arthur',
]

export function Equipe() {
  return (
    <main className="page">
      <h1>L'équipe</h1>
      <p className={styles.intro}>
        GreenCampus HdF est un projet étudiant du module polytechnique « Agir pour modifier son
        empreinte écologique » (UPHF / INSA Hauts-de-France).
      </p>

      <div className={styles.sections}>
        <Card>
          <h2>Développeurs</h2>
          <p className={styles.legende}>Conception et développement de l'application.</p>
          <ul className={styles.liste}>
            {DEVELOPPEURS.map((d) => (
              <li key={`${d.prenom}-${d.nom}`}>
                {d.prenom} {d.nom}
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2>Autres membres du groupe</h2>
          <p className={styles.legende}>Contenu, questions du stand, animation le jour J.</p>
          <ul className={styles.liste}>
            {AUTRES_MEMBRES.map((prenom) => (
              <li key={prenom}>{prenom}</li>
            ))}
          </ul>
        </Card>
      </div>
    </main>
  )
}
