import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const MOT_DE_PASSE = 'mot-de-passe-de-test-123';
let app: Awaited<ReturnType<typeof buildApp>>;
let admin: Record<string, string>;

beforeAll(async () => {
  app = await buildApp(loadConfig({ ...process.env, ADMIN_MOT_DE_PASSE: MOT_DE_PASSE }));
  const res = await app.inject({ method: 'POST', url: '/api/admin/session', payload: { motDePasse: MOT_DE_PASSE, nom: 'Testeur' } });
  admin = { authorization: `Bearer ${res.json().token}` };
});

afterAll(() => app.close());

describe('compteurs du stand', () => {
  it('exige une session admin', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/compteurs/2026-10-17' })).statusCode).toBe(401);
  });

  it('renvoie des compteurs à zéro pour une journée jamais saisie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/compteurs/2026-10-17', headers: admin });
    expect(res.json()).toEqual({ date: '2026-10-17', personnesVenues: 0, vetementsRecuperes: 0, vetementsDonnes: 0 });
  });

  it('incrémente et décrémente un compteur', async () => {
    const date = '2026-10-18';
    await app.inject({ method: 'POST', url: `/api/admin/compteurs/${date}/incrementer`, headers: admin, payload: { champ: 'personnesVenues', delta: 1 } });
    await app.inject({ method: 'POST', url: `/api/admin/compteurs/${date}/incrementer`, headers: admin, payload: { champ: 'personnesVenues', delta: 1 } });
    const res = await app.inject({ method: 'POST', url: `/api/admin/compteurs/${date}/incrementer`, headers: admin, payload: { champ: 'personnesVenues', delta: -1 } });
    expect(res.json().personnesVenues).toBe(1);
  });

  it('ne descend jamais sous zéro', async () => {
    const date = '2026-10-19';
    const res = await app.inject({ method: 'POST', url: `/api/admin/compteurs/${date}/incrementer`, headers: admin, payload: { champ: 'vetementsDonnes', delta: -1 } });
    expect(res.json().vetementsDonnes).toBe(0);
  });

  it('permet de saisir un total directement (stock de départ)', async () => {
    const date = '2026-10-20';
    const res = await app.inject({ method: 'PATCH', url: `/api/admin/compteurs/${date}`, headers: admin, payload: { champ: 'vetementsRecuperes', valeur: 50 } });
    expect(res.json().vetementsRecuperes).toBe(50);
  });

  it('garde les compteurs de chaque champ indépendants sur une même journée', async () => {
    const date = '2026-10-21';
    await app.inject({ method: 'PATCH', url: `/api/admin/compteurs/${date}`, headers: admin, payload: { champ: 'vetementsRecuperes', valeur: 50 } });
    await app.inject({ method: 'POST', url: `/api/admin/compteurs/${date}/incrementer`, headers: admin, payload: { champ: 'personnesVenues', delta: 1 } });
    const res = await app.inject({ method: 'GET', url: `/api/admin/compteurs/${date}`, headers: admin });
    expect(res.json()).toEqual({ date, personnesVenues: 1, vetementsRecuperes: 50, vetementsDonnes: 0 });
  });

  it('refuse un delta autre que 1 ou -1', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/admin/compteurs/2026-10-22/incrementer', headers: admin, payload: { champ: 'personnesVenues', delta: 5 } });
    expect(res.statusCode).toBe(400);
  });

  it('liste l’historique du plus récent au plus ancien', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/compteurs', headers: admin });
    const dates = res.json().map((j: { date: string }) => j.date);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(dates).toContain('2026-10-21');
  });

  it('exporte les compteurs en CSV, du plus ancien au plus récent', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/export/stand', headers: admin });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const lignes = res.body.replace('﻿', '').trim().split('\r\n');
    expect(lignes[0]).toBe('date;personnes_venues;vetements_recuperes;vetements_donnes');
    expect(lignes.some((l) => l.startsWith('2026-10-21;1;50;0'))).toBe(true);
    const dates = lignes.slice(1).map((l) => l.split(';')[0]);
    expect(dates).toEqual([...dates].sort());
  });
});
