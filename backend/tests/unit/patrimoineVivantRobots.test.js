/**
 * Patrimoine vivant visible des robots (audit V13) : aperçu propre à la fiche (WhatsApp, Facebook, Bing),
 * page de liste, plan du site et règles nginx. Avant : aperçu générique, absent du plan du site.
 * Seules les fiches publiques (publiées, sans restriction) sont lues.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');

const mockFiche = jest.fn();
jest.mock('../../services/patrimoineVivant', () => {
  const vrai = jest.requireActual('../../services/patrimoineVivant');
  return { ...vrai, fiche: (...a) => mockFiche(...a) };
});
const initOgRoutes = require('../../routes/ogRoutes');
const { PUBLIC_PV } = require('../../services/patrimoineVivant');

const app = (models) => { const a = express(); a.use('/api/og', initOgRoutes(models)); return a; };
const modeles = (extra = {}) => ({
  Media: {}, DetailLieu: {}, LieuMedia: {}, Oeuvre: {},
  Evenement: { findByPk: jest.fn(async () => null) }, Lieu: { findByPk: jest.fn(async () => null) },
  Artisanat: { findByPk: jest.fn(async () => null) },
  PatrimoineVivant: { findAll: jest.fn(async () => [{ id_element: 4, nom: { fr: 'Ahellil du Gourara' } }]) },
  ...extra,
});

beforeEach(() => mockFiche.mockReset());

test('règle publique : publiée et sans restriction', () => {
  expect(PUBLIC_PV).toEqual({ statut: 'publie', restriction: 'aucune' });
});

// Audit V14 vitesse : l'aperçu lit seulement ses colonnes (pas la fiche complète, ni liens ni parties)
const ficheModeles = () => {
  const findOne = jest.fn(async ({ where }) => (where.id_element === 4 && where.statut === 'publie' && where.restriction === 'aucune'
    ? { id_element: 4, nom: { fr: 'Ahellil du Gourara' }, description: { fr: 'Chant collectif de nuit au Gourara.' },
      photos: [{ url: 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg' }], wilayas: [54], communes: [] }
    : null));
  return modeles({
    PatrimoineVivant: { findOne, findAll: jest.fn(async () => []) },
    Wilaya: { findAll: jest.fn(async () => [{ wilaya_name_ascii: 'Timimoun' }]) },
    PatrimoineVivantLien: { findAll: jest.fn(async () => []) },
  });
};

test('fiche : titre, description, image et adresse propres', async () => {
  const m = ficheModeles();
  const res = await request(app(m)).get('/api/og/patrimoine-vivant/4');
  expect(res.status).toBe(200);
  expect(res.text).toContain('<title>Ahellil du Gourara | Tala DZ</title>');
  expect(res.text).toContain('Chant collectif de nuit au Gourara.');
  expect(res.text).toContain('<link rel="canonical" href="https://taladz.com/patrimoine-vivant/4-ahellil-du-gourara">');
  expect(res.text).toContain('Timimoun');
  // Seulement les colonnes de l'aperçu (champs privés jamais lus), ni liens ni fiche complète
  const colonnes = m.PatrimoineVivant.findOne.mock.calls[0][0].attributes;
  expect(colonnes).toEqual(expect.arrayContaining(['nom', 'description', 'photos']));
  expect(colonnes).not.toContain('personnes_ressources');
  expect(m.PatrimoineVivantLien.findAll).not.toHaveBeenCalled();
  expect(mockFiche).not.toHaveBeenCalled();
});

test('fiche non publique ou absente : 404 non indexée', async () => {
  const res = await request(app(ficheModeles())).get('/api/og/patrimoine-vivant/9');
  expect(res.status).toBe(404);
  expect(res.text).toContain('noindex');
});

test('liste : seulement les fiches publiques', async () => {
  const m = modeles();
  const res = await request(app(m)).get('/api/og/liste/patrimoine-vivant');
  expect(res.status).toBe(200);
  expect(res.text).toContain('href="https://taladz.com/patrimoine-vivant/4-ahellil-du-gourara"');
  expect(m.PatrimoineVivant.findAll.mock.calls[0][0].where).toEqual(PUBLIC_PV);
});

test('liste encore vide : non indexée par Google (audit V14 G2)', async () => {
  const m = modeles();
  m.PatrimoineVivant.findAll = jest.fn(async () => []);
  const res = await request(app(m)).get('/api/og/liste/patrimoine-vivant');
  expect(res.text).toContain('<meta name="robots" content="noindex, follow">');
});

test('plan du site et nginx', () => {
  const plan = fs.readFileSync(path.join(__dirname, '../../routes/sitemapRoutes.js'), 'utf8');
  // La liste n'est dans le plan du site qu'avec au moins une fiche publique (audit V14 G2)
  expect(plan).toContain("if (fiches.length) urls += urlBlock('/patrimoine-vivant'");
  expect(plan).toMatch(/PatrimoineVivant\.findAll\(\{\s*where: PUBLIC_PV/);
  const nginx = fs.readFileSync(path.join(__dirname, '../../../nginx/prod.conf'), 'utf8');
  // « patrimoine-vivant » avant « patrimoine » : sinon /patrimoine-vivant/4 n'est jamais reconnu
  expect(nginx).toMatch(/rewrite \^\/\(evenements\|oeuvres\|patrimoine-vivant\|patrimoine\|/);
  expect(nginx).toMatch(/rewrite \^\/\([a-z|]*\|patrimoine-vivant\)\$ \/api\/og\/liste\/\$1 last;/);
});

describe('liste publique légère (audit V13, P1)', () => {
  const pv = jest.requireActual('../../services/patrimoineVivant');
  const sequelize = { escape: (x) => `'${x}'`, literal: (x) => x, fn: () => ({}), col: () => ({}), where: () => ({}) };
  const longue = 'mot '.repeat(300);
  const modelesListe = () => ({
    sequelize,
    PatrimoineVivant: { findAndCountAll: jest.fn(async () => ({ rows: [{ id_element: 1, nom: { fr: 'Imzad' }, description: { fr: longue, ar: 'قصير' } }], count: 1 })) },
  });
  test('public : colonnes de la carte seulement, description coupée', async () => {
    const m = modelesListe();
    const r = await pv.liste(m, {});
    const options = m.PatrimoineVivant.findAndCountAll.mock.calls[0][0];
    expect(options.attributes).toEqual(expect.arrayContaining(['id_element', 'nom', 'description', 'photos']));
    expect(options.attributes).not.toContain('personnes_ressources');
    expect(r.elements[0].description.fr.length).toBeLessThanOrEqual(401);
    expect(r.elements[0].description.ar).toBe('قصير');
  });
  test('modération : fiche entière (complétude)', async () => {
    const m = modelesListe();
    await pv.liste(m, {}, { admin: true });
    expect(m.PatrimoineVivant.findAndCountAll.mock.calls[0][0].attributes).toBeUndefined();
  });
});

test('doublons à l’import : désignations en une lecture légère, réservée à la modération', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../../routes/patrimoineVivantRoutes.js'), 'utf8');
  expect(src).toMatch(/router\.get\('\/admin\/noms', authenticate, moderation,/);
  const pv = jest.requireActual('../../services/patrimoineVivant');
  const findAll = jest.fn(async () => [{ id_element: 2, nom: '{"fr":"Imzad"}' }, { id_element: 3, nom: { fr: 'Raï' } }]);
  expect(await pv.noms({ PatrimoineVivant: { findAll } })).toEqual([{ id_element: 2, nom: { fr: 'Imzad' } }, { id_element: 3, nom: { fr: 'Raï' } }]);
  expect(findAll.mock.calls[0][0].attributes).toEqual(['id_element', 'nom']);
});
