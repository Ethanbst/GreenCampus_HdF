import { Link, NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/AuthContext'
import styles from './Layout.module.css'

const ONGLETS_PARTICIPANT = [
  { to: '/', label: 'Accueil', end: true },
  { to: '/bilan', label: 'Bilan' },
  { to: '/defis', label: 'Défis' },
  { to: '/suivi', label: 'Suivi' },
  { to: '/tableau-de-bord', label: 'Tableau de bord' },
]

const ONGLETS_PUBLIC = [
  { to: '/', label: 'Accueil', end: true },
  { to: '/tableau-de-bord', label: 'Tableau de bord' },
]

export function Layout() {
  const { participant, deconnecter } = useAuth()
  const onglets = participant ? ONGLETS_PARTICIPANT : ONGLETS_PUBLIC

  return (
    <div>
      <header className={styles.header}>
        <Link to="/" className={styles.wordmark}>
          Green<span style={{ color: 'var(--brand)' }}>Campus</span>
        </Link>
        <div className={styles.session}>
          {participant ? (
            <>
              <Link to="/mon-compte" className={styles.pseudo}>
                {participant.pseudo}
              </Link>
              <button type="button" className={styles.deconnexion} onClick={deconnecter}>
                Se déconnecter
              </button>
            </>
          ) : (
            <Link to="/connexion" className={styles.connexion}>
              Se connecter
            </Link>
          )}
        </div>
      </header>
      <nav className={styles.nav}>
        {onglets.map((onglet) => (
          <NavLink
            key={onglet.to}
            to={onglet.to}
            end={onglet.end}
            className={({ isActive }) => `${styles.lien}${isActive ? ` ${styles.actif}` : ''}`}
          >
            {onglet.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
      <footer className={styles.footer}>
        <Link to="/equipe">L'équipe</Link>
        <Link to="/confidentialite">Protection des données</Link>
      </footer>
    </div>
  )
}
