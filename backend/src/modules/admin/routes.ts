import { createHash, timingSafeEqual } from 'node:crypto';
import { CategorieDefi, EtapeSuivi } from '@prisma/client';
import type { FastifyPluginAsyncZod, ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ErreurApi } from '../../lib/errors.js';
import { erreurSchema } from '../../lib/schemas.js';
import * as service from './service.js';

// Comparaison à temps constant (sur des empreintes de même longueur).
function memeMotDePasse(saisi: string, attendu: string) {
  const a = createHash('sha256').update(saisi).digest();
  const b = createHash('sha256').update(attendu).digest();
  return timingSafeEqual(a, b);
}

const statsSchema = z.object({
  participants: z.number().int(),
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
});

const securite = [{ bearerAuth: [] }];

const routes: FastifyPluginAsyncZod<{ motDePasse: string }> = async (app, opts) => {
  app.post(
    '/session',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: {
        tags: ['Administration'],
        summary: 'Ouvrir une session d’administration (mot de passe de l’équipe)',
        body: z.object({ motDePasse: z.string().min(1).max(200) }),
        response: { 200: z.object({ token: z.string() }), 401: erreurSchema },
      },
    },
    async (request) => {
      if (!memeMotDePasse(request.body.motDePasse, opts.motDePasse)) {
        throw new ErreurApi(401, 'MOT_DE_PASSE_INVALIDE', 'Mot de passe incorrect.');
      }
      return { token: app.signerSessionAdmin() };
    },
  );

  // Toutes les autres routes demandent une session d'administration.
  await app.register(async (contexte) => {
    const prive = contexte.withTypeProvider<ZodTypeProvider>();
    prive.addHook('preHandler', app.authenticateAdmin);

    prive.get(
      '/stats',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Statistiques détaillées (activité quotidienne, défis, réponses au suivi)',
          security: securite,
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
          security: securite,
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

    prive.get(
      '/export/:jeu',
      {
        schema: {
          tags: ['Administration'],
          summary: 'Export CSV (séparateur « ; », compatible Excel)',
          description:
            'Jeux : participants, bilans, engagements, suivis, quotidien, quiz. ' +
            'Les participants n’y figurent que par leur identifiant aléatoire (ni pseudo, ni code).',
          security: securite,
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
