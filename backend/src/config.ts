import { existsSync } from 'node:fs';
import { z } from 'zod';

const booleen = (defaut: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(defaut)
    .transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET doit faire au moins 32 caractères'),
  // Durée de validité d'une session (format @fastify/jwt : "60d", "12h"...).
  TOKEN_TTL: z.string().default('60d'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  // Le campus sort souvent par une seule IP publique : limites volontairement larges.
  RATE_LIMIT_INSCRIPTION_PAR_MIN: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_CONNEXION_PAR_MIN: z.coerce.number().int().positive().default(20),
  DOCS_ENABLED: booleen('true'),
  DEMO_ENABLED: booleen('true'),
  SEUIL_ANONYMAT: z.coerce.number().int().min(1).default(5),
  // Mot de passe de l'équipe pour /admin/ (vide = administration désactivée).
  ADMIN_MOT_DE_PASSE: z
    .string()
    .default('')
    .refine((v) => v === '' || v.length >= 12, 'ADMIN_MOT_DE_PASSE doit faire au moins 12 caractères'),
  ADMIN_SESSION_TTL: z.string().default('12h'),
  TABLEAU_CACHE_SECONDES: z.coerce.number().min(0).default(10),
  VAPID_PUBLIC_KEY: z.string().default(''),
  VAPID_PRIVATE_KEY: z.string().default(''),
  VAPID_SUJET: z.string().default('mailto:contact@example.org'),
  RELANCE_INTERVALLE_MIN: z.coerce.number().positive().default(60),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (env === process.env && existsSync('.env')) process.loadEnvFile('.env');
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuration invalide :\n${details}`);
  }
  return parsed.data;
}
