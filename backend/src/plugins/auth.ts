import jwt from '@fastify/jwt';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { ErreurApi } from '../lib/errors.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role?: 'admin' };
    user: { sub: string; role?: 'admin' };
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    authenticateAdmin: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    signerSession: (participantId: string) => string;
    signerSessionAdmin: () => string;
  }
  interface FastifyRequest {
    participantId: string;
  }
}

export default fp<{ secret: string; ttl: string; ttlAdmin: string }>(async (app, opts) => {
  await app.register(jwt, { secret: opts.secret, sign: { expiresIn: opts.ttl } });

  app.decorateRequest('participantId', '');
  app.decorate('signerSession', (participantId: string) => app.jwt.sign({ sub: participantId }));
  app.decorate('signerSessionAdmin', () => app.jwt.sign({ sub: 'admin', role: 'admin' }, { expiresIn: opts.ttlAdmin }));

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
      select: { id: true },
    });
    if (!participant) throw new ErreurApi(401, 'SESSION_INVALIDE', 'Ce compte n’existe plus.');
    request.participantId = participant.id;
  });

  // preHandler des routes d'administration : jeton valide portant le rôle admin.
  app.decorate('authenticateAdmin', async (request: FastifyRequest) => {
    try {
      await request.jwtVerify();
    } catch {
      throw new ErreurApi(401, 'SESSION_ADMIN_INVALIDE', 'Session d’administration absente ou expirée.');
    }
    if (request.user.role !== 'admin') throw new ErreurApi(403, 'ACCES_REFUSE', 'Réservé à l’équipe GreenCampus.');
  });
});
