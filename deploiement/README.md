# Déploiement sur AWS

Procédure de mise en ligne de GreenCampus HdF sur l'architecture choisie par l'équipe infra
(réponses du 17/11/2026). Complète `backend/README.md` §5 (variables) et `SECURITY.md` §5
(checklist) sans les répéter.

## 1. Architecture

```
Internet --HTTPS 443--> Load balancer (ALB, certificat ACM, région eu-north-1 Stockholm)
                           |  HTTP 80, depuis l'ALB seulement
                           v
         VM t3.small, Amazon Linux 2023 (Auto Scaling Group min 1 / max 1, sous-réseau privé)
           Nginx :80 ── sert frontend/dist/
                     └─ /api, /admin, /health ──> conteneur API sur 127.0.0.1:4000
                           |  5432, TLS obligatoire, depuis la VM seulement
                           v
         RDS PostgreSQL 17 (sous-réseau privé, sauvegardes 7 jours)

Sortie Internet de la VM (Web Push, mises à jour) : NAT Gateway. Accès admin système : SSM.
```

Fichiers de ce dossier :

| Fichier | Où le mettre sur la VM |
|---|---|
| `nginx/greencampus.conf` | `/etc/nginx/conf.d/greencampus.conf` |
| `nginx/greencampus/proxy.conf` | `/etc/nginx/conf.d/greencampus/proxy.conf` |
| `nginx/greencampus/entetes-front.conf` | `/etc/nginx/conf.d/greencampus/entetes-front.conf` |

## 2. Réglages AWS à vérifier

- **ALB**
  - écouteur 443 vers le groupe cible (port 80 de la VM) ;
  - écouteur 80 qui **redirige vers 443** (sans HTTPS, ni service worker ni notifications) ;
  - **health check** sur `/health`, code 200 attendu. Ne pas le mettre sur `/` : Nginx répondrait 200 même avec l'API arrêtée. `/health` interroge l'API, qui interroge la base ;
  - logs d'accès de l'ALB : désactivés, ou bucket S3 avec une règle de cycle de vie à 30 jours (ils contiennent les IP).
- **Auto Scaling Group** : garder **max = 1**. Les relances push, la limitation de débit et le verrou de connexion admin vivent dans la mémoire de l'API ; avec deux VM, les relances partiraient en double. Délai de grâce du health check : au moins **120 s** (migrations + seed au démarrage).
- **Groupes de sécurité**
  - VM : port 80 depuis le groupe de l'ALB uniquement ;
  - RDS : port 5432 depuis le groupe de la VM uniquement ;
  - aucun port 4000 nulle part.
- **La VM peut être recréée à tout moment** : rien ne doit être fait à la main dessus. Installation de Docker et Nginx, récupération des secrets, lancement de l'API et copie du front vont dans le *user data* du launch template.

## 3. Secrets et variables de production

Les secrets vont dans **SSM Parameter Store** (type `SecureString`), sous `/greencampus/prod/`, un
paramètre par variable. Le rôle IAM de la VM a besoin de `ssm:GetParametersByPath` sur ce chemin
(et `kms:Decrypt` sur la clé utilisée). Jamais de `.env` versionné ni copié à la main.

| Variable | Valeur |
|---|---|
| `NODE_ENV` | `production` |
| `TRUST_PROXY` | `2` (ALB puis Nginx) |
| `DATABASE_URL` | `postgresql://<utilisateur>:<mot de passe>@<point de terminaison RDS>:5432/greencampus?sslmode=require` (caractères spéciaux du mot de passe encodés en `%xx`) |
| `JWT_SECRET` | `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `CORS_ORIGIN` | `https://<domaine>` |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | `npx web-push generate-vapid-keys`, **nouvelles** clés (pas celles de dev) |
| `VAPID_SUJET` | `mailto:greencampus.hdf@gmail.com` : Apple refuse les adresses factices (`403 BadJwtToken`) |
| `ADMIN_ENABLED` | `true` |
| `ADMIN_SUPER_PRENOM` / `ADMIN_SUPER_MOT_DE_PASSE` | pour le **premier** démarrage seulement (voir §5), puis supprimer les deux paramètres |
| `DOCS_ENABLED`, `DEMO_ENABLED` | **ne pas créer** |

Génération du fichier d'environnement au démarrage de la VM (droits `600`, jamais affiché) :

```sh
install -d -m 700 /etc/greencampus
aws ssm get-parameters-by-path --region eu-north-1 --path /greencampus/prod/ --with-decryption \
  --query 'Parameters[*].[Name,Value]' --output text \
  | sed 's#^/greencampus/prod/##; s#\t#=#' > /etc/greencampus/api.env
chmod 600 /etc/greencampus/api.env
```

## 4. Lancer l'API

L'image vient de `backend/Dockerfile`. Le plus simple est de la construire en CI et de la pousser
dans un dépôt **ECR** de la même région. La construire sur la VM marche aussi, mais 2 Go de RAM
sont justes pour un `npm ci` + compilation.

```sh
docker run -d --name greencampus-api --restart unless-stopped \
  -p 127.0.0.1:4000:4000 \
  --env-file /etc/greencampus/api.env \
  --log-driver awslogs \
  --log-opt awslogs-region=eu-north-1 \
  --log-opt awslogs-group=/greencampus/api \
  --log-opt awslogs-create-group=true \
  <image>
```

- `-p 127.0.0.1:4000:4000` et **pas** `-p 4000:4000` : seule la VM (Nginx) peut joindre l'API. Avec `TRUST_PROXY=2`, un accès direct permettrait d'inventer son IP et de contourner la limitation de débit (constat AUDIT-07).
- Au démarrage, le conteneur applique les migrations (`prisma migrate deploy`), puis le **seed** (`node dist/seed/seed.js`), puis lance l'API. Le seed est sans risque à chaque redémarrage : filières et défis mis à jour, valeurs des vêtements remplies seulement si elles sont vides, super-admin créé seulement si aucun compte n'existe.
- Le groupe de logs CloudWatch `/greencampus/api` doit avoir une **rétention de 30 jours** (à régler sur le groupe, `awslogs-create-group` le crée sans limite).

## 5. Premier démarrage : compte super-admin

1. Créer `ADMIN_SUPER_PRENOM` et `ADMIN_SUPER_MOT_DE_PASSE` (12 caractères minimum, temporaire) dans SSM.
2. Démarrer la VM : les logs du conteneur affichent `Compte super-admin « <prénom> » créé`.
3. Se connecter sur `https://<domaine>/admin/`, onglet « Comptes admin », **réinitialiser son propre mot de passe**.
4. Supprimer les deux paramètres de SSM.

## 6. Front

```sh
cd frontend && npm ci && npm run build
```

Copier le contenu de `frontend/dist/` dans `/usr/share/nginx/greencampus/` (depuis S3 ou une
archive téléchargée par le user data). Aucune variable à régler : le front appelle l'API en
chemins relatifs (`/api/...`).

Nginx sur Amazon Linux 2023 : le `nginx.conf` livré contient déjà un `server` en
`listen 80 default_server`. Le retirer, sinon `nginx -t` refuse deux serveurs par défaut.

## 7. Vérifications après la mise en ligne

```sh
curl -sI https://<domaine>/            # 200, en-têtes Content-Security-Policy et Strict-Transport-Security
curl -s  https://<domaine>/health      # {"status":"ok","base":"ok"}
curl -sI http://<domaine>/             # 301 vers https://
curl -s  https://<domaine>/api/filieres   # liste des 16 filières (seed appliqué)
curl -s -X POST https://<domaine>/api/dev/relances   # 404 (routes de dev absentes)
```

- **IP réelle** : faire exprès un échec de connexion sur `/admin/`, puis vérifier dans l'onglet Sécurité que l'IP notée est bien la sienne, et non une IP privée `10.x` (sinon `TRUST_PROXY` ou `proxy.conf` est faux).
- Relancer `backend/scripts/audit-manuel.mts` avec `AUDIT_BASE=https://<domaine>`.
- Tester une notification sur Android et sur iPhone (site ajouté à l'écran d'accueil).
- Vider les éventuels comptes de test avant le stand.

Essai fait en local le 17/11/2026 (image de production + Nginx 1.27 avec ces fichiers + base vide) :
migrations et seed sur base neuve, super-admin créé, repli React (`/bilan`), en-têtes et cache
attendus, `/api/dev/*` en 404, et IP réelle correcte avec `TRUST_PROXY=2` (un faux
`X-Forwarded-For` envoyé par le client est ignoré).

## 8. Journaux (30 jours maximum, RGPD)

Ils contiennent les adresses IP. Tout passe par CloudWatch avec une rétention de 30 jours :

- le groupe de l'API (`/greencampus/api`) ;
- les logs Nginx s'ils y sont envoyés (agent CloudWatch). Sinon, la rotation locale de `logrotate` doit être à 30 jours au plus ;
- les logs d'accès de l'ALB, s'ils sont activés (règle de cycle de vie S3 à 30 jours).

Le journal de sécurité de l'application se purge seul à 30 jours.

## 9. Suppression au 21/12/2026

Les étapes 1 à 3 (export éventuel, mode maintenance, script de suppression) sont dans
`RGPD.md` §6. Sur la VM, via SSM :

```sh
docker exec greencampus-api node dist/outils/suppression-finale.js                         # aperçu
docker exec greencampus-api node dist/outils/suppression-finale.js --confirmer greencampus  # suppression
```

Puis, côté AWS (responsable : le coéquipier infra) :

1. **RDS** : supprimer l'instance en décochant « Créer un instantané final » et en **décochant
   « Conserver les sauvegardes automatisées »**. Vérifier ensuite qu'il ne reste aucun instantané
   manuel (RDS, Snapshots) ni de sauvegarde dans AWS Backup.
2. Auto Scaling Group, launch template, volumes EBS restants.
3. ALB, groupe cible, certificat ACM, enregistrement DNS du domaine.
4. **NAT Gateway et son adresse IP élastique** (facturées tant qu'elles existent).
5. Groupes de logs CloudWatch, paramètres SSM `/greencampus/prod/`, dépôt ECR, buckets S3 (front, logs).
6. Noter la date et les personnes dans `RGPD.md` §6.
