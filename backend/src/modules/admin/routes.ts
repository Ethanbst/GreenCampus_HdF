import argon2 from 'argon2';
import { CategorieDefi, EtapeSuivi, RoleAdmin } from '@prisma/client';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod, ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ErreurApi } from '../../lib/errors.js';
import { VerrouEchecs } from '../../lib/verrou.js';
import { erreurSchema } from '../../lib/schemas.js';
import * as comptes from './comptes.js';
import * as compteurs from './compteurs.js';
import * as evenements from './evenements.js';
import * as moderation from './moderation.js';
import * as service from './service.js';
import * as securite from '../securite/service.js';
import * as vetements from './vetements.js';

// Hash factice calculé une fois, utilisé quand le prénom saisi ne correspond à aucun compte :
// évite qu'une connexion sur un prénom inconnu réponde plus vite qu'une connexion sur un prénom
// existant mais un mauvais mot de passe (ce qui permettrait de deviner les prénoms des comptes).
const hashFactice = argon2.hash('mot-de-passe-factice-pour-comparaison-a-temps-constant');

const statsSchema = z.object({
  participants: z.number().int(),
  participantsExclus: z.number().int().describe('Comptes exclus des statistiques (non comptés ci-dessous)'),
  bilans: z.number().int(),
  engagements: z.number().int(),
  defisValides: z.number().int(),
  co2EviteKg: z.number(),
  quotidien: z.array(
    z.object({
      date: z.iso.date(),
      inscriptions: z.number().int(),
      bilans: z.number().int(),
      engagements: z.number().int(),
      defisValides: z.number().int(),
      co2EviteKg: z.number(),
    }),
  ),
  defis: z.array(
    z.object({
      id: z.number().int(),
      slug: z.string(),
      titre: z.string(),
      categorie: z.enum(CategorieDefi),
      actif: z.boolean(),
      engagements: z.number().int(),
      valides: z.number().int(),
      nonTenus: z.number().int(),
      enCours: z.number().int(),
      co2EviteKg: z.number(),
    }),
  ),
  quiz: z.object({
    parties: z.number().int(),
    questions: z.array(
      z.object({
        id: z.string(),
        question: z.string(),
        reponses: z.number().int(),
        tauxReussite: z.number().int(),
        repartition: z.array(z.object({ choix: z.string(), texte: z.string(), correct: z.boolean(), nombre: z.number().int() })),
      }),
    ),
  }),
  suivis: z.array(
    z.object({
      etape: z.enum(EtapeSuivi),
      nbReponses: z.number().int(),
      questions: z.array(
        z.object({
          id: z.string(),
          question: z.string(),
          repartition: z.array(z.object({ valeur: z.string(), libelle: z.string(), nombre: z.number().int() })),
        }),
      ),
    }),
  ),
  rappels: z.object({
    participantsAbonnes: z.number().int().describe('Participants ayant activé les rappels sur au moins un appareil'),
    abonnements: z.number().int().describe('Appareils abonnés (un participant peut en avoir plusieurs)'),
    etapes: z.array(z.object({ etape: z.enum(EtapeSuivi), relancesEnvoyees: z.number().int(), questionnairesRemplis: z.number().int() })),
  }),
  evenement: z.object({
    joursDeStand: z.number().int(),
    personnesVenues: z.number().int(),
    vetementsRecuperes: z.number().int(),
    vetementsDonnes: z.number().int(),
    poidsVetementsKg: z.number(),
    co2EviteVetementsKg: z.number(),
    donneesVetementsIncompletes: z.boolean(),
  }),
});

const securiteOpenapi: Record<string, string[]>[] = [{ bearerAuth: [] }, { cookieAdmin: [] }];

// Seules routes ouvertes aux comptes BENEVOLE (saisie au stand) : identité, compteur de personnes
// venues (Jour J) et quantités de vêtements, avec le catalogue en lecture seule. Liste blanche :
// toute nouvelle route d'administration reste fermée aux bénévoles tant qu'on ne l'ajoute pas ici.
export const ROUTES_BENEVOLE = new Set([
  'GET /moi',
  'GET /compteurs',
  'GET /compteurs/:date',
  'POST /compteurs/:date/incrementer',
  'PATCH /compteurs/:date',
  'GET /vetements/types',
  'GET /vetements/matieres',
  'GET /vetements/quantites/:date',
  'POST /vetements/quantites/:date/incrementer',
  'PATCH /vetements/quantites/:date',
  'GET /vetements/bilan',
]);

// Au-delà de 20 mots de passe faux en 15 minutes sur un même prénom (toutes IP confondues), la connexion
// à ce compte est verrouillée 15 minutes.
export const VERROU_ADMIN = { seuil: 20, fenetreMs: 15 * 60_000, dureeMs: 15 * 60_000 };
// Chaque prénom tenté, même inventé, crée une entrée : au-delà de ce nombre, on oublie les entrées
// inactives, pour que des essais avec des prénoms aléatoires ne fassent pas grossir la mémoire sans fin.
export const VERROUS_ADMIN_MAX = 1000;

const routes: FastifyPluginAsyncZod<{ limiteComptes: number; limiteBenevoles?: number; limiteConnexionParMin: number }> = async (app, opts) => {
  // Un verrou par prénom (et non global) : les échecs sur un compte n'en verrouillent pas un autre.
  const verrous = new Map<string, VerrouEchecs>();
  const verrouDe = (prenom: string) => {
    const cle = prenom.toLowerCase();
    let v = verrous.get(cle);
    if (!v) {
      if (verrous.size >= VERROUS_ADMIN_MAX) {
        for (const [c, verrou] of verrous) if (verrou.estInactif()) verrous.delete(c);
      }
      v = new VerrouEchecs(VERROU_ADMIN.seuil, VERROU_ADMIN.fenetreMs, VERROU_ADMIN.dureeMs);
      verrous.set(cle, v);
    }
    return v;
  };

  app.post(
    '/session',
    {
      config: { rateLimit: { max: opts.limiteConnexionParMin, timeWindow: '1 minute' } },
      schema: {
        tags: ['Administration'],
        summary: 'Ouvrir une session d’administration (compte nominatif)',
        description:
          'Le prénom identifie le compte admin, créé et géré par un super-admin (voir /admin/comptes-admin). La session est ouverte par un cookie HttpOnly (gc_admin).',
        body: z.object({ motDePasse: z.string().min(1).max(200), nom: z.string().trim().min(2).max(40) }),
        response: { 204: z.null(), 401: erreurSchema, 429: erreurSchema },
      },
    },
    async (request, reply) => {
      const prenom = request.body.nom.trim();
      const verrou = verrouDe(prenom);
      if (verrou.estVerrouille()) {
        throw new ErreurApi(429, 'ADMIN_VERROUILLE', `Trop d’échecs de connexion : réessaie dans ${verrou.minutesRestantes()} min.`);
      }
      const compte = await app.prisma.compteAdmin.findUnique({ where: { prenom } });
      // Toujours vérifier un hash (réel ou factice) : un prénom inconnu ne doit pas répondre plus
      // vite qu'un prénom existant avec un mauvais mot de passe (évite de deviner les prénoms).
      const motDePasseValide = await argon2.verify(compte?.motDePasseHash ?? (await hashFactice), request.body.motDePasse).catch(() => false);
      if (!compte || compte.bloque || !motDePasseValide) {
        const recents = verrou.echec();
        await app.journalSecurite(request, 'ADMIN_ECHEC_CONNEXION', { nom: prenom });
        if (verrou.estVerrouille()) {
          await app.journalSecurite(request, 'ADMIN_VERROUILLE', { nom: prenom, dureeMinutes: verrou.minutesRestantes() });
        }
        request.log.warn({ ip: request.ip, echecsRecents: recents }, 'Échec de connexion admin');
        throw new ErreurApi(401, 'IDENTIFIANTS_INVALIDES', 'Prénom ou mot de passe incorrect.');
      }
      await app.prisma.compteAdmin.update({ where: { id: compte.id }, data: { derniereConnexionAt: new Date() } });
      await app.journalSecurite(request, 'ADMIN_CONNEXION', { nom: prenom });
      await app.ouvrirSessionAdmin(reply, compte);
      return reply.status(204).send(null);
    },
  );

  // Sans authentification : efface le cookie, même si la session a déjà expiré.
  app.delete(
    '/session',
    { schema: { tags: ['Administration'], summary: 'Fermer la session d’administration', response: { 204: z.null() } } },
    async (request, reply) => {
      await app.fermerSessionAdmin(request, reply);
      return reply.status(204).send(null);
    },
  );

  // Toutes les autres routes demandent une session d'administration.
  await app.register(async (contexte) => {
    const prive = contexte.withTypeProvider<ZodTypeProvider>();
    // preValidation (avant la validation du corps) : une requête non autorisée est refusée en
    // 401/403 sans que son contenu soit examiné.
    prive.addHook('preValidation', app.authenticateAdmin);
    // Après authenticateAdmin (les hooks s'exécutent dans l'ordre) : un bénévole n'atteint que les
    // routes de ROUTES_BENEVOLE, tout le reste est refusé et journalisé.
    prive.addHook('preValidation', async (request) => {
      if (request.compteAdmin?.role !== 'BENEVOLE') return;
      const chemin = (request.routeOptions.url ?? '').replace(/^\/api\/admin/, '');
      if (!ROUTES_BENEVOLE.has(`${request.method} ${chemin}`)) {
        await app.journalSecurite(request, 'ADMIN_ACCES_BENEVOLE_REFUSE', { compteId: request.compteAdmin.id, route: `${request.method} ${chemin}` });
        throw new ErreurApi(403, 'ACCES_REFUSE', 'Ton compte bénévole donne accès au Jour J et aux vêtements seulement.');
      }
    });

    // Réservé aux comptes SUPER_ADMIN : à ajouter en plus de authenticateAdmin sur une route.
    async function exigerSuperAdmin(request: FastifyRequest) {
      if (request.compteAdmin?.role !== 'SUPER_ADMIN') {
        await app.journalSecurite(request, 'ADMIN_ACCES_SUPER_REFUSE', { compteId: request.compteAdmin?.id });
        throw new ErreurApi(403, 'ACCES_REFUSE', 'Réservé aux super-admins.');
      }
    }

    prive.get(
      '/moi',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Identité et rôle du compte admin connecté',
          security: securiteOpenapi,
          response: { 200: z.object({ prenom: z.string(), role: z.enum(RoleAdmin) }), 401: erreurSchema },
        },
      },
      async (request) => ({ prenom: request.compteAdmin!.prenom, role: request.compteAdmin!.role }),
    );

    // ---------- Mode maintenance (tout compte admin peut le basculer) ----------

    const maintenanceSchema = z.object({ actif: z.boolean(), depuis: z.iso.datetime().nullable(), par: z.string().nullable() });
    const versPublicMaintenance = (e: { actif: boolean; depuis: Date | null; par: string | null }) => ({
      ...e,
      depuis: e.depuis?.toISOString() ?? null,
    });

    prive.get(
      '/maintenance',
      {
        schema: {
          tags: ['Administration'],
          summary: 'État du mode maintenance',
          security: securiteOpenapi,
          response: { 200: maintenanceSchema, 401: erreurSchema, 403: erreurSchema },
        },
      },
      async () => versPublicMaintenance(await app.maintenance.etat()),
    );

    prive.put(
      '/maintenance',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Activer ou couper le mode maintenance',
          description:
            'Actif : le site affiche une page de maintenance, toute l’API publique et participant répond 503 ' +
            '(code MAINTENANCE) et les relances push sont suspendues. L’administration reste accessible. Journalisé.',
          security: securiteOpenapi,
          body: z.object({ actif: z.boolean() }),
          response: { 200: maintenanceSchema, 401: erreurSchema, 403: erreurSchema },
        },
      },
      async (request) => {
        const avant = await app.maintenance.etat();
        const apres = await app.maintenance.definir(request.body.actif, request.compteAdmin!.prenom);
        if (avant.actif !== apres.actif) {
          await journaliser(request, apres.actif ? 'MAINTENANCE_ACTIVEE' : 'MAINTENANCE_DESACTIVEE', 'site');
        }
        return versPublicMaintenance(apres);
      },
    );

    prive.get(
      '/stats',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Statistiques détaillées (activité quotidienne, défis, réponses au suivi)',
          security: securiteOpenapi,
          response: { 200: statsSchema, 401: erreurSchema, 403: erreurSchema },
        },
      },
      async () => service.statistiques(app.prisma),
    );

    prive.patch(
      '/defis/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Activer ou désactiver un défi (un défi désactivé n’est plus proposé)',
          security: securiteOpenapi,
          params: z.object({ id: z.coerce.number().int().positive() }),
          body: z.object({ actif: z.boolean() }),
          response: { 204: z.null(), 401: erreurSchema, 403: erreurSchema, 404: erreurSchema },
        },
      },
      async (request, reply) => {
        const existe = await app.prisma.defi.findUnique({ where: { id: request.params.id }, select: { id: true } });
        if (!existe) throw new ErreurApi(404, 'DEFI_INCONNU', 'Ce défi n’existe pas.');
        await service.changerActivationDefi(app.prisma, request.params.id, request.body.actif);
        return reply.status(204).send(null);
      },
    );

    // ---------- Modération des participants ----------

    const alerteSchema = z.object({ code: z.string(), message: z.string() });
    const resumeSchema = z.object({
      id: z.uuid(),
      pseudo: z.string(),
      filiere: z.string(),
      annee: z.string(),
      createdAt: z.iso.datetime(),
      lastSeenAt: z.iso.datetime(),
      exclu: z.boolean(),
      bloque: z.boolean(),
      nbBilans: z.number().int(),
      dernierBilanKg: z.number().nullable(),
      nbEngagements: z.number().int(),
      defisValides: z.number().int(),
      co2EviteKg: z.number(),
      nbSuivis: z.number().int(),
      alertes: z.array(alerteSchema),
    });
    const idParticipant = z.object({ id: z.uuid() });
    const motifSchema = z.object({ motif: z.string().trim().max(200).optional() }).nullish();
    const auteur = (request: { user: { nom?: string } }) => request.user.nom ?? 'équipe';
    // Détails à plat : l'onglet Journal les affiche en « clé : valeur ».
    const journaliser = (
      request: { user: { nom?: string } },
      action: string,
      cible: string,
      details?: Record<string, string | number | boolean | null>,
    ) => app.prisma.actionAdmin.create({ data: { auteur: auteur(request), action, cible, details } });

    prive.get(
      '/participants',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Liste des participants avec leur activité et les alertes de comportement suspect',
          security: securiteOpenapi,
          querystring: z.object({
            recherche: z.string().trim().max(40).optional(),
            filtre: z.enum(['tous', 'suspects', 'exclus', 'bloques']).default('tous'),
            tri: z.enum(['recents', 'co2', 'bilans', 'alertes']).default('recents'),
            page: z.coerce.number().int().min(1).default(1),
            parPage: z.coerce.number().int().min(1).max(200).default(50),
          }),
          response: {
            200: z.object({ total: z.number().int(), page: z.number().int(), parPage: z.number().int(), participants: z.array(resumeSchema) }),
            401: erreurSchema,
            403: erreurSchema,
          },
        },
      },
      async (request) => moderation.lister(app.prisma, request.query),
    );

    prive.get(
      '/participants/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Fiche détaillée d’un participant (bilans, défis, suivis, alertes)',
          security: securiteOpenapi,
          params: idParticipant,
          response: {
            200: resumeSchema.extend({
              bilans: z.array(
                z.object({
                  id: z.uuid(),
                  type: z.string(),
                  createdAt: z.iso.datetime(),
                  totalKg: z.number(),
                  nbReponses: z.number().int(),
                  invraisemblable: z.boolean(),
                }),
              ),
              engagements: z.array(
                z.object({
                  id: z.uuid(),
                  defi: z.string(),
                  semaine: z.iso.date(),
                  statut: z.string(),
                  co2EviteKgSemaine: z.number(),
                  createdAt: z.iso.datetime(),
                  reponduAt: z.iso.datetime().nullable(),
                  validationRapide: z.boolean(),
                }),
              ),
              suivis: z.array(z.object({ etape: z.string(), createdAt: z.iso.datetime() })),
            }),
            401: erreurSchema,
            403: erreurSchema,
            404: erreurSchema,
          },
        },
      },
      async (request) => moderation.detail(app.prisma, request.params.id),
    );

    prive.patch(
      '/participants/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Exclure des statistiques et/ou bloquer un participant (ou annuler)',
          description:
            'exclu : le compte ne compte plus dans le tableau de bord ni le classement (ses données sont conservées). ' +
            'bloque : le compte ne peut plus se connecter ni rien faire.',
          security: securiteOpenapi,
          params: idParticipant,
          body: z
            .object({ exclu: z.boolean(), bloque: z.boolean() })
            .partial()
            .refine((b) => Object.keys(b).length > 0, 'Aucun changement demandé.'),
          response: { 204: z.null(), 400: erreurSchema, 401: erreurSchema, 403: erreurSchema, 404: erreurSchema },
        },
      },
      async (request, reply) => {
        await moderation.modifier(app.prisma, auteur(request), request.params.id, request.body);
        return reply.status(204).send(null);
      },
    );

    prive.delete(
      '/participants/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Supprimer définitivement un participant et toutes ses données',
          security: securiteOpenapi,
          params: idParticipant,
          body: motifSchema,
          response: { 204: z.null(), 401: erreurSchema, 403: erreurSchema, 404: erreurSchema },
        },
      },
      async (request, reply) => {
        await moderation.supprimer(app.prisma, auteur(request), request.params.id, request.body?.motif);
        return reply.status(204).send(null);
      },
    );

    prive.delete(
      '/engagements/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Annuler un défi (par exemple une validation frauduleuse)',
          security: securiteOpenapi,
          params: z.object({ id: z.uuid() }),
          body: motifSchema,
          response: { 204: z.null(), 401: erreurSchema, 403: erreurSchema, 404: erreurSchema },
        },
      },
      async (request, reply) => {
        await moderation.annulerEngagement(app.prisma, auteur(request), request.params.id, request.body?.motif);
        return reply.status(204).send(null);
      },
    );

    prive.get(
      '/journal',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Journal des 200 dernières actions de l’équipe (filtrable)',
          description: 'Filtres facultatifs : auteur (prénom exact), action (code), du / au (journées AAAA-MM-JJ, heure de Paris, incluses). Export complet : GET /export/journal.',
          security: securiteOpenapi,
          querystring: z.object({
            auteur: z.string().max(40).optional(),
            action: z.string().max(60).optional(),
            du: z.iso.date().optional(),
            au: z.iso.date().optional(),
          }),
          response: {
            200: z.array(
              z.object({
                auteur: z.string(),
                action: z.string(),
                cible: z.string(),
                details: z.record(z.string(), z.unknown()).nullable(),
                createdAt: z.iso.datetime(),
              }),
            ),
            401: erreurSchema,
            403: erreurSchema,
          },
        },
      },
      async (request) => moderation.journal(app.prisma, request.query),
    );

    prive.get(
      '/journal/filtres',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Auteurs et actions présents dans le journal (pour les filtres)',
          security: securiteOpenapi,
          response: { 200: z.object({ auteurs: z.array(z.string()), actions: z.array(z.string()) }), 401: erreurSchema, 403: erreurSchema },
        },
      },
      async () => moderation.filtresDisponibles(app.prisma),
    );

    // ---------- Comptes admin (réservé aux super-admins) ----------

    const compteAdminSchema = z.object({
      id: z.uuid(),
      prenom: z.string(),
      role: z.enum(RoleAdmin),
      bloque: z.boolean(),
      createdAt: z.iso.datetime(),
      derniereConnexionAt: z.iso.datetime().nullable(),
    });
    const idCompteAdmin = z.object({ id: z.uuid() });

    prive.get(
      '/comptes-admin',
      {
        preHandler: exigerSuperAdmin,
        schema: {
          tags: ['Administration'],
          summary: 'Liste des comptes admin',
          security: securiteOpenapi,
          response: { 200: z.array(compteAdminSchema), 401: erreurSchema, 403: erreurSchema },
        },
      },
      async () => comptes.lister(app.prisma),
    );

    prive.post(
      '/comptes-admin',
      {
        preHandler: exigerSuperAdmin,
        schema: {
          tags: ['Administration'],
          summary: 'Créer un compte admin (mot de passe généré, affiché une seule fois dans la réponse)',
          security: securiteOpenapi,
          body: z.object({ prenom: z.string().trim().min(2).max(40), role: z.enum(RoleAdmin).default('ADMIN') }),
          response: {
            201: compteAdminSchema.extend({ motDePasse: z.string() }),
            401: erreurSchema,
            403: erreurSchema,
            409: erreurSchema,
          },
        },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(await comptes.creer(app.prisma, request.compteAdmin!.prenom, request.body.prenom, request.body.role, opts.limiteComptes, opts.limiteBenevoles)),
    );

    prive.patch(
      '/comptes-admin/:id',
      {
        preHandler: exigerSuperAdmin,
        schema: {
          tags: ['Administration'],
          summary: 'Bloquer ou débloquer un compte admin',
          security: securiteOpenapi,
          params: idCompteAdmin,
          body: z.object({ bloque: z.boolean() }),
          response: { 200: compteAdminSchema, 401: erreurSchema, 403: erreurSchema, 404: erreurSchema, 409: erreurSchema },
        },
      },
      async (request) => {
        if (request.body.bloque && request.params.id === request.compteAdmin!.id) {
          throw new ErreurApi(409, 'ACTION_SUR_SOI_MEME', 'Impossible de bloquer son propre compte.');
        }
        return comptes.bloquer(app.prisma, request.compteAdmin!.prenom, request.params.id, request.body.bloque);
      },
    );

    prive.post(
      '/comptes-admin/:id/reinitialiser-mot-de-passe',
      {
        preHandler: exigerSuperAdmin,
        schema: {
          tags: ['Administration'],
          summary: 'Générer un nouveau mot de passe pour un compte admin (affiché une seule fois)',
          security: securiteOpenapi,
          params: idCompteAdmin,
          response: { 200: z.object({ motDePasse: z.string() }), 401: erreurSchema, 403: erreurSchema, 404: erreurSchema },
        },
      },
      async (request) => comptes.reinitialiserMotDePasse(app.prisma, request.compteAdmin!.prenom, request.params.id),
    );

    prive.delete(
      '/comptes-admin/:id',
      {
        preHandler: exigerSuperAdmin,
        schema: {
          tags: ['Administration'],
          summary: 'Supprimer définitivement un compte admin',
          security: securiteOpenapi,
          params: idCompteAdmin,
          response: { 204: z.null(), 401: erreurSchema, 403: erreurSchema, 404: erreurSchema, 409: erreurSchema },
        },
      },
      async (request, reply) => {
        if (request.params.id === request.compteAdmin!.id) {
          throw new ErreurApi(409, 'ACTION_SUR_SOI_MEME', 'Impossible de supprimer son propre compte.');
        }
        await comptes.supprimer(app.prisma, request.compteAdmin!.prenom, request.params.id);
        return reply.status(204).send(null);
      },
    );

    // ---------- Compteurs du stand (jour J) ----------

    const compteurSchema = z.object({ date: z.iso.date(), personnesVenues: z.number().int() });
    const dateParam = z.object({ date: z.iso.date() });

    prive.get(
      '/compteurs',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Historique des compteurs du stand, du plus récent au plus ancien',
          security: securiteOpenapi,
          response: { 200: z.array(compteurSchema), 401: erreurSchema, 403: erreurSchema },
        },
      },
      async () => compteurs.historique(app.prisma),
    );

    prive.get(
      '/compteurs/:date',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Compteurs d’une journée (0 si rien n’a encore été saisi)',
          security: securiteOpenapi,
          params: dateParam,
          response: { 200: compteurSchema, 401: erreurSchema, 403: erreurSchema },
        },
      },
      async (request) => compteurs.jour(app.prisma, request.params.date),
    );

    prive.post(
      '/compteurs/:date/incrementer',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Incrémenter (+1) ou décrémenter (-1) le nombre de personnes venues',
          security: securiteOpenapi,
          params: dateParam,
          body: z.object({ delta: z.union([z.literal(1), z.literal(-1)]) }),
          response: { 200: compteurSchema, 401: erreurSchema, 403: erreurSchema },
        },
      },
      async (request) => compteurs.incrementer(app.prisma, request.params.date, request.body.delta),
    );

    prive.patch(
      '/compteurs/:date',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Saisir directement le total de personnes venues (ex. comptage manuel)',
          security: securiteOpenapi,
          params: dateParam,
          body: z.object({ valeur: z.number().int().min(0).max(100000) }),
          response: { 200: compteurSchema, 401: erreurSchema, 403: erreurSchema },
        },
      },
      // Pas de journal pour les +1/-1 du stand (une ligne par personne noierait le journal) ; une saisie
      // directe peut écraser un total, elle est donc tracée avec l'ancienne valeur.
      async (request) => {
        const avant = await compteurs.jour(app.prisma, request.params.date);
        const apres = await compteurs.definir(app.prisma, request.params.date, request.body.valeur);
        await journaliser(request, 'SAISIE_COMPTEUR_JOUR', request.params.date, {
          avant: avant.personnesVenues,
          apres: apres.personnesVenues,
        });
        return apres;
      },
    );

    // ---------- Vêtements (jour J : récolte et don, par type et matière) ----------

    const typeVetementSchema = z.object({ id: z.number().int(), nom: z.string(), poidsMoyenGrammes: z.number().int().nullable(), actif: z.boolean() });
    const matiereSchema = z.object({
      id: z.number().int(),
      nom: z.string(),
      facteurEmissionKgCo2ParKg: z.number().nullable(),
      source: z.string().nullable(),
      actif: z.boolean(),
    });
    const idVetement = z.object({ id: z.coerce.number().int().positive() });
    const quantiteSchema = z.object({
      typeId: z.number().int(),
      type: z.string(),
      matiereId: z.number().int(),
      matiere: z.string(),
      recuperes: z.number().int(),
      donnes: z.number().int(),
    });
    const sensSchema = z.enum(vetements.SENS);

    prive.get(
      '/vetements/types',
      { schema: { tags: ['Administration'], summary: 'Types de vêtements (catalogue admin)', security: securiteOpenapi, response: { 200: z.array(typeVetementSchema), 401: erreurSchema, 403: erreurSchema } } },
      async () => vetements.listerTypes(app.prisma),
    );
    prive.post(
      '/vetements/types',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Créer un type de vêtement',
          security: securiteOpenapi,
          body: z.object({ nom: z.string().trim().min(1).max(100), poidsMoyenGrammes: z.number().int().positive().max(20000).nullish() }),
          response: { 201: typeVetementSchema, 400: erreurSchema, 401: erreurSchema, 403: erreurSchema, 409: erreurSchema },
        },
      },
      async (request, reply) => {
        const type = await vetements.creerType(app.prisma, request.body.nom, request.body.poidsMoyenGrammes);
        await journaliser(request, 'CREATION_TYPE_VETEMENT', type.nom, { poidsMoyenGrammes: type.poidsMoyenGrammes });
        return reply.status(201).send(type);
      },
    );
    prive.patch(
      '/vetements/types/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Modifier un type de vêtement (nom, poids moyen, actif)',
          security: securiteOpenapi,
          params: idVetement,
          body: z
            .object({ nom: z.string().trim().min(1).max(100), poidsMoyenGrammes: z.number().int().positive().max(20000).nullable(), actif: z.boolean() })
            .partial()
            .refine((b) => Object.keys(b).length > 0, 'Aucun changement demandé.'),
          response: { 200: typeVetementSchema, 400: erreurSchema, 401: erreurSchema, 403: erreurSchema, 404: erreurSchema, 409: erreurSchema },
        },
      },
      async (request) => {
        const existe = await app.prisma.typeVetement.findUnique({ where: { id: request.params.id }, select: { id: true } });
        if (!existe) throw new ErreurApi(404, 'TYPE_INCONNU', 'Ce type de vêtement n’existe pas.');
        const type = await vetements.modifierType(app.prisma, request.params.id, request.body);
        await journaliser(request, 'MODIFICATION_TYPE_VETEMENT', type.nom, request.body);
        return type;
      },
    );
    prive.delete(
      '/vetements/types/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Supprimer un type de vêtement (refusé s’il a déjà des quantités enregistrées)',
          security: securiteOpenapi,
          params: idVetement,
          response: { 204: z.null(), 401: erreurSchema, 403: erreurSchema, 404: erreurSchema, 409: erreurSchema },
        },
      },
      async (request, reply) => {
        const existe = await app.prisma.typeVetement.findUnique({ where: { id: request.params.id }, select: { nom: true } });
        if (!existe) throw new ErreurApi(404, 'TYPE_INCONNU', 'Ce type de vêtement n’existe pas.');
        await vetements.supprimerType(app.prisma, request.params.id);
        await journaliser(request, 'SUPPRESSION_TYPE_VETEMENT', existe.nom);
        return reply.status(204).send(null);
      },
    );

    prive.get(
      '/vetements/matieres',
      { schema: { tags: ['Administration'], summary: 'Matières (catalogue admin)', security: securiteOpenapi, response: { 200: z.array(matiereSchema), 401: erreurSchema, 403: erreurSchema } } },
      async () => vetements.listerMatieres(app.prisma),
    );
    prive.post(
      '/vetements/matieres',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Créer une matière',
          security: securiteOpenapi,
          body: z.object({
            nom: z.string().trim().min(1).max(100),
            facteurEmissionKgCo2ParKg: z.number().positive().max(1000).nullish(),
            source: z.string().trim().max(300).nullish(),
          }),
          response: { 201: matiereSchema, 400: erreurSchema, 401: erreurSchema, 403: erreurSchema, 409: erreurSchema },
        },
      },
      async (request, reply) => {
        const matiere = await vetements.creerMatiere(app.prisma, request.body.nom, request.body.facteurEmissionKgCo2ParKg, request.body.source);
        await journaliser(request, 'CREATION_MATIERE', matiere.nom, {
          facteurEmissionKgCo2ParKg: matiere.facteurEmissionKgCo2ParKg,
          source: matiere.source,
        });
        return reply.status(201).send(matiere);
      },
    );
    prive.patch(
      '/vetements/matieres/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Modifier une matière (nom, facteur d’émission, source, actif)',
          security: securiteOpenapi,
          params: idVetement,
          body: z
            .object({
              nom: z.string().trim().min(1).max(100),
              facteurEmissionKgCo2ParKg: z.number().positive().max(1000).nullable(),
              source: z.string().trim().max(300).nullable(),
              actif: z.boolean(),
            })
            .partial()
            .refine((b) => Object.keys(b).length > 0, 'Aucun changement demandé.'),
          response: { 200: matiereSchema, 400: erreurSchema, 401: erreurSchema, 403: erreurSchema, 404: erreurSchema, 409: erreurSchema },
        },
      },
      async (request) => {
        const existe = await app.prisma.matiere.findUnique({ where: { id: request.params.id }, select: { id: true } });
        if (!existe) throw new ErreurApi(404, 'MATIERE_INCONNUE', 'Cette matière n’existe pas.');
        const matiere = await vetements.modifierMatiere(app.prisma, request.params.id, request.body);
        await journaliser(request, 'MODIFICATION_MATIERE', matiere.nom, request.body);
        return matiere;
      },
    );
    prive.delete(
      '/vetements/matieres/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Supprimer une matière (refusé si elle a déjà des quantités enregistrées)',
          security: securiteOpenapi,
          params: idVetement,
          response: { 204: z.null(), 401: erreurSchema, 403: erreurSchema, 404: erreurSchema, 409: erreurSchema },
        },
      },
      async (request, reply) => {
        const existe = await app.prisma.matiere.findUnique({ where: { id: request.params.id }, select: { nom: true } });
        if (!existe) throw new ErreurApi(404, 'MATIERE_INCONNUE', 'Cette matière n’existe pas.');
        await vetements.supprimerMatiere(app.prisma, request.params.id);
        await journaliser(request, 'SUPPRESSION_MATIERE', existe.nom);
        return reply.status(204).send(null);
      },
    );

    prive.get(
      '/vetements/quantites/:date',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Quantités de vêtements saisies pour une journée, par type et matière',
          security: securiteOpenapi,
          params: dateParam,
          response: { 200: z.array(quantiteSchema), 401: erreurSchema, 403: erreurSchema },
        },
      },
      async (request) => vetements.jour(app.prisma, request.params.date),
    );
    prive.post(
      '/vetements/quantites/:date/incrementer',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Ajouter (ou retirer) une quantité récupérée/donnée pour un type et une matière',
          security: securiteOpenapi,
          params: dateParam,
          body: z.object({ typeId: z.number().int(), matiereId: z.number().int(), sens: sensSchema, delta: z.number().int().min(-10000).max(10000) }),
          response: { 200: quantiteSchema, 401: erreurSchema, 403: erreurSchema },
        },
      },
      async (request) =>
        vetements.incrementer(app.prisma, request.params.date, request.body.typeId, request.body.matiereId, request.body.sens, request.body.delta),
    );
    prive.patch(
      '/vetements/quantites/:date',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Corriger directement une quantité pour un type et une matière',
          security: securiteOpenapi,
          params: dateParam,
          body: z.object({ typeId: z.number().int(), matiereId: z.number().int(), sens: sensSchema, valeur: z.number().int().min(0).max(100000) }),
          response: { 200: quantiteSchema, 401: erreurSchema, 403: erreurSchema },
        },
      },
      async (request) => {
        const { typeId, matiereId, sens, valeur } = request.body;
        const avant = await app.prisma.quantiteVetement.findUnique({
          where: { date_typeId_matiereId: { date: new Date(request.params.date), typeId, matiereId } },
        });
        const q = await vetements.definir(app.prisma, request.params.date, typeId, matiereId, sens, valeur);
        await journaliser(request, 'CORRECTION_QUANTITE_VETEMENT', `${request.params.date} · ${q.type} / ${q.matiere}`, {
          sens,
          avant: avant?.[sens] ?? 0,
          apres: q[sens],
        });
        return q;
      },
    );

    prive.get(
      '/vetements/bilan',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Bilan chiffré : kg et CO2 évité, cumulés sur toute la collecte',
          description: 'Ignore les types/matières dont le poids moyen ou le facteur d’émission n’est pas encore renseigné (donneesIncompletes le signale).',
          security: securiteOpenapi,
          response: {
            200: z.object({
              poidsRecupereKg: z.number(),
              poidsDonneKg: z.number(),
              co2EviteRecupereKg: z.number(),
              co2EviteDonneKg: z.number(),
              donneesIncompletes: z.boolean(),
              parMatiere: z.array(z.object({ matiere: z.string(), kgRecupere: z.number(), kgDonne: z.number(), co2EviteKg: z.number() })),
            }),
            401: erreurSchema,
            403: erreurSchema,
          },
        },
      },
      async () => vetements.bilan(app.prisma),
    );

    // ---------- Évènements (page d'accueil publique) ----------

    const statutEvenementSchema = z.enum(['BROUILLON', 'PUBLIE']);
    const evenementAdminSchema = z.object({
      id: z.uuid(),
      titre: z.string(),
      description: z.string().nullable(),
      lieu: z.string().nullable(),
      dateDebut: z.iso.datetime(),
      dateFin: z.iso.datetime().nullable(),
      statut: statutEvenementSchema,
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    });
    const idEvenement = z.object({ id: z.uuid() });
    const champsEvenementSchema = {
      titre: z.string().trim().min(1).max(200),
      description: z.string().trim().max(2000).nullable().optional(),
      lieu: z.string().trim().max(200).nullable().optional(),
      dateDebut: z.coerce.date(),
      dateFin: z.coerce.date().nullable().optional(),
      statut: statutEvenementSchema.optional(),
    };

    prive.get(
      '/evenements',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Tous les évènements (brouillons et publiés)',
          security: securiteOpenapi,
          response: { 200: z.array(evenementAdminSchema), 401: erreurSchema, 403: erreurSchema },
        },
      },
      async () => evenements.lister(app.prisma),
    );

    prive.post(
      '/evenements',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Créer un évènement (brouillon par défaut, invisible du public jusqu’à publication)',
          security: securiteOpenapi,
          body: z.object(champsEvenementSchema),
          response: { 201: evenementAdminSchema, 400: erreurSchema, 401: erreurSchema, 403: erreurSchema },
        },
      },
      async (request, reply) => {
        const evenement = await evenements.creer(app.prisma, request.body);
        await journaliser(request, 'CREATION_EVENEMENT', evenement.titre, { statut: evenement.statut });
        return reply.status(201).send(evenement);
      },
    );

    prive.patch(
      '/evenements/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Modifier un évènement, y compris son statut (publier/dépublier)',
          security: securiteOpenapi,
          params: idEvenement,
          body: z
            .object(champsEvenementSchema)
            .partial()
            .refine((b) => Object.keys(b).length > 0, 'Aucun changement demandé.'),
          response: { 200: evenementAdminSchema, 400: erreurSchema, 401: erreurSchema, 403: erreurSchema, 404: erreurSchema },
        },
      },
      async (request) => {
        const existe = await app.prisma.evenement.findUnique({ where: { id: request.params.id }, select: { id: true } });
        if (!existe) throw new ErreurApi(404, 'EVENEMENT_INCONNU', 'Cet évènement n’existe pas.');
        const evenement = await evenements.modifier(app.prisma, request.params.id, request.body);
        await journaliser(request, 'MODIFICATION_EVENEMENT', evenement.titre, {
          champs: Object.keys(request.body).join(', '),
          statut: evenement.statut,
        });
        return evenement;
      },
    );

    prive.delete(
      '/evenements/:id',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Supprimer définitivement un évènement',
          security: securiteOpenapi,
          params: idEvenement,
          response: { 204: z.null(), 401: erreurSchema, 403: erreurSchema, 404: erreurSchema },
        },
      },
      async (request, reply) => {
        const existe = await app.prisma.evenement.findUnique({ where: { id: request.params.id }, select: { titre: true } });
        if (!existe) throw new ErreurApi(404, 'EVENEMENT_INCONNU', 'Cet évènement n’existe pas.');
        await evenements.supprimer(app.prisma, request.params.id);
        await journaliser(request, 'SUPPRESSION_EVENEMENT', existe.titre);
        return reply.status(204).send(null);
      },
    );

    // ---------- Journal de sécurité (OWASP A09) ----------

    prive.get(
      '/securite',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Journal des événements de sécurité, alertes actives et compteurs sur 24 h',
          description: `Événements conservés ${securite.CONSERVATION_JOURS} jours. Une alerte est active quand un type d’événement dépasse son seuil sur la dernière heure.`,
          security: securiteOpenapi,
          querystring: z.object({
            type: z.enum(Object.keys(securite.TYPES_EVENEMENT) as [securite.TypeEvenement, ...securite.TypeEvenement[]]).optional(),
            page: z.coerce.number().int().min(1).default(1),
            parPage: z.coerce.number().int().min(1).max(200).default(50),
          }),
          response: {
            200: z.object({
              alertes: z.array(z.object({ type: z.string(), nombre: z.number().int(), message: z.string() })),
              dernieres24h: z.array(z.object({ type: z.string(), niveau: z.string(), nombre: z.number().int() })),
              total: z.number().int(),
              page: z.number().int(),
              parPage: z.number().int(),
              evenements: z.array(
                z.object({
                  type: z.string(),
                  niveau: z.string(),
                  ip: z.string().nullable(),
                  details: z.record(z.string(), z.unknown()).nullable(),
                  createdAt: z.iso.datetime(),
                }),
              ),
            }),
            401: erreurSchema,
            403: erreurSchema,
          },
        },
      },
      async (request) => securite.tableau(app.prisma, request.query),
    );

    prive.get(
      '/export/:jeu',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Export CSV (séparateur « ; », compatible Excel)',
          description:
            'Jeux : participants, bilans, engagements, suivis, quotidien, quiz, stand, vetements, securite, journal. ' +
            'Les participants n’y figurent que par leur identifiant aléatoire (ni pseudo, ni code).',
          security: securiteOpenapi,
          params: z.object({ jeu: z.enum(service.JEUX_EXPORT) }),
        },
      },
      async (request, reply) => {
        const csv = await service.exporter(app.prisma, request.params.jeu);
        const date = new Date().toISOString().slice(0, 10);
        return reply
          .header('content-type', 'text/csv; charset=utf-8')
          .header('content-disposition', `attachment; filename="greencampus-${request.params.jeu}-${date}.csv"`)
          .header('cache-control', 'no-store')
          .send(csv);
      },
    );
  });
};

export default routes;
