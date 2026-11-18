import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import type { RoleAdmin } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { ErreurApi } from '../lib/errors.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role?: 'admin'; nom?: string; roleAdmin?: RoleAdmin };
    user: { sub: string; role?: 'admin'; nom?: string; roleAdmin?: RoleAdmin };
  }
}

type CompteSession = { id: string; prenom: string; role: RoleAdmin };

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    authenticateAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    signerSession: (participantId: string) => string;
    signerSessionAdmin: (compte: CompteSession) => string;
    ouvrirSession: (reply: FastifyReply, participantId: string) => void;
    ouvrirSessionAdmin: (reply: FastifyReply, compte: CompteSession) => void;
    fermerSession: (reply: FastifyReply) => void;
    fermerSessionAdmin: (reply: FastifyReply) => void;
  }
  interface FastifyRequest {
    participantId: string;
    compteAdmin: CompteSession | null;
  }
}

// Le jeton vit dans un cookie HttpOnly : illisible par le JavaScript de la page, il ne peut pas être
// volé par une faille XSS (SECURITY.md §4). Deux cookies distincts, chacun limité à ses routes.
export const COOKIE_PARTICIPANT = 'gc_session';
export const COOKIE_ADMIN = 'gc_admin';
const CHEMIN_PARTICIPANT = '/api';
const CHEMIN_ADMIN = '/api/admin';
const METHODES_SURES = new Set(['GET', 'HEAD', 'OPTIONS']);

type Options = {
  secret: string;
  ttl: string;
  ttlAdmin: string;
  // Durée du cookie participant, en secondes (alignée sur TOKEN_TTL).
  ttlSecondes: number;
  // false seulement hors production : un cookie Secure n'est pas renvoyé en http:// (téléphone sur le réseau local).
  cookieSecure: boolean;
  // Origines autorisées en plus de celle du site lui-même (CORS_ORIGIN, ex. le serveur Vite en dev).
  origines: string[];
};

// Bearer d'abord (outils, tests, scripts), sinon le cookie (navigateur).
function extraireJeton(request: FastifyRequest, nomCookie: string): string | null {
  const entete = request.headers.authorization;
  if (entete?.startsWith('Bearer ')) return entete.slice(7).trim() || null;
  return request.cookies[nomCookie] || null;
}

const estExpire = (e: unknown) => {
  const code = (e as { code?: string }).code;
  return code === 'FAST_JWT_EXPIRED' || code === 'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED';
};

export default fp<Options>(async (app, opts) => {
  await app.register(cookie);
  await app.register(jwt, { secret: opts.secret, sign: { expiresIn: opts.ttl } });

  const base = { httpOnly: true, secure: opts.cookieSecure, sameSite: 'strict' as const };

  app.decorateRequest('participantId', '');
  app.decorateRequest('compteAdmin', null);
  app.decorate('signerSession', (participantId: string) => app.jwt.sign({ sub: participantId }));
  app.decorate('signerSessionAdmin', (compte: CompteSession) =>
    app.jwt.sign({ sub: compte.id, role: 'admin', nom: compte.prenom, roleAdmin: compte.role }, { expiresIn: opts.ttlAdmin }),
  );
  app.decorate('ouvrirSession', (reply: FastifyReply, participantId: string) => {
    reply.setCookie(COOKIE_PARTICIPANT, app.signerSession(participantId), { ...base, path: CHEMIN_PARTICIPANT, maxAge: opts.ttlSecondes });
  });
  // Cookie de session (sans durée) : comme l'ancien sessionStorage, il disparaît à la fermeture du
  // navigateur ; le jeton expire de toute façon au bout de ADMIN_SESSION_TTL.
  app.decorate('ouvrirSessionAdmin', (reply: FastifyReply, compte: CompteSession) => {
    reply.setCookie(COOKIE_ADMIN, app.signerSessionAdmin(compte), { ...base, path: CHEMIN_ADMIN });
  });
  app.decorate('fermerSession', (reply: FastifyReply) => {
    reply.clearCookie(COOKIE_PARTICIPANT, { ...base, path: CHEMIN_PARTICIPANT });
  });
  app.decorate('fermerSessionAdmin', (reply: FastifyReply) => {
    reply.clearCookie(COOKIE_ADMIN, { ...base, path: CHEMIN_ADMIN });
  });

  // Protection CSRF : en plus de SameSite=Strict, toute requête qui modifie des données en
  // s'appuyant sur un cookie de session doit venir du site lui-même (en-tête Origin). Les requêtes
  // avec un jeton Bearer ne sont pas concernées : un site tiers ne peut pas les forger.
  app.addHook('onRequest', async (request) => {
    if (METHODES_SURES.has(request.method)) return;
    if (request.headers.authorization?.startsWith('Bearer ')) return;
    if (!request.cookies[COOKIE_PARTICIPANT] && !request.cookies[COOKIE_ADMIN]) return;
    const origine = request.headers.origin;
    let autorisee = false;
    if (origine) {
      try {
        autorisee = new URL(origine).host === request.host || opts.origines.includes(origine);
      } catch {
        autorisee = false;
      }
    }
    if (!autorisee) {
      await app.journalSecurite(request, 'ORIGINE_REFUSEE', { origine: origine ?? null, route: request.url });
      throw new ErreurApi(403, 'ORIGINE_REFUSEE', 'Requête refusée : elle ne vient pas du site GreenCampus.');
    }
  });

  // preHandler des routes protégées : jeton valide ET participant toujours existant (il a pu supprimer son compte).
  app.decorate('authenticate', async (request: FastifyRequest) => {
    const jeton = extraireJeton(request, COOKIE_PARTICIPANT);
    try {
      if (!jeton) throw new Error('absent');
      request.user = app.jwt.verify(jeton);
    } catch {
      throw new ErreurApi(401, 'SESSION_INVALIDE', 'Session absente ou expirée, reconnecte-toi avec ton code.');
    }
    // Un jeton d'administration ne vaut pas session de participant.
    if (request.user.role === 'admin') throw new ErreurApi(401, 'SESSION_INVALIDE', 'Session de participant requise.');
    const participant = await app.prisma.participant.findUnique({
      where: { id: request.user.sub },
      select: { id: true, bloque: true },
    });
    if (!participant) throw new ErreurApi(401, 'SESSION_INVALIDE', 'Ce compte n’existe plus.');
    if (participant.bloque) {
      await app.journalSecurite(request, 'COMPTE_BLOQUE_TENTATIVE', { participantId: participant.id });
      throw new ErreurApi(403, 'COMPTE_BLOQUE', 'Ce compte a été suspendu par l’équipe GreenCampus.');
    }
    request.participantId = participant.id;
  });

  // preHandler des routes d'administration : jeton valide portant le rôle admin.
  app.decorate('authenticateAdmin', async (request: FastifyRequest) => {
    const jeton = extraireJeton(request, COOKIE_ADMIN);
    if (!jeton) throw new ErreurApi(401, 'SESSION_ADMIN_INVALIDE', 'Session d’administration absente ou expirée.');
    try {
      request.user = app.jwt.verify(jeton);
    } catch (e) {
      // Un jeton expiré est normal ; un jeton falsifié ou mal formé ne l'est pas.
      if (!estExpire(e)) await app.journalSecurite(request, 'ADMIN_ACCES_REFUSE', { motif: 'jeton invalide' });
      throw new ErreurApi(401, 'SESSION_ADMIN_INVALIDE', 'Session d’administration absente ou expirée.');
    }
    if (request.user.role !== 'admin') {
      await app.journalSecurite(request, 'ADMIN_ACCES_REFUSE', { motif: 'jeton de participant' });
      throw new ErreurApi(403, 'ACCES_REFUSE', 'Réservé à l’équipe GreenCampus.');
    }
    // Le compte a pu être bloqué ou supprimé depuis l'émission du jeton (session admin longue, 12h) :
    // on revérifie en base à chaque requête, comme pour un participant.
    const compte = await app.prisma.compteAdmin.findUnique({
      where: { id: request.user.sub },
      select: { id: true, prenom: true, role: true, bloque: true },
    });
    if (!compte) throw new ErreurApi(401, 'SESSION_ADMIN_INVALIDE', 'Session d’administration absente ou expirée.');
    if (compte.bloque) {
      await app.journalSecurite(request, 'ADMIN_COMPTE_BLOQUE_TENTATIVE', { compteId: compte.id });
      throw new ErreurApi(403, 'COMPTE_ADMIN_BLOQUE', 'Ce compte administrateur a été bloqué.');
    }
    request.compteAdmin = { id: compte.id, prenom: compte.prenom, role: compte.role };
  });
});
