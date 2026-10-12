import jwt from '@fastify/jwt';
import type { FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { ErreurApi } from '../lib/errors.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string };
    user: { sub: string };
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    signerSession: (participantId: string) => string;
  }
  interface FastifyRequest {
    participantId: string;
  }
}

export default fp<{ secret: string; ttl: string }>(async (app, opts) => {
  await app.register(jwt, { secret: opts.secret, sign: { expiresIn: opts.ttl } });

  app.decorateRequest('participantId', '');
  app.decorate('signerSession', (participantId: string) => app.jwt.sign({ sub: participantId }));

  // preHandler des routes protégées : jeton valide ET participant toujours existant (il a pu supprimer son compte).
  app.decorate('authenticate', async (request: FastifyRequest) => {
    try {
      await request.jwtVerify();
    } catch {
      throw new ErreurApi(401, 'SESSION_INVALIDE', 'Session absente ou expirée, reconnecte-toi avec ton code.');
    }
    const participant = await app.prisma.participant.findUnique({
      where: { id: request.user.sub },
      select: { id: true },
    });
    if (!participant) throw new ErreurApi(401, 'SESSION_INVALIDE', 'Ce compte n’existe plus.');
    request.participantId = participant.id;
  });
});
