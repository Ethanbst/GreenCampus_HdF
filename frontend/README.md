# Frontend GreenCampus HdF

Interface étudiante : page d'accueil publique (évènements), connexion anonyme, bilan carbone,
défis hebdomadaires, suivi J+7/J+14, tableau de bord collectif, gestion de son compte, page de
protection des données et page équipe. React + Vite + TypeScript.

Démarrage, architecture de déploiement et détail de l'API consommée : voir
[`backend/README.md`](../backend/README.md), sections 2 (« Démarrer en local ») et 5
(« Ce que l'infra doit faire »). Ce fichier ne duplique pas cette doc.

## Démarrage rapide

```bash
npm install
npm run dev   # http://localhost:5173, nécessite le backend lancé sur :4000
```

## Structure

```
src/
├── components/   Button, Badge, Card, Field (CSS Modules) + Layout, ProtectedRoute
├── lib/           client API (api.ts), contexte d'authentification (AuthContext.tsx), annees.ts
├── pages/         un écran par fichier : Accueil, Connexion, Bilan, Defis, Suivi, TableauDeBord,
│                  MonCompte, ProtectionDonnees, Equipe
├── styles/        tokens.css (identité : couleurs, typo, rayons) + base.css (reset)
├── App.tsx        routage (React Router)
└── main.tsx       point d'entrée, imports des polices auto-hébergées
```

Identité visuelle : [charte graphique](https://claude.ai/artifact/8TXAdKZXBFRKRc94AGTESE).

## Routage

`/` est la page d'accueil publique (`Accueil`, aucune session requise). La connexion
(inscription/reconnexion) est sur `/connexion`, pas sur `/`. `/mon-compte` (protégé) permet
de modifier sa filière/année ou de supprimer son compte, accessible en cliquant sur son
pseudo dans l'en-tête. `/confidentialite` (public) est la page de protection des données,
accessible depuis le pied de page et depuis la case de consentement de l'inscription.
`/equipe` (public) liste les développeurs et les autres membres du groupe (prénom seul +
initiale du nom), accessible depuis le pied de page.
