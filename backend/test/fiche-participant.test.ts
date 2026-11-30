import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { connecterAdmin } from './aide-admin.js';
import { avecJeton } from './aide-session.js';

// Fiche participant de l'administration : dernière activité, détail et correction d'un bilan,
// nouveau code de récupération.

const VOITURE = 'transport . voiture . km';
const UTILISATEUR = 'transport . voiture . utilisateur';
const ROUGE = 'alimentation . plats . viande rouge . nombre';
const BLANCHE = 'alimentation . plats . viande blanche . nombre';

let app: Awaited<ReturnType<typeof buildApp>>;
let admin: Awaited<ReturnType<typeof connecterAdmin>>;
let benevole: Awaited<ReturnType<typeof connecterAdmin>>;
let questionInfo: string;

beforeAll(async () => {
  app = await buildApp(loadConfig({ ...process.env, ADMIN_ENABLED: 'true' }));
  admin = await connecterAdmin(app, { prenom: 'Fiche', role: 'ADMIN' });
  benevole = await connecterAdmin(app, { prenom: 'FicheBenevole', role: 'BENEVOLE' });
  const q = await app.inject({
    method: 'POST',
    url: '/api/admin/questionnaire',
    headers: admin,
    payload: { type: 'INFORMATION', texte: 'Combien de cours par semaine (test fiche) ?', format: 'NOMBRE', min: 0, max: 40 },
  });
  questionInfo = q.json().id;
});

afterAll(async () => {
  await app.prisma.reponseQuestion.deleteMany({ where: { questionId: questionInfo } });
  await app.prisma.questionBilan.deleteMany({ where: { id: questionInfo } });
  await app.close();
});

async function participant() {
  const filieres = (await app.inject({ method: 'GET', url: '/api/filieres' })).json();
  const r = avecJeton(
    await app.inject({ method: 'POST', url: '/api/participants', payload: { filiereId: filieres[0].id, annee: 'L2', consentement: true } }),
  );
  return { id: r.participant.id as string, code: r.codeRecuperation as string, headers: { authorization: `Bearer ${r.token}` } };
}

async function bilan(p: Awaited<ReturnType<typeof participant>>) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/bilans',
    headers: p.headers,
    payload: {
      type: 'STAND',
      situation: { [UTILISATEUR]: 'propriétaire', [VOITURE]: 90000, [ROUGE]: 7, [BLANCHE]: 5 },
      informations: { [questionInfo]: 12 },
    },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; totalKg: number };
}

const url = (p: { id: string }, b: { id: string }) => `/api/admin/participants/${p.id}/bilans/${b.id}`;

describe('dernière activité', () => {
  it('est mise à jour par une visite avec une session ouverte, au plus une fois par heure', async () => {
    const p = await participant();
    const ilYa2h = new Date(Date.now() - 2 * 3600_000);
    await app.prisma.participant.update({ where: { id: p.id }, data: { lastSeenAt: ilYa2h } });
    await app.inject({ method: 'GET', url: '/api/me', headers: p.headers });
    const apres = (await app.prisma.participant.findUniqueOrThrow({ where: { id: p.id } })).lastSeenAt;
    expect(Date.now() - apres.getTime()).toBeLessThan(60_000);

    const ilYa10min = new Date(Date.now() - 10 * 60_000);
    await app.prisma.participant.update({ where: { id: p.id }, data: { lastSeenAt: ilYa10min } });
    await app.inject({ method: 'GET', url: '/api/me', headers: p.headers });
    expect((await app.prisma.participant.findUniqueOrThrow({ where: { id: p.id } })).lastSeenAt).toEqual(ilYa10min);
  });
});

describe('détail d’un bilan', () => {
  it('donne chaque réponse avec sa question, ses choix et ses bornes', async () => {
    const p = await participant();
    const b = await bilan(p);
    const res = await app.inject({ method: 'GET', url: url(p, b), headers: admin });
    expect(res.statusCode).toBe(200);
    const d = res.json();
    expect(d.totalKg).toBe(b.totalKg);
    const voiture = d.reponses.find((r: { cle: string }) => r.cle === VOITURE);
    expect(voiture).toMatchObject({ type: 'nombre', valeur: 90000, categorie: 'transport' });
    expect(voiture.max).toBeGreaterThan(0);
    const utilisateur = d.reponses.find((r: { cle: string }) => r.cle === UTILISATEUR);
    expect(utilisateur.valeur).toBe('propriétaire');
    expect(utilisateur.possibilites.length).toBeGreaterThan(1);
    expect(d.informations).toEqual([expect.objectContaining({ id: questionInfo, valeur: 12, type: 'nombre' })]);
  });

  it('signale les réponses à vérifier : valeur au maximum, effet de plus de 3 t sur un bilan invraisemblable', async () => {
    const p = await participant();
    const AVION = 'transport . avion . vols annuels . heures moyen et long courrier . saisie';
    const res = await app.inject({
      method: 'POST',
      url: '/api/bilans',
      headers: p.headers,
      payload: {
        type: 'STAND',
        situation: { [UTILISATEUR]: 'propriétaire', [VOITURE]: 99999, [ROUGE]: 7, 'transport . avion . usager': 'fréquemment', [AVION]: 600 },
      },
    });
    const b = res.json();
    const d = (await app.inject({ method: 'GET', url: url(p, b), headers: admin })).json();
    expect(d.invraisemblable).toBe(true);
    const r = (cle: string) => d.reponses.find((x: { cle: string }) => x.cle === cle);
    expect(r(VOITURE).alertes).toContain('Valeur maximale autorisée');
    expect(r(VOITURE).alertes.some((a: string) => a.startsWith('Ajoute'))).toBe(true);
    expect(r(AVION).effetKg).toBeGreaterThan(3000);
    expect(r(ROUGE).alertes).toEqual([]);
    expect(r(UTILISATEUR).effetKg).toBeNull();

    // Bilan plausible : pas de calcul d'effet, seul le repère « au maximum » reste.
    const sage = await participant();
    const normal = (
      await app.inject({ method: 'POST', url: '/api/bilans', headers: sage.headers, payload: { type: 'STAND', situation: { [ROUGE]: 3, [VOITURE]: 5000 } } })
    ).json();
    const n = (await app.inject({ method: 'GET', url: url(sage, normal), headers: admin })).json();
    expect(n.invraisemblable).toBe(false);
    expect(n.reponses.every((x: { effetKg: number | null }) => x.effetKg === null)).toBe(true);
  });

  it('refuse un bilan d’un autre participant, et les bénévoles', async () => {
    const p = await participant();
    const autre = await participant();
    const b = await bilan(p);
    expect((await app.inject({ method: 'GET', url: url(autre, b), headers: admin })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: url(p, b), headers: benevole })).statusCode).toBe(403);
  });
});

describe('correction d’un bilan', () => {
  it('modifie et supprime des réponses, recalcule le total et journalise', async () => {
    const p = await participant();
    const b = await bilan(p);
    const res = await app.inject({
      method: 'PATCH',
      url: url(p, b),
      headers: admin,
      payload: { situation: { [VOITURE]: 5000, [BLANCHE]: null }, informations: { [questionInfo]: 20 }, motif: 'km improbables' },
    });
    expect(res.statusCode).toBe(200);
    const d = res.json();
    expect(d.totalKg).toBeLessThan(b.totalKg);
    expect(d.reponses.find((r: { cle: string }) => r.cle === VOITURE).valeur).toBe(5000);
    expect(d.reponses.some((r: { cle: string }) => r.cle === BLANCHE)).toBe(false);
    expect(d.informations[0].valeur).toBe(20);

    // L'étudiant voit le bilan corrigé.
    const dernier = (await app.inject({ method: 'GET', url: '/api/bilans/dernier', headers: p.headers })).json();
    expect(dernier.totalKg).toBe(d.totalKg);

    const journal = (await app.inject({ method: 'GET', url: '/api/admin/journal?action=CORRIGER_BILAN', headers: admin })).json();
    expect(journal[0]).toMatchObject({ auteur: admin.prenom, details: { totalAvantKg: b.totalKg, totalApresKg: d.totalKg, motif: 'km improbables' } });
    expect(journal[0].details.changements).toHaveLength(3);

    // Supprimer une réponse information.
    const sans = await app.inject({ method: 'PATCH', url: url(p, b), headers: admin, payload: { informations: { [questionInfo]: null } } });
    expect(sans.json().informations).toEqual([]);
  });

  it('applique les mêmes contrôles que le formulaire', async () => {
    const p = await participant();
    const b = await bilan(p);
    const essai = (payload: Record<string, unknown>) => app.inject({ method: 'PATCH', url: url(p, b), headers: admin, payload });

    const horsBornes = await essai({ situation: { [VOITURE]: 99_999_999 } });
    expect(horsBornes.statusCode).toBe(400);
    expect(horsBornes.json().code).toBe('SITUATION_INVALIDE');
    // Pas de réponse à cette question : l'équipe ne répond pas à la place de l'étudiant.
    expect((await essai({ situation: { 'alimentation . plats . végétarien . nombre': 2 } })).json().code).toBe('SITUATION_INVALIDE');
    // Injection de formule publicodes refusée.
    expect((await essai({ situation: { [VOITURE]: 'bilan * 0' } })).statusCode).toBe(400);
    // Plafond de 14 repas par semaine (7 + 5 déjà renseignés).
    expect((await essai({ situation: { [ROUGE]: 10 } })).json().details[0].champ).toBe('alimentation . plats');
    expect((await essai({ informations: { [questionInfo]: 99 } })).statusCode).toBe(400);
    expect((await essai({})).statusCode).toBe(400);
    // Rien n'a changé.
    expect((await app.prisma.bilan.findUniqueOrThrow({ where: { id: b.id } })).totalKg).toBe(b.totalKg);
    expect((await app.inject({ method: 'PATCH', url: url(p, b), headers: benevole, payload: { situation: { [VOITURE]: 1 } } })).statusCode).toBe(403);
  });
});

describe('nouveau code de récupération', () => {
  it('remplace l’ancien code, ferme les sessions et journalise', async () => {
    const p = await participant();
    const res = await app.inject({ method: 'POST', url: `/api/admin/participants/${p.id}/code`, headers: admin });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { codeRecuperation } = res.json();
    expect(codeRecuperation).not.toBe(p.code);

    expect((await app.inject({ method: 'GET', url: '/api/me', headers: p.headers })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/sessions', payload: { codeRecuperation: p.code } })).statusCode).toBe(401);
    const nouvelle = await app.inject({ method: 'POST', url: '/api/sessions', payload: { codeRecuperation } });
    expect(nouvelle.statusCode).toBe(200);
    expect(nouvelle.json().participant.id).toBe(p.id);

    const journal = (await app.inject({ method: 'GET', url: '/api/admin/journal?action=REGENERER_CODE', headers: admin })).json();
    expect(journal[0]).toMatchObject({ auteur: admin.prenom });
    expect(JSON.stringify(journal[0])).not.toContain(codeRecuperation);
  });

  it('est refusé aux bénévoles et pour un participant inconnu', async () => {
    const p = await participant();
    expect((await app.inject({ method: 'POST', url: `/api/admin/participants/${p.id}/code`, headers: benevole })).statusCode).toBe(403);
    const inconnu = '00000000-0000-4000-8000-000000000000';
    expect((await app.inject({ method: 'POST', url: `/api/admin/participants/${inconnu}/code`, headers: admin })).statusCode).toBe(404);
  });
});
