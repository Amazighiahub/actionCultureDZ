/**
 * Fiches de lieux vides cachées à Google (décision de la responsable, 2026-12-01) : page pour robots en
 * « noindex », absentes du plan du site et de la liste pour robots ; repli sans filtre si la base refuse.
 */
const express = require('express');
const request = require('supertest');
const fs = require('fs');
const path = require('path');
const { sqlFicheRemplie, ficheLieuRemplie, CHAMPS_TEXTE } = require('../../utils/ficheLieuVide');
const initOgRoutes = require('../../routes/ogRoutes');

const app = (models) => { const a = express(); a.use('/api/og', initOgRoutes(models)); return a; };
const lieu = { id_lieu: 9, nom: 'Ksar de Test', statut: 'publie', typePatrimoine: 'ksar', DetailLieu: null, LieuMedias: [] };
const modeles = (remplie, extra = {}) => ({
  Media: {}, DetailLieu: {}, LieuMedia: {}, Oeuvre: {},
  Evenement: { findByPk: jest.fn(async () => null) }, Artisanat: { findByPk: jest.fn(async () => null) },
  Lieu: { findByPk: jest.fn(async () => lieu), findOne: jest.fn(async () => null), findAll: jest.fn(async () => []) },
  sequelize: { QueryTypes: { SELECT: 'SELECT' }, query: jest.fn(async () => [{ remplie }]) },
  ...extra,
});

describe('règle commune', () => {
  test('photo, un des champs de texte ou un article visible', () => {
    const sql = sqlFicheRemplie('l');
    expect(sql).toMatch(/lieu_medias m WHERE m\.id_lieu = l\.id_lieu AND m\.type = 'image'/);
    CHAMPS_TEXTE.forEach((c) => expect(sql).toContain(`JSON_SEARCH(d.\`${c}\`, 'one', '_%')`));
    // Les références (sources, « © contributeurs OpenStreetMap ») ne rendent pas une fiche remplie
    expect(sql).not.toContain('referencesHistoriques');
    expect(sql).toMatch(/article_type = 'patrimoine' AND b\.id_article = l\.id_lieu AND b\.visible = 1/);
  });
  test('erreur de la base : rien n’est caché', async () => {
    expect(await ficheLieuRemplie({ QueryTypes: {}, query: async () => { throw new Error('x'); } }, 9)).toBe(true);
  });
});

describe('page pour robots', () => {
  test('fiche vide : noindex, sans adresse canonique', async () => {
    const res = await request(app(modeles(0))).get('/api/og/patrimoine/9');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<meta name="robots" content="noindex, follow">');
    expect(res.text).not.toContain('rel="canonical"');
  });
  test('fiche remplie : indexée, adresse canonique', async () => {
    const res = await request(app(modeles(1))).get('/api/og/patrimoine/9');
    expect(res.text).not.toContain('noindex');
    expect(res.text).toContain('rel="canonical"');
  });
  test('liste « patrimoine » : seulement les fiches remplies ; repli sans filtre si la base refuse', async () => {
    const findAll = jest.fn()
      .mockRejectedValueOnce(new Error('Invalid JSON text'))
      .mockResolvedValueOnce([{ id_lieu: 3, nom: 'Casbah' }]);
    const m = modeles(1, {});
    m.Lieu.findAll = findAll;
    const res = await request(app(m)).get('/api/og/liste/patrimoine');
    expect(res.text).toContain('Casbah');
    expect(Object.getOwnPropertySymbols(findAll.mock.calls[0][0].where).length).toBe(1);
    expect(findAll.mock.calls[1][0].where).toEqual({ statut: 'publie' });
  });
});

test('plan du site : filtre des fiches vides, repli sans filtre', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../routes/sitemapRoutes.js'), 'utf8');
  expect(src).toMatch(/lire\(\{ statut: 'publie', \[Op\.and\]: \[literal\(sqlFicheRemplie\('`Lieu`'\)\)\] \}\)\.catch/);
  expect(src).toMatch(/return lire\(\{ statut: 'publie' \}\);/);
});
