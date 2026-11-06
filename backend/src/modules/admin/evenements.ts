import type { Evenement, PrismaClient, StatutEvenement } from '@prisma/client';

type Entree = {
  titre: string;
  description?: string | null;
  lieu?: string | null;
  dateDebut: Date;
  dateFin?: Date | null;
  statut?: StatutEvenement;
};

function versPublic(e: Evenement) {
  return {
    id: e.id,
    titre: e.titre,
    description: e.description,
    lieu: e.lieu,
    dateDebut: e.dateDebut.toISOString(),
    dateFin: e.dateFin?.toISOString() ?? null,
    statut: e.statut,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  };
}

export async function lister(prisma: PrismaClient) {
  return (await prisma.evenement.findMany({ orderBy: { dateDebut: 'desc' } })).map(versPublic);
}

export async function creer(prisma: PrismaClient, donnees: Entree) {
  return versPublic(await prisma.evenement.create({ data: donnees }));
}

export async function modifier(prisma: PrismaClient, id: string, donnees: Partial<Entree>) {
  return versPublic(await prisma.evenement.update({ where: { id }, data: donnees }));
}

export async function supprimer(prisma: PrismaClient, id: string) {
  await prisma.evenement.delete({ where: { id } });
}
