/**
 * Patrimoine vivant (patrimoine culturel immatériel), 2026-12-04, demande de la responsable : fiche conforme au
 * Système descriptif du ministère. Anti-retour :
 * - thésaurus et listes fermées : codes uniques, seuls les termes et catégories se choisissent ;
 * - langues : chaque variante du tamazight à part (kabyle, chaoui, mozabite…), aussi pour les audios ;
 * - jamais publics : personnes ressources, observations, consentement, détenteurs, voix sans accord ;
 * - publication refusée sans les champs N1, sans consentement, ou avec une restriction ;
 * - fiche au format du ministère : codes dans l'ordre, N1 ⊂ N2.
 */
const R = require('../../constants/patrimoineVivant');
const pv = require('../../services/patrimoineVivant');

const ligne = (obj) => ({ ...obj, get: () => obj });

describe('référentiel', () => {
  test('10 rapports, codes uniques, rapport non choisissable', () => {
    expect(R.RAPPORTS).toHaveLength(10);
    const codes = [...R.INDEX_THESAURUS.keys()];
    expect(new Set(codes).size).toBe(codes.length);
    expect(R.estCodeTypologie('rythmes')).toBe(false);
    expect(R.estCodeTypologie('rythmes.musique')).toBe(true);
    expect(R.estCodeTypologie('rythmes.musique.ahellil')).toBe(true);
    expect(R.estCodeTypologie('inconnu')).toBe(false);
  });
  test('chaque terme a un libellé français et arabe', () => {
    for (const e of R.INDEX_THESAURUS.values()) {
      expect(e.fr).toBeTruthy();
      expect(e.ar).toMatch(/[؀-ۿ]/);
    }
  });
  test('variantes du tamazight séparées, reprises de la section Tamazight', () => {
    const langues = R.codes(R.LANGUES_PRATIQUE);
    for (const v of ['kabyle', 'chaoui', 'mozabite', 'chenoui', 'touareg', 'zenete', 'ouargli', 'chelhi', 'beldi']) {
      expect(langues).toContain(v);
      expect(R.VARIANTES_TAMAZIGHT).toContain(v);
    }
    expect(langues).not.toContain('tamazight');
  });
  test('seule « aucune » restriction permet la publication', () => {
    expect(R.RESTRICTION_PUBLIABLE).toBe('aucune');
  });
});

describe('nettoyage de la saisie', () => {
  test('texte multilingue, codes inconnus retirés, rapport principal déduit', () => {
    const v = pv.nettoyer({
      nom: { fr: '  Ahellil du Gourara ', ar: 'أهليل', xx: 'pirate' },
      typologie: ['rythmes.musique.ahellil', 'rythmes', 'nimporte', 'rythmes.musique.ahellil'],
      langues: ['zenete', 'arabe_algerien', 'tamazight', 'kabyle'],
      domaines: ['arts_spectacle', 'faux'],
      etat: 'peril', restriction: 'inventee',
    });
    expect(v.nom).toEqual({ fr: 'Ahellil du Gourara', ar: 'أهليل' });
    expect(v.typologie).toEqual(['rythmes.musique.ahellil']);
    expect(v.rapport_principal).toBe('rythmes');
    expect(v.langues).toEqual(['zenete', 'arabe_algerien', 'kabyle']);
    expect(v.domaines).toEqual(['arts_spectacle']);
    expect(v.etat).toBe('peril');
    expect(v.restriction).toBe('autorisation');
  });
  test('audio : langue = variante exacte, précision libre, accord', () => {
    const v = pv.nettoyer({ audiovisuels: [
      { type: 'audio', url: 'https://res.cloudinary.com/x/a.mp3', langue: 'chaoui', precision: 'chaoui de Ghoufi', accord: true },
      { type: 'audio', url: 'https://res.cloudinary.com/x/b.mp3', langue: 'tamazight' },
    ] });
    expect(v.audiovisuels[0]).toMatchObject({ langue: 'chaoui', precision: 'chaoui de Ghoufi', accord: true });
    expect(v.audiovisuels[1].langue).toBeNull();
    expect(v.audiovisuels[1].accord).toBe(false);
  });
  test('adresse de fichier : https ou /uploads seulement', () => {
    expect(() => pv.nettoyer({ photos: [{ url: 'javascript:alert(1)' }] })).toThrow(/adresse invalide/);
    expect(() => pv.nettoyer({ photos: [{ url: 'http://exemple.com/a.jpg' }] })).toThrow(/adresse invalide/);
    expect(pv.nettoyer({ photos: [{ url: '/uploads/images/a.jpg' }] }).photos).toHaveLength(1);
  });
  test('ECOMP seulement pour une partie d’élément composé ; année UNESCO effacée si non inscrit', () => {
    expect(pv.nettoyer({ unite_etude: 'simple', id_parent: 4 }).id_parent).toBeNull();
    expect(pv.nettoyer({ unite_etude: 'partie', id_parent: 4 }).id_parent).toBe(4);
    expect(pv.nettoyer({ unesco: 'non', annee_unesco: 2012 }).annee_unesco).toBeNull();
    expect(() => pv.nettoyer({ annee_nationale: 1700 })).toThrow(/année invalide/);
  });
  test('coordonnées hors d’Algérie refusées', () => {
    expect(() => pv.nettoyer({ latitude: 48.8 })).toThrow(/Latitude/);
    expect(pv.nettoyer({ latitude: '32.898611', longitude: '0.539444' })).toMatchObject({ latitude: 32.898611, longitude: 0.539444 });
  });
  test('liens : types connus, sans doublon', () => {
    expect(pv.nettoyerLiens([{ type: 'lieu', id: 3 }, { type: 'lieu', id: 3 }, { type: 'pirate', id: 1 }, { type: 'evenement', id: 'x' }, { type: 'oeuvre', id: 9, role: 'Instrument' }]))
      .toEqual([{ type_lien: 'lieu', id_cible: 3, role: null, ordre: 0 }, { type_lien: 'oeuvre', id_cible: 9, role: 'Instrument', ordre: 4 }]);
  });
});

const FICHE_N1 = {
  nom: { fr: 'Fantasia d’El Abiodh Sidi Cheikh' }, unite_etude: 'compose', typologie: ['societe.jeux.fantasia'],
  wilayas: [32], description: { fr: 'Rituel équestre.' }, histoire: { fr: 'Rituel immémorial.' },
  communautes: { fr: 'Cavaliers des escadrons.' }, etat: 'expansion', consentement: 'oral', restriction: 'aucune',
};

describe('publication', () => {
  test('fiche N1 suffisante : publiable', () => {
    expect(pv.refusPublication(FICHE_N1, [])).toBeNull();
  });
  test('champ obligatoire manquant, sans consentement, ou avec restriction : refusée', () => {
    expect(pv.refusPublication({ ...FICHE_N1, description: null }, [])).toMatch(/DESC/);
    expect(pv.refusPublication({ ...FICHE_N1, wilayas: [] }, [])).toMatch(/WIL/);
    expect(pv.refusPublication({ ...FICHE_N1, wilayas: [] }, [{ type_lien: 'lieu', id_cible: 1 }])).toBeNull();
    expect(pv.refusPublication({ ...FICHE_N1, consentement: 'non_obtenu' }, [])).toMatch(/consentement/);
    expect(pv.refusPublication({ ...FICHE_N1, restriction: 'publication_interdite' }, [])).toMatch(/restriction/);
  });
  test('fichier des 8 fiches UNESCO (docs/patrimoine-vivant) : chaque code reste valide après le nettoyage', () => {
    const { fiches } = require('../../../docs/patrimoine-vivant/fiches-unesco.json');
    expect(fiches).toHaveLength(8);
    for (const f of fiches) {
      const v = pv.nettoyer(f);
      for (const k of ['typologie', 'domaines', 'langues', 'menaces_pratique', 'menaces_transmission', 'importances', 'wilayas', 'sources']) {
        expect(`${f.nom.fr} ${k} ${(v[k] || []).length}`).toBe(`${f.nom.fr} ${k} ${(f[k] || []).length}`);
      }
      for (const k of ['unite_etude', 'etat', 'unesco', 'consentement', 'restriction']) expect(v[k]).toBe(f[k]);
      // Seuls le couscous et le raï (« élément partagé ») sont publiables tels quels ; les autres attendent l'accord
      expect(pv.refusPublication(v, []) === null).toBe(f.consentement === 'partage');
    }
  });
  test('élément partagé par tout le pays (couscous…) : publiable, sauf si des personnes sont nommées', () => {
    expect(R.CONSENTEMENTS.map((c) => c.code)).toContain('partage');
    for (const c of R.CONSENTEMENTS) expect(c.code.length).toBeLessThanOrEqual(12); // colonne STRING(12)
    expect(pv.refusPublication({ ...FICHE_N1, consentement: 'partage' }, [])).toBeNull();
    expect(pv.refusPublication({ ...FICHE_N1, consentement: 'partage', praticiens: '  ' }, [])).toBeNull();
    expect(pv.refusPublication({ ...FICHE_N1, consentement: 'partage', praticiens: 'BENALI Fatma (cuisinière)' }, [])).toMatch(/PRAT/);
    expect(pv.completude({ ...FICHE_N1, consentement: 'partage' }, []).n2).not.toContain('CONCO');
  });
  test('complétude : N1 ⊂ N2', () => {
    const c = pv.completude(FICHE_N1, []);
    expect(c.n1).toEqual(expect.arrayContaining(['BIBLIO', 'PARCO', 'PHOT']));
    for (const code of c.n1) expect(c.n2).toContain(code);
    expect(c.n2).toEqual(expect.arrayContaining(['DOM', 'LANG', 'JIMP', 'SAUV']));
  });
});

describe('fiche publique', () => {
  const enBase = {
    id_element: 7, ...FICHE_N1, statut: 'publie', personnes_ressources: 'H. B., +213 600 00 00 00', observations: 'note interne',
    consentement_de: 'Famille B.', consentement_document_url: 'https://x/c.pdf', detenteurs: 'BOUDOUAYA Hakoum, adresse',
    audiovisuels: [{ type: 'audio', url: 'https://x/a.mp3', accord: false }, { type: 'audio', url: 'https://x/b.mp3', accord: true }, { type: 'video', url: 'https://x/v.mp4' }],
  };
  const models = (trouve = enBase) => ({
    PatrimoineVivant: {
      findOne: jest.fn(async ({ where }) => (where.id_element === 7 && trouve && (!where.statut || (trouve.statut === where.statut && trouve.restriction === where.restriction)) ? ligne(trouve) : null)),
      findAll: jest.fn(async () => []),
    },
    PatrimoineVivantLien: { findAll: jest.fn(async () => [ligne({ type_lien: 'lieu', id_cible: 3, role: 'lieu de la pratique' })]) },
    Lieu: { findAll: jest.fn(async () => [{ id_lieu: 3, nom: { fr: 'El Abiodh' }, statut: 'publie' }]) },
  });

  test('sans les champs privés ; voix sans accord retirée', async () => {
    const f = await pv.fiche(models(), 7);
    for (const c of ['personnes_ressources', 'observations', 'consentement_de', 'consentement_document_url', 'detenteurs', 'completude']) {
      expect(f).not.toHaveProperty(c);
    }
    expect(f.audiovisuels.map((a) => a.url)).toEqual(['https://x/b.mp3', 'https://x/v.mp4']);
    expect(f.liens[0]).toMatchObject({ type: 'lieu', id: 3, role: 'lieu de la pratique' });
    expect(f.url).toMatch(/^\/patrimoine-vivant\/7-/);
  });
  test('demande publique : filtre publié et sans restriction', async () => {
    const m = models();
    await pv.fiche(m, 7);
    expect(m.PatrimoineVivant.findOne.mock.calls[0][0].where).toMatchObject({ statut: 'publie', restriction: 'aucune' });
  });
  test('fiche restreinte : introuvable pour le public, visible par la modération', async () => {
    const restreinte = { ...enBase, restriction: 'autorisation' };
    await expect(pv.fiche(models(restreinte), 7)).rejects.toMatchObject({ statusCode: 404 });
    const f = await pv.fiche(models(restreinte), 7, { admin: true });
    expect(f.personnes_ressources).toBeTruthy();
    expect(f.completude).toBeTruthy();
  });
  test('format du ministère : codes dans l’ordre, N1 plus court que N2', async () => {
    const m = models();
    const n2 = await pv.ficheMinistere(m, 7, 2);
    const n1 = await pv.ficheMinistere(m, 7, 1);
    const codes2 = n2.champs.map((c) => c.code);
    expect(codes2.slice(0, 3)).toEqual(['NCICA', 'NGEST', 'NBCI']);
    expect(codes2).toEqual(expect.arrayContaining(['DESI', 'TYPO', 'ETAT', 'RESTR', 'PERES', 'DMAJ']));
    expect(n1.champs.length).toBeLessThan(n2.champs.length);
    expect(n1.champs.map((c) => c.code)).not.toContain('PERES');
    expect(n2.champs.find((c) => c.code === 'TYPO').valeur).toBe('Fantasia (‘alfa, gūm)');
    expect(n2.champs.find((c) => c.code === 'NBCI').valeur).toMatch(/El Abiodh/);
  });
});

describe('branchement', () => {
  test('adresse /api/patrimoine-vivant déclarée', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '../../routes/index.js'), 'utf8');
    expect(src).toMatch(/path: '\/patrimoine-vivant', init: require\('\.\/patrimoineVivantRoutes'\)/);
  });
  test('adresses à numéro : le filtre reconnaît les chiffres (avant : « (\\d+) » devenu « (d+) »)', () => {
    const pathToRegexp = require('path-to-regexp'); // version d'Express 4 (0.1.x) : la fonction elle-même
    const src = require('fs').readFileSync(require('path').join(__dirname, '../../routes/patrimoineVivantRoutes.js'), 'utf8');
    const chemins = [...src.matchAll(/router\.\w+\('([^']+)'/g)].map((m) => eval(`'${m[1]}'`)); // eslint-disable-line no-eval
    expect(chemins).toContain('/:id(\\d+)');
    expect(pathToRegexp('/:id(\\d+)').test('/12')).toBe(true);
    expect(pathToRegexp('/cible/:type(lieu|evenement|oeuvre)/:id(\\d+)').test('/cible/lieu/7')).toBe(true);
    for (const c of chemins.filter((x) => x.includes(':id'))) {
      expect(pathToRegexp(c).test(c.replace(':id(\\d+)', '42').replace(':type(lieu|evenement|oeuvre)', 'lieu'))).toBe(true);
    }
  });
  test('migration rejouable : tables créées une fois', async () => {
    const migration = require('../../migrations/20261241-patrimoine-vivant');
    const Sequelize = require('sequelize');
    const qi = {
      sequelize: { query: jest.fn(async () => [[{ TABLE_NAME: 'patrimoine_vivant' }, { TABLE_NAME: 'patrimoine_vivant_lien' }]]) },
      createTable: jest.fn(), addIndex: jest.fn(),
    };
    await migration.up(qi, Sequelize);
    expect(qi.createTable).not.toHaveBeenCalled();
    qi.sequelize.query.mockResolvedValue([[]]);
    await migration.up(qi, Sequelize);
    expect(qi.createTable.mock.calls.map((c) => c[0])).toEqual(['patrimoine_vivant', 'patrimoine_vivant_lien']);
  });
  test('modèle : toutes les colonnes de la migration', async () => {
    const Sequelize = require('sequelize');
    const migration = require('../../migrations/20261241-patrimoine-vivant');
    const colonnes = {};
    const qi = { sequelize: { query: async () => [[]] }, createTable: (t, c) => { colonnes[t] = Object.keys(c); }, addIndex: () => {} };
    await migration.up(qi, Sequelize);
    const seq = new Sequelize('sqlite::memory:', { logging: false, dialectModule: {} });
    const modele = require('../../models/patrimoineVivant/patrimoineVivant')(seq);
    const lien = require('../../models/patrimoineVivant/patrimoineVivantLien')(seq);
    expect(Object.keys(modele.rawAttributes).sort()).toEqual(colonnes.patrimoine_vivant.sort());
    expect(Object.keys(lien.rawAttributes).sort()).toEqual(colonnes.patrimoine_vivant_lien.sort());
  });
});
