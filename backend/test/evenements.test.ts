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

async function creer(payload: Record<string, unknown>) {
  return app.inject({ method: 'POST', url: '/api/admin/evenements', headers: admin, payload });
}

describe('évènements (page d’accueil)', () => {
  it('est un brouillon par défaut, invisible du public', async () => {
    const creation = await creer({ titre: 'Collecte textile', dateDebut: '2027-03-10T09:00:00.000Z' });
    expect(creation.statusCode).toBe(201);
    expect(creation.json().statut).toBe('BROUILLON');

    const publics = (await app.inject({ method: 'GET', url: '/api/evenements' })).json();
    expect(publics.find((e: { titre: string }) => e.titre === 'Collecte textile')).toBeUndefined();
  });

  it('apparaît publiquement une fois publié, et plus après dépublication', async () => {
    const creation = await creer({ titre: 'Stand de rentrée', dateDebut: '2027-04-01T09:00:00.000Z', statut: 'PUBLIE' });
    const id = creation.json().id;

    let publics = (await app.inject({ method: 'GET', url: '/api/evenements' })).json();
    expect(publics.map((e: { titre: string }) => e.titre)).toContain('Stand de rentrée');

    await app.inject({ method: 'PATCH', url: `/api/admin/evenements/${id}`, headers: admin, payload: { statut: 'BROUILLON' } });
    publics = (await app.inject({ method: 'GET', url: '/api/evenements' })).json();
    expect(publics.map((e: { titre: string }) => e.titre)).not.toContain('Stand de rentrée');
  });

  it('trie la liste publique par date de début croissante', async () => {
    await creer({ titre: 'Évènement tardif', dateDebut: '2027-06-01T09:00:00.000Z', statut: 'PUBLIE' });
    await creer({ titre: 'Évènement précoce', dateDebut: '2027-05-01T09:00:00.000Z', statut: 'PUBLIE' });
    const publics = (await app.inject({ method: 'GET', url: '/api/evenements' })).json();
    const dates = publics.map((e: { dateDebut: string }) => e.dateDebut);
    expect(dates).toEqual([...dates].sort());
  });

  it('ne renvoie ni description ni lieu quand ils ne sont pas fournis', async () => {
    const creation = await creer({ titre: 'Sans détails', dateDebut: '2027-07-01T09:00:00.000Z', statut: 'PUBLIE' });
    expect(creation.json().description).toBeNull();
    expect(creation.json().lieu).toBeNull();
  });

  it('refuse un titre vide', async () => {
    const res = await creer({ titre: '', dateDebut: '2027-03-10T09:00:00.000Z' });
    expect(res.statusCode).toBe(400);
  });

  it('refuse une date de début invalide', async () => {
    const res = await creer({ titre: 'Date invalide', dateDebut: 'pas-une-date' });
    expect(res.statusCode).toBe(400);
  });

  it('exige une session admin pour créer, lister, modifier ou supprimer', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/evenements' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/admin/evenements', payload: { titre: 'x', dateDebut: '2027-01-01T00:00:00.000Z' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'PATCH', url: '/api/admin/evenements/00000000-0000-0000-0000-000000000000', payload: { titre: 'x' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'DELETE', url: '/api/admin/evenements/00000000-0000-0000-0000-000000000000' })).statusCode).toBe(401);
  });

  it('liste tous les évènements côté admin, brouillons compris', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/evenements', headers: admin });
    expect(res.statusCode).toBe(200);
    expect(res.json().some((e: { statut: string }) => e.statut === 'BROUILLON')).toBe(true);
  });

  it('404 sur un évènement inconnu, en modification comme en suppression', async () => {
    const id = '00000000-0000-0000-0000-000000000000';
    expect((await app.inject({ method: 'PATCH', url: `/api/admin/evenements/${id}`, headers: admin, payload: { titre: 'x' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/api/admin/evenements/${id}`, headers: admin })).statusCode).toBe(404);
  });

  it('supprime définitivement un évènement', async () => {
    const creation = await creer({ titre: 'À supprimer', dateDebut: '2027-08-01T09:00:00.000Z', statut: 'PUBLIE' });
    const id = creation.json().id;

    expect((await app.inject({ method: 'DELETE', url: `/api/admin/evenements/${id}`, headers: admin })).statusCode).toBe(204);

    const publics = (await app.inject({ method: 'GET', url: '/api/evenements' })).json();
    expect(publics.map((e: { titre: string }) => e.titre)).not.toContain('À supprimer');
  });
});
