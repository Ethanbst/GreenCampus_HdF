<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="identite/logo/logo-horizontal-blanc.svg">
    <img src="identite/logo/logo-horizontal.svg" alt="GreenCampus HdF" width="420">
  </picture>
</p>

<p align="center">
  <strong>Mesurer son empreinte carbone, la réduire par petits défis, et voir l'effet collectif du campus.</strong><br>
  Application web étudiante, anonyme et sans donnée personnelle, construite sur le modèle Nos Gestes Climat de l'ADEME.
</p>

<p align="center">
  Projet du module polytechnique « Agir pour modifier son empreinte écologique » · UPHF / IT2S · campus du Mont-Houy, Valenciennes
</p>

---

> [!NOTE]
> **Le site est fermé depuis décembre 2026**, comme prévu dès le début du projet. Toutes les données
> (comptes, bilans, défis, réponses) ont été supprimées le 20 décembre 2026 ; seuls des totaux anonymes ont été gardés
> pour le rapport. Ce dépôt reste ouvert pour montrer comment l'application était construite.
>
> Les autres documents du dépôt (`backend/README.md`, `SECURITY.md`, `RGPD.md`…) ont servi à l'équipe
> pendant le projet : ils décrivent le code tel qu'il était à la fermeture du site.

## En chiffres

Bilan des actions, du lancement du site (22 novembre 2026) aux derniers exports (17 décembre 2026).

| 99 | ≈ 900 kg | 172 |
|:---:|:---:|:---:|
| étudiants inscrits | de CO2e évités en moins d'un mois | vêtements remis en circulation |

### L'application

| Chiffre | Ce qu'il mesure |
|---|---|
| **82** | bilans carbone complets |
| **7,9 t** | de CO2e par an : empreinte moyenne des participants (dernier bilan de chacun, modèle Nos Gestes Climat) |
| **168** | défis choisis |
| **61 tenus, 4 non tenus** | soit **94 %** de défis tenus parmi ceux dont le résultat a été déclaré |
| **579 kg** | de CO2e évités par les défis tenus (gain calculé sur le bilan de chaque étudiant) |

Défis les plus choisis : « Venir sans voiture » et « Volaille plutôt que bœuf » (22 fois chacun), « Semaine
100 % végétarienne » et « Viande à 2 repas maximum » (18), « Courses zéro déchet » et « Covoiturer » (13).

### La donnerie de vêtements

Collecte le 27 novembre et distribution solidaire le 4 décembre 2026, à la bibliothèque universitaire du Mont-Houy.

| Chiffre | Ce qu'il mesure |
|---|---|
| **172 pièces (53,6 kg)** | récupérées et triées par type et par matière (62 t-shirts ou polos, 27 jeans, 20 jupes ou robes, 19 pantalons ou shorts, 18 pulls, 8 chemises) |
| **52 pièces (14,9 kg)** | données gratuitement, à 35 personnes |
| **120 pièces** | remises à l'Espace Guy Bedos pour ses bénéficiaires |
| **346 kg** | de CO2e de fabrication évités, d'après les facteurs d'émission d'[Ecobalyse](https://ecobalyse.beta.gouv.fr) (outil public de l'État) |

Au questionnaire des donateurs, 9 personnes sur 11 se disent très sensibilisées au réemploi, 9 sur 11 comptent
donner ou réutiliser davantage, et 6 sur 11 auraient laissé leurs vêtements au placard sans la donnerie.

> [!IMPORTANT]
> Les défis sont **déclaratifs** : rien ne permet de vérifier qu'ils ont vraiment été tenus. Et moins d'un mois
> ne suffit pas pour mesurer une évolution des bilans eux-mêmes. Ces chiffres donnent un ordre de grandeur,
> pas une mesure.

## Pourquoi ce projet

Beaucoup d'étudiants savent que leur mode de vie a un impact sur le climat, mais peu savent **où** se
trouve vraiment leur empreinte, ni **quels gestes** pèsent le plus. Les simulateurs existants donnent un
chiffre, puis s'arrêtent là.

GreenCampus HdF a été pensé pour aller un peu plus loin, à l'échelle d'un campus :

- **comprendre** : un bilan carbone fiable, calculé avec le modèle officiel de l'ADEME ;
- **agir** : des défis hebdomadaires choisis selon son propre bilan, avec le CO2 évité calculé pour soi ;
- **tenir dans le temps** : des rappels à une et deux semaines pour revenir, valider ses défis et dire ce qui a changé ;
- **se sentir moins seul** : un tableau de bord collectif où chaque filière voit ce que le campus a économisé ensemble.

Le tout **sans demander ni nom, ni e-mail, ni téléphone** : l'application devait pouvoir être utilisée
sur un stand, en quelques minutes, sans freiner personne.

## Ce que l'application permet de faire

### Côté étudiant

| Écran | Ce qu'on y fait |
|---|---|
| **Accueil** | Présentation du projet et des évènements à venir (stand, donnerie de vêtements). |
| **Inscription anonyme** | Un pseudo est généré (`LoutreAgile42`) avec un code de récupération à garder. On choisit seulement sa filière et son année. Un QR code permet de se reconnecter sur un autre appareil. |
| **Bilan carbone** | Questionnaire court (5 à 7 minutes) sur le transport, l'alimentation, le logement et la consommation. L'estimation se met à jour en direct pendant la saisie. Le résultat est comparé à la moyenne du campus et à l'objectif de 2 t par an. |
| **Défis** | Jusqu'à 3 défis par semaine, proposés selon la catégorie qui pèse le plus dans son bilan. Le CO2 évité est calculé pour sa propre situation : manger moins de viande rapporte beaucoup à un gros mangeur de viande, rien à un végétarien. |
| **Suivi** | Questionnaires courts à J+7 et J+14, avec rappels par notification sur téléphone (application installable, Android et iPhone). |
| **Tableau de bord** | Classement des filières par CO2 évité par participant, défis les plus choisis, empreinte moyenne par catégorie. Mis à jour en direct, pensé aussi pour l'écran du stand. |
| **IA responsable** | Un guide sourcé sur l'impact réel de l'IA générative (ce qui consomme vraiment, ce qui consomme peu) et un quiz anonyme. |
| **Mon compte** | Modifier sa filière ou son année, ou supprimer son compte et toutes ses données en un clic. |

### Côté équipe (interface `/admin/`)

- **Vue d'ensemble** : participants, bilans, défis tenus, abonnés aux rappels, graphiques d'évolution.
- **Jour J et Vêtements** : compteurs du stand et saisie des vêtements récupérés ou donnés, par type et par
  matière, avec le CO2 évité estimé à partir des données Ecobalyse (outil du gouvernement).
- **Évènements, Message du site, Questionnaire** : publier un évènement, afficher un bandeau d'information,
  ajuster les questions du bilan sans toucher au code.
- **Participants** : alertes anti-triche (défis validés trop vite, bilans en rafale…), exclusion du
  classement, correction d'un bilan.
- **Journal, Sécurité, Comptes admin** : chaque action de l'équipe est tracée ; comptes nominatifs avec mot de
  passe généré, rôle « bénévole » limité au stand pour les personnes qui ne font que la saisie.
- **Mode maintenance** : remplacer tout le site par une page d'attente en un clic, sans redémarrer.

## Principes qui ont guidé la conception

- **Anonyme par construction.** Aucune donnée d'identité n'est collectée. Le code de récupération est stocké
  haché (argon2) : même une fuite de la base ne permet pas de se connecter à la place de quelqu'un.
- **Des chiffres fiables.** Les bilans et le CO2 évité sont toujours recalculés par le serveur avec le modèle
  Nos Gestes Climat ; un total envoyé par le navigateur est ignoré. Chaque chiffre du guide IA renvoie à une source.
- **Ne stigmatiser personne.** Le classement porte sur le CO2 **évité**, pas sur l'empreinte. Une filière
  n'apparaît qu'à partir de 5 participants, pour qu'on ne puisse reconnaître personne.
- **Une durée de vie limitée et annoncée.** Dès l'inscription, les participants savaient que leurs données
  seraient supprimées à la fin du projet, au plus tard le 21 décembre 2026 ; elles l'ont été le 20 décembre (voir [RGPD.md](RGPD.md)).
- **Sécurité prise au sérieux.** Audit OWASP Top 10 avant la mise en ligne, recherche de secrets et de
  vulnérabilités à chaque modification, sessions en cookie `HttpOnly` révocables (voir [SECURITY.md](SECURITY.md)).

## Technologies

| Partie | Outils |
|---|---|
| Calcul carbone | [`@incubateur-ademe/nosgestesclimat`](https://nosgestesclimat.fr) + `publicodes` (modèle officiel de l'ADEME) |
| API | Node.js 22, TypeScript, Fastify 5, Zod 4 (validation et documentation OpenAPI), Prisma 6, PostgreSQL 17 |
| Site étudiant | React, Vite, TypeScript, CSS Modules, application web installable (Web Push) |
| Administration | HTML, CSS et JavaScript sans étape de construction, servis par l'API |
| Qualité | Vitest, Playwright (parcours de bout en bout), GitHub Actions, Dependabot, gitleaks |
| Hébergement | AWS (Stockholm) : une VM avec Nginx et Docker, base RDS privée et chiffrée |

## Structure du dépôt

| Dossier | Contenu |
|---|---|
| [`backend/`](backend/README.md) | API REST et interface d'administration (`/admin/`). Sa documentation détaille toutes les routes et le fonctionnement interne. |
| [`frontend/`](frontend/README.md) | Site étudiant (React). |
| [`deploiement/`](deploiement/README.md) | Mise en ligne sur AWS (configuration Nginx, procédure complète) et page de fermeture du site. |
| [`identite/`](identite/README.md) | Logo (SVG et PNG), charte graphique et générateur du logo. |
| `docker-compose.yml`, `docker/` | Base PostgreSQL de développement (crée aussi la base de test). |
| `scripts/dev.ps1` | Démarrage du développement local en une commande sous Windows. |
| [`SECURITY.md`](SECURITY.md) | Modèle de menaces, Top 10 OWASP 2025, checklist de mise en production. |
| [`AUDIT_SECURITE.md`](AUDIT_SECURITE.md) | Méthode de l'audit de sécurité mené avant la mise en ligne (OWASP, RGPD, ANSSI). |
| [`RGPD.md`](RGPD.md) | Registre des traitements, analyse d'impact, sous-traitants, suppression en fin de projet. |
| `.github/` | Intégration continue en 5 jobs : backend (tests, types, audit), frontend (lint, build, audit), parcours de bout en bout dans un vrai navigateur, image Docker de production, recherche de secrets dans tout l'historique. |

## Lancer le projet en local

Prérequis : Node.js 22 et Docker.

```bash
docker compose up -d            # base PostgreSQL

cd backend
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev
npm run db:seed                 # filières, défis, vêtements
npm run db:seed-demo            # facultatif : faux participants pour voir un rendu réaliste
npm run dev                     # API sur http://localhost:4000

cd ../frontend
npm install
npm run dev                     # site sur http://localhost:5173
```

Sous Windows, `scripts/dev.ps1` fait tout cela d'un coup. L'activation de l'administration et la création
du premier compte sont expliquées dans [backend/README.md](backend/README.md#activer-ladministration-et-créer-le-premier-compte).

## L'équipe

GreenCampus HdF a été mené par un groupe d'étudiants de l'UPHF : 27 personnes entre le développement,
la communication, le stand, la donnerie de vêtements et la vidéo finale. Développement : Ethan Bastien,
Ethan Joets et Mahdi Fahs. La liste complète figure sur la page [Équipe](frontend/src/pages/Equipe.tsx) du site.

Merci à l'**UPHF** et à l'**IT2S** pour leur soutien, à l'**Espace Guy Bedos** et à la bibliothèque
universitaire pour l'accueil de la donnerie, et à l'**ADEME** pour le modèle Nos Gestes Climat, librement
réutilisable, sur lequel repose tout le calcul.

Contact : ethanbst.pro@gmail.com

## Droits

Ce dépôt est publié pour montrer le travail réalisé. Il n'est pas sous licence libre : le code, le logo et
les contenus restent la propriété de leurs auteurs (tous droits réservés).
