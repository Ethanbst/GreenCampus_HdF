import { Link } from 'react-router-dom'
import { Card } from '../components/Card'
import styles from './ProtectionDonnees.module.css'

export function ProtectionDonnees() {
  return (
    <main className="page">
      <h1>Protection des données</h1>
      <p style={{ color: 'var(--muted)', marginTop: 'var(--sp-2)' }}>
        GreenCampus HdF est un projet étudiant du module « Agir pour modifier son empreinte
        écologique » (UPHF / INSA Hauts-de-France). Cette page explique simplement quelles
        données sont utilisées, pourquoi, et comment les contrôler.
      </p>

      <div className={styles.sections}>
        <Card>
          <h2>Aucune donnée d'identité</h2>
          <p>
            Ton compte n'est associé à aucun nom, email ou numéro de téléphone. À l'inscription,
            un pseudo et un code de récupération sont générés automatiquement : c'est tout ce qui
            t'identifie. Personne, pas même l'équipe du projet, ne peut relier ton compte à ton
            identité réelle.
          </p>
        </Card>

        <Card>
          <h2>Ce qui est utilisé</h2>
          <ul className={styles.liste}>
            <li>Pseudo et code de récupération (générés, pas choisis)</li>
            <li>Filière et année d'études</li>
            <li>Réponses à ton bilan carbone et à tes questionnaires de suivi</li>
            <li>Les défis auxquels tu t'engages et leur résultat</li>
          </ul>
          <p>
            Le questionnaire de suivi ne comporte aucun champ de texte libre : seulement des
            choix et des échelles, pour qu'il reste impossible d'y écrire une information
            personnelle par mégarde.
          </p>
        </Card>

        <Card>
          <h2>Pourquoi</h2>
          <p>
            Ces données servent uniquement à te proposer un bilan et des défis personnalisés, et
            à construire les statistiques collectives et anonymes affichées sur le{' '}
            <Link to="/tableau-de-bord">tableau de bord</Link>, sans aucune revente, aucun usage
            publicitaire, aucun traceur ni outil de mesure d'audience.
          </p>
        </Card>

        <Card>
          <h2>Qui y a accès</h2>
          <p>
            L'équipe du projet peut consulter les pseudos et l'activité des comptes dans
            l'administration, uniquement pour repérer et limiter les abus (réponses en rafale,
            triche sur les défis). Ces données restent pseudonymes : l'équipe ne voit jamais ton
            identité réelle, qu'elle ne connaît pas.
          </p>
        </Card>

        <Card>
          <h2>Anonymat du tableau de bord</h2>
          <p>
            Le classement public par filière n'affiche une moyenne qu'à partir d'un nombre
            minimum de participants. En dessous de ce seuil, rien n'est affiché, pour qu'une
            moyenne ne puisse jamais être rattachée à une poignée de personnes identifiables.
          </p>
        </Card>

        <Card>
          <h2>Combien de temps</h2>
          <p>
            Les données sont conservées le temps du projet, jusqu'au 21 décembre 2026, puis
            supprimées de la base.
          </p>
        </Card>

        <Card>
          <h2>Tes droits</h2>
          <p>
            Tu n'as besoin de contacter personne : depuis{' '}
            <Link to="/mon-compte">Mon compte</Link>, tu peux à tout moment consulter ton profil,
            modifier ta filière ou ton année, ou supprimer définitivement ton compte et toutes
            tes données, immédiatement.
          </p>
        </Card>
      </div>
    </main>
  )
}
