import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/AuthContext'
import styles from './Layout.module.css'

const ONGLETS = [
  { to: '/bilan', label: 'Bilan' },
  { to: '/defis', label: 'Défis' },
  { to: '/suivi', label: 'Suivi' },
  { to: '/tableau-de-bord', label: 'Tableau de bord' },
]

export function Layout() {
  const { participant, deconnecter } = useAuth()

  return (
    <div>
      <header className={styles.header}>
        <strong className={styles.wordmark}>
          Green<span style={{ color: 'var(--brand)' }}>Campus</span>
        </strong>
        {participant && (
          <div className={styles.session}>
            <span>{participant.pseudo}</span>
            <button type="button" className={styles.deconnexion} onClick={deconnecter}>
              Se déconnecter
            </button>
          </div>
        )}
      </header>
      <nav className={styles.nav}>
        {ONGLETS.map((onglet) => (
          <NavLink
            key={onglet.to}
            to={onglet.to}
            className={({ isActive }) => `${styles.lien}${isActive ? ` ${styles.actif}` : ''}`}
          >
            {onglet.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  )
}
