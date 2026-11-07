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

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    authenticateAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    signerSession: (participantId: string) => string;
    signerSessionAdmin: (compte: { id: string; prenom: string; role: RoleAdmin }) => string;
  }
  interface FastifyRequest {
    participantId: string;
    compteAdmin: { id: string; prenom: string; role: RoleAdmin } | null;
  }
}

export default fp<{ secret: string; ttl: string; ttlAdmin: string }>(async (app, opts) => {
  await app.register(jwt, { secret: opts.secret, sign: { expiresIn: opts.ttl } });

  app.decorateRequest('participantId', '');
  app.decorateRequest('compteAdmin', null);
  app.decorate('signerSession', (participantId: string) => app.jwt.sign({ sub: participantId }));
  app.decorate('signerSessionAdmin', (compte: { id: string; prenom: string; role: RoleAdmin }) =>
    app.jwt.sign({ sub: compte.id, role: 'admin', nom: compte.prenom, roleAdmin: compte.role }, { expiresIn: opts.ttlAdmin }),
  );

  // preHandler des routes protégées : jeton valide ET participant toujours existant (il a pu supprimer son compte).
  app.decorate('authenticate', async (request: FastifyRequest) => {
    try {
      await request.jwtVerify();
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
    try {
      await request.jwtVerify();
    } catch (e) {
      // Un jeton absent ou expiré est normal ; un jeton falsifié ou mal formé ne l'est pas.
      const code = (e as { code?: string }).code;
      if (code !== 'FST_JWT_NO_AUTHORIZATION_IN_HEADER' && code !== 'FST_JWT_AUTHORIZATION_TOKEN_EXPIRED') {
        await app.journalSecurite(request, 'ADMIN_ACCES_REFUSE', { motif: 'jeton invalide' });
      }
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
