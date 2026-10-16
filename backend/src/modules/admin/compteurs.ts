import type { Prisma, PrismaClient } from '@prisma/client';

export const CHAMPS = ['personnesVenues', 'vetementsRecuperes', 'vetementsDonnes'] as const;
export type Champ = (typeof CHAMPS)[number];

type Ligne = { date: Date; personnesVenues: number; vetementsRecuperes: number; vetementsDonnes: number };

function versPublic(c: Ligne) {
  return {
    date: c.date.toISOString().slice(0, 10),
    personnesVenues: c.personnesVenues,
    vetementsRecuperes: c.vetementsRecuperes,
    vetementsDonnes: c.vetementsDonnes,
  };
}

const vide = (date: Date): Ligne => ({ date, personnesVenues: 0, vetementsRecuperes: 0, vetementsDonnes: 0 });

export async function jour(prisma: PrismaClient, date: string) {
  const d = new Date(date);
  return versPublic((await prisma.compteurJour.findUnique({ where: { date: d } })) ?? vide(d));
}

export async function historique(prisma: PrismaClient) {
  return (await prisma.compteurJour.findMany({ orderBy: { date: 'desc' } })).map(versPublic);
}

// Lu-puis-écrit (pas atomique) : acceptable ici, un seul appareil tape les compteurs au stand.
// Empêche de descendre sous zéro même si plusieurs -1 sont envoyés d'affilée.
export async function incrementer(prisma: PrismaClient, date: string, champ: Champ, delta: 1 | -1) {
  const d = new Date(date);
  const existant = await prisma.compteurJour.findUnique({ where: { date: d } });
  const valeur = Math.max(0, (existant?.[champ] ?? 0) + delta);
  const c = await prisma.compteurJour.upsert({
    where: { date: d },
    create: { date: d, [champ]: valeur } as Prisma.CompteurJourCreateInput,
    update: { [champ]: valeur } as Prisma.CompteurJourUpdateInput,
  });
  return versPublic(c);
}

export async function definir(prisma: PrismaClient, date: string, champ: Champ, valeur: number) {
  const d = new Date(date);
  const c = await prisma.compteurJour.upsert({
    where: { date: d },
    create: { date: d, [champ]: valeur } as Prisma.CompteurJourCreateInput,
    update: { [champ]: valeur } as Prisma.CompteurJourUpdateInput,
  });
  return versPublic(c);
}
