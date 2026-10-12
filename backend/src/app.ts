import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Config } from './config.js';
import { installerGestionErreurs } from './lib/errors.js';
import adminRoutes from './modules/admin/routes.js';
import bilansRoutes from './modules/bilans/routes.js';
import defisRoutes from './modules/defis/routes.js';
import devRoutes from './modules/dev/routes.js';
import filieresRoutes from './modules/filieres/routes.js';
import guideIaRoutes from './modules/guide-ia/routes.js';
import participantsRoutes from './modules/participants/routes.js';
import quizRoutes from './modules/quiz/routes.js';
import suivisRoutes from './modules/suivis/routes.js';
import tableauRoutes from './modules/tableau-de-bord/routes.js';
import auth from './plugins/auth.js';
import ngc from './plugins/ngc.js';
import prisma from './plugins/prisma.js';
import relances from './plugins/relances.js';

const DOSSIER_DEMO = fileURLToPath(new URL('../demo/', import.meta.url));
const DOSSIER_ADMIN = fileURLToPath(new URL('../admin/', import.meta.url));

export async function buildApp(config: Config) {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: config.NODE_ENV === 'production' ? 'info' : 'debug' },
    // Derrière le reverse proxy (Caddy), pour que la limitation par IP voie la vraie adresse.
    trustProxy: config.NODE_ENV === 'production',
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  installerGestionErreurs(app);

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, { origin: config.CORS_ORIGIN.split(',').map((o) => o.trim()) });
  // Pas de limite globale : seules les routes sensibles (inscription, connexion) en déclarent une.
  await app.register(rateLimit, { global: false });

  if (config.DOCS_ENABLED) {
    await app.register(swagger, {
      openapi: {
        info: { title: 'API GreenCampus HdF', version: '0.1.0' },
        components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
      },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: '/docs' });
  }

  await app.register(prisma);
  await app.register(auth, { secret: config.JWT_SECRET, ttl: config.TOKEN_TTL, ttlAdmin: config.ADMIN_SESSION_TTL });
  await app.register(ngc);
  await app.register(relances, {
    clePublique: config.VAPID_PUBLIC_KEY,
    clePrivee: config.VAPID_PRIVATE_KEY,
    sujet: config.VAPID_SUJET,
    intervalleMin: config.RELANCE_INTERVALLE_MIN,
  });

  app.get('/health', { schema: { hide: true } }, async () => ({ status: 'ok' }));

  await app.register(
    async (api) => {
      await api.register(filieresRoutes);
      await api.register(participantsRoutes, {
        limiteInscription: config.RATE_LIMIT_INSCRIPTION_PAR_MIN,
        limiteConnexion: config.RATE_LIMIT_CONNEXION_PAR_MIN,
      });
      await api.register(bilansRoutes);
      await api.register(defisRoutes);
      await api.register(tableauRoutes, { seuil: config.SEUIL_ANONYMAT, cacheMs: config.TABLEAU_CACHE_SECONDES * 1000 });
      await api.register(suivisRoutes, { clePublique: config.VAPID_PUBLIC_KEY });
      await api.register(guideIaRoutes);
      await api.register(quizRoutes);
      if (config.ADMIN_MOT_DE_PASSE) {
        await api.register(adminRoutes, { prefix: '/admin', motDePasse: config.ADMIN_MOT_DE_PASSE });
      }
      // Outils de test (vieillir ses bilans, déclencher les relances) : jamais en production.
      if (config.NODE_ENV !== 'production' && config.DEMO_ENABLED) await api.register(devRoutes, { prefix: '/dev' });
    },
    { prefix: '/api' },
  );

  // Interface d'administration de l'équipe : active dès qu'un mot de passe est configuré, y compris en production.
  const adminActive = Boolean(config.ADMIN_MOT_DE_PASSE) && existsSync(DOSSIER_ADMIN);
  if (adminActive) await app.register(fastifyStatic, { root: DOSSIER_ADMIN, prefix: '/admin/' });

  // Interface de test minimale (en attendant le vrai front).
  if (config.DEMO_ENABLED && existsSync(DOSSIER_DEMO)) {
    await app.register(fastifyStatic, { root: DOSSIER_DEMO, prefix: '/demo/', decorateReply: !adminActive });
    app.get('/', { schema: { hide: true } }, (_, reply) => reply.redirect('/demo/'));
  }

  return app;
}
