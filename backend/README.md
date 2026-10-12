# Backend GreenCampus HdF

API REST de l'application GreenCampus HdF : bilan carbone basé sur le modèle **Nos Gestes Climat** de l'ADEME, défis hebdomadaires, relances à J+7 et J+14, et tableau de bord collectif anonyme.

**Stack** : Node.js 22, TypeScript, Fastify 5, Prisma 6, PostgreSQL 17, Zod 4, publicodes, Vitest.

---

## Sommaire

1. [État d'avancement](#1-état-davancement)
2. [Démarrer en local](#2-démarrer-en-local)
3. [Parcours utilisateur et routes](#3-parcours-utilisateur-et-routes)
4. [Ce que le front doit faire](#4-ce-que-le-front-doit-faire)
5. [Ce que l'infra doit faire](#5-ce-que-linfra-doit-faire)
6. [Fonctionnement détaillé](#6-fonctionnement-détaillé)
7. [Sécurité et RGPD](#7-sécurité-et-rgpd)
8. [Tests](#8-tests)
9. [Organisation du code](#9-organisation-du-code)
10. [Reste à faire et limites connues](#10-reste-à-faire-et-limites-connues)

---

## 1. État d'avancement

| Fonctionnalité | État | Vérifié par |
|---|---|---|
| Inscription anonyme (pseudo et code de récupération) | ✅ Fonctionnel | Tests automatiques, essai manuel |
| Reconnexion par code, profil, suppression du compte (RGPD) | ✅ Fonctionnel | Tests automatiques, essai manuel |
| Bilan carbone avec le modèle Nos Gestes Climat, recalculé côté serveur | ✅ Fonctionnel | Tests automatiques, essai manuel, test de charge (30 bilans simultanés) |
| Version courte du bilan pour le stand (29 questions) | ✅ Fonctionnel | Tests automatiques |
| Catalogue de 22 défis, gains de CO2 calculés par le modèle de l'ADEME | ✅ Fonctionnel | Tests automatiques, essai manuel |
| Engagements (3 par semaine), validation, impact personnel | ✅ Fonctionnel | Tests automatiques, essai manuel |
| Questionnaires de suivi J+7 et J+14 | ✅ Fonctionnel | Tests automatiques, essai manuel |
| Notifications de relance Web Push | ✅ Logique d'envoi testée | Tests automatiques avec un faux envoyeur. ⚠️ Réception réelle à vérifier dans Chrome ou Edge |
| Tableau de bord collectif (seuil d'anonymat, classement des filières) | ✅ Fonctionnel | Tests automatiques, essai manuel |
| Documentation interactive de l'API (Swagger / OpenAPI) | ✅ Fonctionnel | `/docs` |
| Interface de test (`/demo/`) | ✅ Fonctionnel | Essai manuel complet |
| Image Docker de production | ✅ Écrite, compilation vérifiée | ⚠️ Image pas encore construite ni déployée |
| Interface d'administration (gestion des défis, export CSV) | ❌ Pas encore fait | Voir [section 10](#10-reste-à-faire-et-limites-connues) |

**41 tests automatiques** passent (unitaires et intégration sur une vraie base PostgreSQL).

---

## 2. Démarrer en local

Prérequis : **Node.js 22+** et **Docker Desktop** (lancé).

```bash
# Depuis la racine du dépôt : base PostgreSQL de développement (crée aussi les bases de test)
docker compose up -d

cd backend
npm install
cp .env.example .env          # puis remplacer JWT_SECRET (commande indiquée dans le fichier)
npx prisma migrate deploy     # crée les tables
npm run db:seed               # insère les 16 filières et les 22 défis
npm run dev                   # API sur http://localhost:4000
```

| Adresse | Contenu |
|---|---|
| http://localhost:4000/demo/ | Interface de test : compte, bilan, défis, suivi, tableau de bord |
| http://localhost:4000/docs | Documentation interactive de l'API (Swagger), avec un bouton « Try it out » sur chaque route |
| http://localhost:4000/docs/json | Spécification OpenAPI brute, pour générer les types côté front |
| `npx prisma studio` | Interface pour parcourir la base sur http://localhost:5555 |

### Scripts

| Commande | Rôle |
|---|---|
| `npm run dev` | Serveur avec rechargement automatique |
| `npm test` | Tests unitaires et d'intégration (base `greencampus_test`) |
| `npm run typecheck` | Vérification des types (src, tests, prisma) |
| `npm run build` puis `npm start` | Compilation dans `dist/`, puis démarrage en production |
| `npm run db:migrate` | Nouvelle migration après une modification de `prisma/schema.prisma` (terminal interactif) |
| `npm run db:seed` | (Ré)insère les filières et le catalogue de défis, sans doublon |

> Sous Windows avec Git Bash, `curl` envoie mal les accents passés en ligne de commande (erreur « Content-Length »). Pour tester à la main, utiliser `/demo/` ou `/docs`.

---

## 3. Parcours utilisateur et routes

### Le parcours prévu

```
Stand (J0)                          Chez soi                       J+7 / J+14
──────────                          ────────                       ──────────
1. Scanne le QR code                5. Se reconnecte avec son code 8. Reçoit une notification
2. Crée un compte anonyme           6. Complète son bilan          9. Valide ses défis
   → garde son code                 7. Valide ses défis de la      10. Répond au questionnaire
3. Bilan version courte (5-7 min)      semaine
4. Choisit 1 à 3 défis
                  ↘ Le tableau de bord du stand se met à jour en direct ↙
```

### Toutes les routes

🔒 = jeton obligatoire (`Authorization: Bearer <jeton>`).

| Méthode | Route | Rôle |
|---|---|---|
| **Compte** | | |
| GET | `/api/filieres` | Liste des filières pour le formulaire d'inscription |
| POST | `/api/participants` | Inscription anonyme : `{ filiereId, annee, consentement: true }` → pseudo, code de récupération (affiché une seule fois), jeton |
| POST | `/api/sessions` | Reconnexion : `{ codeRecuperation }` → jeton |
| GET 🔒 | `/api/me` | Mon profil |
| PATCH 🔒 | `/api/me` | Modifier filière ou année |
| DELETE 🔒 | `/api/me` | Supprimer mon compte et **toutes** mes données |
| **Bilan** | | |
| GET | `/api/bilans/questions-stand` | Les 29 questions de la version courte (texte, type, unité, choix possibles) |
| POST 🔒 | `/api/bilans` | Enregistrer un bilan : `{ type: "STAND" \| "COMPLET", situation: { "<question>": <réponse> } }` |
| GET 🔒 | `/api/bilans` | Historique de mes bilans |
| GET 🔒 | `/api/bilans/dernier` | Mon dernier bilan **avec mes réponses** (pour le reprendre) ; 404 s'il n'y en a pas |
| **Défis** | | |
| GET 🔒 | `/api/defis` | Catalogue personnalisé selon mon bilan, avec 3 défis recommandés |
| POST 🔒 | `/api/engagements` | M'engager sur un défi cette semaine : `{ defiId }` |
| GET 🔒 | `/api/engagements?periode=semaine\|tout` | Mes défis |
| PATCH 🔒 | `/api/engagements/:id` | `{ statut: "VALIDE" \| "NON_TENU" }` |
| DELETE 🔒 | `/api/engagements/:id` | Retirer un défi encore en cours |
| GET 🔒 | `/api/me/impact` | CO2 évité grâce à mes défis validés |
| **Suivi et relances** | | |
| GET 🔒 | `/api/suivis/a-faire` | Mes questionnaires J+7 / J+14 non remplis, avec leurs questions et leur date |
| POST 🔒 | `/api/suivis` | Répondre : `{ etape: "J7" \| "J14", reponses: { ... } }` |
| GET | `/api/push/cle-publique` | Clé publique pour s'abonner aux notifications (`null` si désactivées) |
| POST 🔒 | `/api/push/abonnement` | Enregistrer l'abonnement du navigateur (`subscription.toJSON()`) |
| DELETE 🔒 | `/api/push/abonnement` | Désactiver les notifications : `{ endpoint }` |
| **Tableau de bord** | | |
| GET | `/api/tableau-de-bord` | Statistiques collectives anonymes (public) |
| **Développement uniquement** (absent en production) | | |
| POST 🔒 | `/api/dev/vieillir-bilans` | Reculer mes bilans de N jours : `{ jours }` |
| POST | `/api/dev/relances` | Envoyer les notifications tout de suite |

Le détail des corps de requête et des réponses est dans **`/docs`**.

### Format des erreurs

Toutes les erreurs ont la même forme, avec un **message en français affichable tel quel** :

```json
{ "code": "SITUATION_INVALIDE", "message": "Certaines réponses ne sont pas valides.",
  "details": [{ "champ": "logement . type", "message": "Valeur attendue parmi : maison, appartement, autre." }] }
```

| Code | Statut | Quand |
|---|---|---|
| `REQUETE_INVALIDE` | 400 | Champ manquant ou mal formé (avec `details`), JSON invalide |
| `FILIERE_INCONNUE` | 400 | Filière inexistante |
| `SITUATION_INVALIDE` | 400 | Réponse de bilan invalide (avec `details`) |
| `REPONSES_INVALIDES` | 400 | Réponse de suivi invalide (avec `details`) |
| `CODE_INVALIDE` | 401 | Mauvais code de récupération |
| `SESSION_INVALIDE` | 401 | Jeton absent, expiré, ou compte supprimé → renvoyer vers la reconnexion |
| `AUCUN_BILAN`, `DEFI_INCONNU`, `ENGAGEMENT_INCONNU`, `INTROUVABLE` | 404 | Ressource absente |
| `LIMITE_DEFIS`, `DEJA_ENGAGE`, `DEFI_NON_PERTINENT`, `ENGAGEMENT_TERMINE` | 409 | Règle des défis non respectée |
| `SUIVI_PAS_ENCORE_DISPONIBLE`, `SUIVI_DEJA_REMPLI` | 409 | Questionnaire trop tôt ou déjà rempli |
| `TROP_DE_REQUETES` | 429 | Limite de débit atteinte |
| `ERREUR_INTERNE` | 500 | Erreur serveur (détail dans les logs uniquement) |

---

## 4. Ce que le front doit faire

L'interface `/demo/` montre un exemple qui fonctionne pour chaque point ci-dessous (`demo/app.js`). Elle sert de référence, pas de modèle de design.

### Configuration
- Le front tourne sur `http://localhost:5173` (Vite) : c'est l'origine autorisée par défaut (`CORS_ORIGIN`). Pour une autre adresse, l'ajouter dans `.env` (plusieurs origines séparées par des virgules).
- Générer les types TypeScript depuis `http://localhost:4000/docs/json` (par exemple avec `openapi-typescript`) pour rester synchronisé avec l'API.

### Compte et session
- **Afficher le code de récupération une seule fois**, en grand, avec un **QR code** (bibliothèque côté front, par exemple `qrcode`) et un bouton « copier ». L'API ne le renverra jamais. Insister pour qu'il soit gardé (capture d'écran).
- Stocker le jeton (par exemple dans `localStorage`) et l'envoyer dans `Authorization: Bearer …`.
- Sur une erreur `401 SESSION_INVALIDE` : effacer le jeton et proposer la reconnexion par code.
- La case de consentement est obligatoire (`consentement: true`). Lier une page de mentions RGPD (voir [section 7](#7-sécurité-et-rgpd)).

### Bilan carbone : point important
- `GET /api/bilans/questions-stand` donne la liste, les textes, les types (`nombre`, `choix`, `oui-non`), les unités et les libellés des choix.
- **Une question non posée vaut la moyenne française.** Par exemple, sans réponse à « km en voiture », le calcul compte 11 849 km/an, ce qui gonfle le transport d'un étudiant. Le front doit donc :
  1. installer les mêmes paquets (`publicodes` et `@incubateur-ademe/nosgestesclimat`) pour **savoir quelles questions sont applicables** selon les réponses précédentes. Exemple : « motorisation » et « km » seulement si la personne utilise une voiture ; « heures de bus » seulement si elle prend le bus ;
  2. poser toutes les sous-questions applicables ;
  3. idéalement, afficher une **estimation en direct** pendant la saisie (le calcul tourne aussi dans le navigateur). Le résultat officiel reste celui renvoyé par l'API.
- Les 6 questions `alimentation . plats . … . nombre` forment un seul écran (« Combien de repas de chaque type par semaine ? », total d'environ 14).
- Format des réponses : nombre, `"oui"` / `"non"` (ou `true` / `false`), ou la `valeur` d'un choix (`"appartement"`). Ne jamais envoyer de formule.
- Pour reprendre un bilan chez soi : `GET /api/bilans/dernier` renvoie `situation`. Les choix y sont entre apostrophes (`"'appartement'"`), à retirer pour pré-remplir.
- La version complète (`type: "COMPLET"`) peut utiliser **toutes** les questions du modèle, pas seulement les 29.

### Résultat et défis
- Afficher `totalKg` (en tonnes : ÷ 1000), le détail `parCategorie` et `categorieDominante`. Repères utiles : moyenne française ≈ 8,3 t, objectif 2050 ≈ 2 t.
- `GET /api/defis` renvoie les défis déjà triés : les 3 premiers ont `recommande: true`. Afficher la `source` de chaque défi (crédibilité, et argument pour la vidéo).
- Gérer les 409 avec le `message` renvoyé (3 défis maximum par semaine, défi déjà choisi, défi non pertinent).
- La validation est **déclarative** (« Tenu » / « Non tenu ») : le dire clairement à l'utilisateur.

### Suivi et notifications
- `GET /api/suivis/a-faire` décrit tout le formulaire : `choix` → boutons radio, `echelle` → curseur ou liste de `min` à `max`. Si `disponible: false`, afficher la date `disponibleLe`.
- **Notifications** : il faut un **service worker** (exemple : `demo/sw.js`) qui affiche la notification reçue (`{ titre, corps, url }`). Ensuite :
  1. `GET /api/push/cle-publique` ;
  2. `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clePublique })` ;
  3. `POST /api/push/abonnement` avec `abonnement.toJSON()`.
- ⚠️ Sur iPhone, les notifications ne fonctionnent que si l'application est **ajoutée à l'écran d'accueil** (PWA avec un `manifest.json`). Sur Android et sur ordinateur, ça fonctionne directement. Il faut donc toujours garder la relance par affiches ou QR code en parallèle.

### Tableau de bord (écran du stand)
- `GET /api/tableau-de-bord` est public et mis en cache 10 s côté serveur : rafraîchir toutes les 10 à 30 s suffit.
- Sous le seuil d'anonymat, `empreinteMoyenneKg`, `parCategorieMoyenne` et l'empreinte moyenne d'une filière valent `null` : afficher « — » ou « pas encore assez de participants ».

---

## 5. Ce que l'infra doit faire

### Variables d'environnement (`.env.example`)

| Variable | Production | Rôle |
|---|---|---|
| `NODE_ENV` | `production` | Désactive les routes de développement, active `trustProxy` |
| `DATABASE_URL` | obligatoire | Connexion PostgreSQL |
| `JWT_SECRET` | obligatoire, ≥ 32 caractères, **secret** | Signature des sessions |
| `CORS_ORIGIN` | URL du front | Origines autorisées (séparées par des virgules) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | à générer, la clé privée est **secrète** | Notifications (`npx web-push generate-vapid-keys`). Vide = notifications désactivées |
| `VAPID_SUJET` | `mailto:` d'un contact du groupe | Exigé par le protocole Web Push |
| `DEMO_ENABLED` | `false` | Interface `/demo/` et routes `/api/dev/*` |
| `DOCS_ENABLED` | au choix | Swagger sur `/docs` |
| `SEUIL_ANONYMAT` | `5` | Seuil d'affichage des filières |
| `TOKEN_TTL`, `RATE_LIMIT_*`, `RELANCE_INTERVALLE_MIN`, `TABLEAU_CACHE_SECONDES` | valeurs par défaut | Réglages fins |

### Déploiement
- **Image Docker** : `backend/Dockerfile` (multi-étapes, Node 22 Alpine, utilisateur non root). Au démarrage, elle applique les migrations (`prisma migrate deploy`) puis lance l'API sur le **port 4000**. Elle n'inclut pas l'interface de démo.
- **Reverse proxy** (par exemple Caddy) devant l'API pour le HTTPS. **Le HTTPS est indispensable** pour les notifications et le service worker. Avec `NODE_ENV=production`, l'API lit l'IP réelle dans `X-Forwarded-For` pour la limitation de débit.
- **Une seule instance** de l'API : la limitation de débit, le cache du tableau de bord et le minuteur des relances sont en mémoire. Avec plusieurs instances, les relances partiraient en double.
- **Sauvegardes** quotidiennes de PostgreSQL (`pg_dump`).
- **Supervision** : `GET /health` → `{ "status": "ok" }`.
- **Ressources** : environ 150 Mo de RAM. Le modèle Nos Gestes Climat est chargé une fois au démarrage (environ 0,2 s).
- `docker-compose.yml` à la racine ne sert qu'au **développement** (PostgreSQL seul).

---

## 6. Fonctionnement détaillé

### Identité anonyme
- **Pseudo** généré (`LoutreAgile42`) et **code de récupération** `XXXX-XXXX-XXXX-XXXX` (alphabet de Crockford, sans I, L, O, U).
- Motif **sélecteur / vérificateur** : les 6 premiers caractères (sélecteur) sont stockés en clair pour retrouver le compte, les 10 suivants (vérificateur) sont **hachés avec argon2**. Une fuite de la base ne permet pas de se connecter à la place de quelqu'un.
- La saisie tolère minuscules, espaces et confusions O/0, I/1. Le temps de réponse est le même que le code existe ou non.
- Session : jeton JWT valable 60 jours (`TOKEN_TTL`).

### Bilan carbone (Nos Gestes Climat)
- Modèle officiel de l'ADEME (`@incubateur-ademe/nosgestesclimat`, France, en français), exécuté avec `publicodes`. Chargé une fois au démarrage, environ 60 à 140 ms par calcul.
- **Le résultat est toujours recalculé côté serveur** : un total envoyé par le navigateur est ignoré, ce qui garantit un classement fiable.
- Résultat : `totalKg` (kg CO2e/an), `parCategorie` (transport, alimentation, logement, divers, servicesSocietaux) et `categorieDominante` (la plus forte des 4 catégories sur lesquelles on peut agir).
- La liste des questions du stand est dans `src/modules/bilans/questions-stand.ts`.

### Défis
- Le CO2 évité **n'est pas saisi à la main** : chaque défi (`prisma/defis.ts`) est relié à une **action du modèle Nos Gestes Climat**, dont le gain est calculé avec le dernier bilan de la personne (gain annuel ÷ 52 pour une semaine).
- Exemple : « Viande à 2 repas maximum » vaut environ 11 kg/semaine pour un profil moyen, et 0 pour une personne végétarienne. Les défis à 0 ne sont pas proposés, et l'API refuse qu'on s'y engage.
- Recommandations : le meilleur défi de la catégorie la plus émettrice, puis les plus gros gains toutes catégories confondues.
- Une semaine va du lundi au dimanche, heure de Paris. 3 défis maximum par semaine. Le gain est **figé** au moment de l'engagement, pour que les statistiques restent stables.
- **Ajouter un défi** : ajouter une entrée dans `prisma/defis.ts` avec une action du modèle (règle `actions`, consultable sur https://nosgestesclimat.fr/documentation), puis `npm run db:seed`. Un test vérifie que chaque action existe.

### Suivi et relances
- Jour zéro = **premier bilan**. Questionnaire J+7 (3 questions) et J+14 (4 questions), uniquement des choix et des échelles (`src/modules/suivis/questionnaire.ts`).
- Toutes les `RELANCE_INTERVALLE_MIN` minutes : notification aux abonnés dont une étape est arrivée et pas encore remplie. Chaque étape n'est notifiée **qu'une fois** (table `Relance`). En cas de retard, seule l'étape la plus récente est notifiée. Les abonnements expirés (404 ou 410) sont supprimés.

### Tableau de bord
- Classement des filières par **CO2 évité par participant** (le classement n'est pas fondé sur l'empreinte, pour éviter de stigmatiser).
- Une filière n'apparaît qu'à partir de `SEUIL_ANONYMAT` participants, et une moyenne n'est affichée qu'à partir de ce nombre de bilans.
- Inclut les défis les plus choisis et les réponses au suivi (changements déclarés à J+14), utiles pour la vidéo.

### Modèle de données (`prisma/schema.prisma`)

| Table | Contenu |
|---|---|
| `Filiere` | Filières proposées à l'inscription |
| `Participant` | Pseudo, sélecteur et hash du code, filière, année, date de consentement |
| `Bilan` | Réponses (situation), total et détail par catégorie, type STAND/COMPLET |
| `Defi` | Catalogue, avec l'action Nos Gestes Climat associée |
| `Engagement` | Participant, défi, semaine, gain figé, statut |
| `Suivi` | Réponses aux questionnaires J7 / J14 |
| `PushAbonnement` | Abonnements aux notifications |
| `Relance` | Notifications déjà envoyées |

Toutes les données d'un participant sont supprimées en cascade avec son compte.

---

## 7. Sécurité et RGPD

**Sécurité**
- Codes de récupération hachés (argon2), comparaison à temps constant.
- **Pas d'injection publicodes** : en publicodes, une chaîne est une formule. Seules les questions connues du modèle sont acceptées, avec des valeurs contrôlées (nombre positif, oui/non, choix prévus).
- Toutes les entrées sont validées par des schémas Zod. Les champs inconnus sont ignorés.
- Limitation de débit sur l'inscription, la connexion et le calcul de bilan. Les limites sont larges, car tout le campus peut sortir par une seule IP.
- En-têtes de sécurité (Helmet), CORS limité au front.
- Un participant ne peut ni voir ni modifier les engagements d'un autre (404 identique dans les deux cas).

**RGPD** (à reprendre dans la page de mentions du front)
- **Données collectées** : pseudo et code générés, filière, année, réponses au bilan et au suivi, défis. **Aucune donnée personnelle** : ni nom, ni email, ni téléphone. Le suivi n'a pas de champ de texte libre.
- **Finalité** : sensibilisation et mesure de l'impact de l'action GreenCampus (module UPHF).
- **Droits** : consultation (`GET /api/me`), modification (`PATCH /api/me`) et effacement immédiat (`DELETE /api/me`).
- **Conservation** : jusqu'à la fin du projet (21/12/2026), puis suppression de la base (tâche prévue dans le Gantt).
- **Anonymat statistique** : seuil de 5 personnes sur le tableau de bord.
- **Aucun traceur** ni outil de mesure d'audience.

**Licence du modèle** : Nos Gestes Climat est open source (MIT), mais certains facteurs d'émission issus d'ecoinvent ont des conditions de réutilisation particulières (voir les mentions légales de Nos Gestes Climat). On utilise le modèle pour calculer, sans republier ces données.

---

## 8. Tests

```bash
npm test
```

41 tests, répartis en 5 fichiers :

| Fichier | Ce qui est testé |
|---|---|
| `recovery-code.test.ts` | Format, tolérance de saisie et unicité des codes ; pseudos |
| `participants.test.ts` | Inscription, consentement, reconnexion, profil, suppression, limitation de débit, erreurs en français |
| `ngc.test.ts` | Calcul du bilan, validation et normalisation des réponses, **refus des injections**, questions du stand, existence des actions des défis, personnalisation des gains, calcul des semaines |
| `bilans-defis.test.ts` | Bilans de bout en bout, catalogue, recommandations, cycle complet d'un engagement, isolation entre participants, suppression en cascade |
| `tableau-relances.test.ts` | Seuil d'anonymat, cumul du CO2 évité, questionnaires J+7 / J+14, abonnements, envoi unique des relances, abonnements expirés |

Les tests utilisent la base `greencampus_test`. Ils y appliquent les migrations puis vident ses tables, et **refusent de tourner sur une base dont le nom ne finit pas par `_test`**.

---

## 9. Organisation du code

```
backend/
├── prisma/
│   ├── schema.prisma          modèle de données
│   ├── migrations/            migrations SQL versionnées (init, défis, relances)
│   ├── filieres.ts, defis.ts  données initiales (catalogue de défis)
│   └── seed.ts
├── src/
│   ├── server.ts              point d'entrée
│   ├── app.ts                 assemblage (plugins, routes, démo)
│   ├── config.ts              variables d'environnement validées
│   ├── lib/                   modèle Nos Gestes Climat (ngc.ts), codes, pseudos, semaines, erreurs
│   ├── plugins/               Prisma, authentification JWT, modèle NGC, minuteur des relances
│   └── modules/<domaine>/     routes.ts (HTTP et schémas Zod) + service.ts (logique métier)
│       ├── participants/  filieres/  bilans/  defis/
│       ├── suivis/  tableau-de-bord/
│       └── dev/               outils de test (hors production)
├── demo/                      interface de test servie sur /demo/
├── test/                      tests Vitest
└── Dockerfile
```

Pour ajouter une route : créer ou compléter un dossier dans `src/modules/`, puis l'enregistrer dans `src/app.ts`. Les schémas Zod servent à la fois à la validation et à la documentation `/docs`.

---

## 10. Reste à faire et limites connues

**À faire côté backend**
- [ ] **Interface d'administration** pour l'équipe : activer ou désactiver des défis, consulter les statistiques détaillées, **export CSV** pour les graphiques de la vidéo. Pour l'instant : `npx prisma studio` et le tableau de bord.
- [ ] **Script de suppression des données** au 21/12 (RGPD), ou commande documentée.
- [ ] Vérifier la **réception réelle d'une notification** dans Chrome ou Edge (via `/demo/`, onglet Suivi).
- [ ] Construire et tester l'**image Docker** sur le serveur choisi (avec Mahdi).
- [ ] Choisir, avec le groupe, les **questions définitives du stand** et les éventuelles questions complémentaires.
- [ ] Optionnel : faire relire le catalogue de défis et leurs libellés par le groupe ou le partenaire.

**Limites connues**
- La validation des défis est **déclarative** : le CO2 évité est une estimation.
- Une empreinte globale bouge peu en 2 semaines : l'impact se mesure surtout par les défis validés et les réponses au suivi (voir le résumé du projet).
- Une seule instance de l'API (état en mémoire, voir [section 5](#5-ce-que-linfra-doit-faire)).
- Notifications sur iPhone : seulement si l'application est installée sur l'écran d'accueil.
- `prisma migrate dev` demande un terminal interactif. Prisma 7 changera la configuration (`package.json#prisma` → `prisma.config.ts`), sans urgence.
